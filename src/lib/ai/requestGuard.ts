import { createHash, timingSafeEqual } from "node:crypto";
import { AIRequestPayload, ChatTurn } from "@/lib/ai/types";
import { isValidISODate } from "@/lib/dates";

/** Far above what a real snapshot needs. Keeps one request from running up a bill. */
export const MAX_REQUEST_CHARS = 200_000;
/** A long pasted statement fits. Anything longer is refused, never cut in silence. */
export const MAX_MESSAGE_CHARS = 20_000;
const MAX_TURNS = 20;
/** Earlier turns are only background, so they may be shortened. */
const MAX_EARLIER_TURN_CHARS = 4_000;

/** Reads the body up to the limit. Returns null once it is larger. */
export async function readLimitedText(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_CHARS * 4) {
    return null;
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    text += decoder.decode(value, { stream: !done });
    if (text.length > MAX_REQUEST_CHARS) {
      await reader.cancel();
      return null;
    }
    if (done) return text;
  }
}

/**
 * The assistant spends the owner's Gemini quota, so a deployed copy must not answer
 * strangers. Without a code it answers only outside production.
 */
export function assistantAccess(): "open" | "code" | "locked" {
  if (process.env.ASSISTANT_ACCESS_CODE?.trim()) return "code";
  return process.env.NODE_ENV === "production" ? "locked" : "open";
}

export function isAccessCodeValid(given: unknown): boolean {
  const expected = process.env.ASSISTANT_ACCESS_CODE?.trim();
  if (!expected || typeof given !== "string") return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given.trim()), digest(expected));
}

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function isSnapshot(value: unknown): value is AIRequestPayload["snapshot"] {
  return (
    isObject(value) &&
    isValidISODate(value.todayDate) &&
    typeof value.currencySymbol === "string" &&
    value.currencySymbol.length <= 8 &&
    isObject(value.dailySpendingPace) &&
    Array.isArray(value.bills) &&
    Array.isArray(value.accounts) &&
    value.accounts.every(
      (a) =>
        isObject(a) &&
        typeof a.id === "string" &&
        typeof a.name === "string" &&
        Number.isSafeInteger(a.balanceCents)
    )
  );
}

/**
 * Returns the checked request, "too_long" when the newest message is over the limit,
 * or null when it is not one the app would send.
 */
export function parseAssistantRequest(
  body: unknown
): AIRequestPayload | "too_long" | null {
  if (!isObject(body) || !Array.isArray(body.messages)) return null;
  const messages = body.messages
    .filter(
      (m): m is ChatTurn =>
        isObject(m) &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .map((m) => ({ role: m.role, content: m.content.trim() }));
  const newest = messages.at(-1);
  if (newest?.role !== "user" || !isSnapshot(body.snapshot)) return null;
  if (newest.content.length > MAX_MESSAGE_CHARS) return "too_long";

  const earlier = messages.slice(-MAX_TURNS, -1).map((m) => ({
    role: m.role,
    content: m.content.slice(0, MAX_EARLIER_TURN_CHARS),
  }));
  // Cutting off old turns can leave an answer first. A chat starts with a question.
  while (earlier[0]?.role === "assistant") earlier.shift();
  return { messages: [...earlier, newest], snapshot: body.snapshot };
}
