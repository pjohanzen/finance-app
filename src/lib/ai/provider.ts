import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  AIAssistantResponse,
  AIProvider,
  AIRequestPayload,
  FinanceContextSnapshot,
  MissingApiKeyError,
} from "@/lib/ai/types";
import { validateProposedActions } from "@/lib/ai/contextBuilder";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_GEMINI_THINKING_LEVEL = "MEDIUM" as const;
/** Just under the route's own limit, so the user gets a message and not a dropped request. */
const REQUEST_TIMEOUT_MS = 55_000;

export type SupportedThinkingLevel = "LOW" | "MEDIUM" | "HIGH" | "XHIGH";

const VALID_THINKING_LEVELS = new Set<SupportedThinkingLevel>([
  "LOW",
  "MEDIUM",
  "HIGH",
  "XHIGH",
]);

/**
 * Validates and normalizes GEMINI_THINKING_LEVEL against the allowed set
 * ("LOW" | "MEDIUM" | "HIGH" | "XHIGH"). Safely defaults to "MEDIUM" if unset
 * or invalid (e.g., "MINIMAL" or typos).
 */
export function normalizeThinkingLevel(
  raw?: string | null
): SupportedThinkingLevel {
  if (!raw || typeof raw !== "string") {
    return DEFAULT_GEMINI_THINKING_LEVEL;
  }
  const upper = raw.trim().toUpperCase() as SupportedThinkingLevel;
  if (VALID_THINKING_LEVELS.has(upper)) {
    return upper;
  }
  return DEFAULT_GEMINI_THINKING_LEVEL;
}

function buildSystemInstruction(snapshot: FinanceContextSnapshot): string {
  return `You are a calm, concise personal finance assistant inside a local-first payday routing app.

STRICT RULES:
1. NEVER invent or assume account names, balances, bills, or transactions that are not in the user's live JSON snapshot below.
2. NEVER include pending inflows (status "PLANNED" or "WAITING ON EXTERNAL PARTY") in spendable cash or daily spending pace calculations. They are strictly excluded until received.
3. NEVER recommend spending from protected reserves (accounts with isProtected: true, such as Emergency Fund / Savings or Goal / Reserve) unless the user explicitly asks to consider them. An account's floorCents is protected too. Judge affordability against unlockedSpendableCents, not activeSpendableCashCents.
4. All monetary values in the snapshot and in proposedActions are in INTEGER CENTS (e.g., 250.50 = 25050 cents). In your human-readable "reply", format currency clearly using "${snapshot.currencySymbol}".
5. When the user asks to log expenses, log transfers, add planned/wishlist purchases, or track pending external inflows (including multi-item messages or pasted receipts/emails), propose structured actions in "proposedActions". The user will explicitly confirm each action before any balance changes.
6. If the user names an account that is not in the snapshot, do not pick another one. Say so in "reply" and ask which account to use.
7. When answering questions or giving affordability advice without a write request, return "proposedActions": [].

LIVE READ-ONLY FINANCE SNAPSHOT:
${JSON.stringify(snapshot)}

REQUIRED JSON OUTPUT FORMAT:
{
  "reply": "Short, clear, helpful response in plain text.",
  "proposedActions": [
    {
      "type": "LOG_EXPENSE",
      "amountCents": 25000,
      "accountId": "<exact id from snapshot.accounts>",
      "accountName": "<exact name>",
      "category": "Food",
      "note": "Lunch",
      "date": "${snapshot.todayDate}"
    },
    {
      "type": "LOG_TRANSFER",
      "amountCents": 100000,
      "fromAccountId": "<exact id or 'external'>",
      "fromAccountName": "<exact name>",
      "toAccountId": "<exact id>",
      "toAccountName": "<exact name>",
      "note": "Move to bills",
      "date": "${snapshot.todayDate}"
    },
    {
      "type": "ADD_PLANNED_PURCHASE",
      "name": "Item name",
      "amountCents": 150000,
      "status": "PLANNED",
      "note": "Optional note"
    },
    {
      "type": "ADD_PENDING_INFLOW",
      "source": "Client name",
      "amountCents": 500000,
      "expectedDate": "YYYY-MM-DD",
      "note": "Optional note"
    }
  ]
}`;
}

/**
 * Builds the Gemini generateContent config for gemini-4-hydrogen.
 * Intentionally omits incompatible parameters (thinkingBudget, temperature, topP, topK, maxOutputTokens).
 */
export function buildGeminiGenerateConfig(
  snapshot: FinanceContextSnapshot,
  thinkingLevel: SupportedThinkingLevel
) {
  return {
    systemInstruction: buildSystemInstruction(snapshot),
    responseMimeType: "application/json",
    thinkingConfig: {
      thinkingLevel: thinkingLevel as ThinkingLevel,
    },
  };
}

export class GeminiAIProvider implements AIProvider {
  readonly name = "gemini";
  readonly model: string;
  readonly thinkingLevel: SupportedThinkingLevel;
  private readonly apiKey: string;

  constructor(
    apiKey: string,
    model: string = DEFAULT_GEMINI_MODEL,
    thinkingLevel?: string
  ) {
    if (!apiKey || !apiKey.trim()) {
      throw new MissingApiKeyError();
    }
    this.apiKey = apiKey.trim();
    this.model = model.trim() || DEFAULT_GEMINI_MODEL;
    this.thinkingLevel = normalizeThinkingLevel(thinkingLevel);
  }

  async generateReply(payload: AIRequestPayload): Promise<AIAssistantResponse> {
    const ai = new GoogleGenAI({
      apiKey: this.apiKey,
      httpOptions: { timeout: REQUEST_TIMEOUT_MS },
    });

    const contents = payload.messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const response = await ai.models.generateContent({
      model: this.model,
      contents,
      config: buildGeminiGenerateConfig(payload.snapshot, this.thinkingLevel),
    });

    const rawText = response.text?.trim() ?? "";
    if (!rawText) {
      return {
        reply: "I couldn't generate a response right now. Please try again.",
        proposedActions: [],
      };
    }

    let parsed: { reply?: unknown; proposedActions?: unknown };
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        reply: rawText,
        proposedActions: [],
      };
    }

    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : "Here is what I found based on your current balances.";

    const proposedActions = validateProposedActions(
      parsed.proposedActions,
      payload.snapshot.accounts,
      payload.snapshot.todayDate
    );

    const dropped = Array.isArray(parsed.proposedActions)
      ? parsed.proposedActions.length - proposedActions.length
      : 0;
    const notice =
      dropped > 0
        ? `\n\nNot listed below: ${dropped} ${dropped === 1 ? "entry" : "entries"} without a clear amount or without a matching account in this app. Name the account and try again.`
        : "";

    return { reply: reply + notice, proposedActions };
  }
}

export function createAIProvider(): GeminiAIProvider {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const thinkingLevel = normalizeThinkingLevel(
    process.env.GEMINI_THINKING_LEVEL
  );
  if (!apiKey) {
    throw new MissingApiKeyError();
  }
  return new GeminiAIProvider(apiKey, model, thinkingLevel);
}
