import { describe, expect, it, afterEach } from "vitest";
import {
  buildFinanceContextSnapshot,
  validateProposedActions,
} from "@/lib/ai/contextBuilder";
import {
  buildGeminiGenerateConfig,
  createAIProvider,
  normalizeThinkingLevel,
} from "@/lib/ai/provider";
import { MissingApiKeyError } from "@/lib/ai/types";
import { calculateDailyPace } from "@/lib/paySchedule";
import { createEmptyState } from "@/types/finance";
import { POST as assistantPost } from "@/app/api/assistant/route";

describe("AI Context Snapshot Builder", () => {
  it("excludes WAITING ON EXTERNAL PARTY pending inflows from activeSpendableCashCents and daily pace", () => {
    const state = createEmptyState();
    state.accounts.push(
      {
        id: "acc_daily",
        name: "Daily Wallet",
        parentId: null,
        role: "daily_expense",
        balanceCents: 600000, // 6,000
        archived: false,
        createdAt: "2026-01-01",
      },
      {
        id: "acc_ef",
        name: "Emergency Fund",
        parentId: null,
        role: "emergency_savings",
        balanceCents: 2000000, // 20,000
        archived: false,
        createdAt: "2026-01-01",
      },
      {
        id: "acc_archived",
        name: "Old Closed Bank",
        parentId: null,
        role: "discretionary",
        balanceCents: 999900,
        archived: true,
        createdAt: "2026-01-01",
      }
    );
    state.paySchedule.cutoffs.push({
      id: "cut_1",
      label: "16th Cutoff",
      dayOfMonth: 16,
    });
    state.pendingInflows.push({
      id: "inf_1",
      source: "Client Retainer",
      amountCents: 1500000, // 15,000 pending
      status: "WAITING ON EXTERNAL PARTY",
      createdAt: "2026-01-01",
    });

    const pace = calculateDailyPace(
      600000,
      state.paySchedule,
      new Date(2026, 2, 10)
    );
    const snapshot = buildFinanceContextSnapshot(state, pace, "2026-03-10");

    // Active cash is 6,000 + 20,000 = 26,000 (excludes archived AND pending inflows)
    expect(snapshot.activeSpendableCashCents).toBe(2600000);
    expect(snapshot.protectedReservesCents).toBe(2000000);
    expect(snapshot.accounts).toHaveLength(2);
    expect(
      snapshot.pendingInflowsWaitingOnExternalParty.excludedFromSpendableCash
    ).toBe(true);
    expect(
      snapshot.pendingInflowsWaitingOnExternalParty.totalPendingCents
    ).toBe(1500000);
    expect(snapshot.dailySpendingPace.dailyBalanceCents).toBe(600000);
  });
});

describe("AI Action Proposal Validator", () => {
  const accounts = [
    { id: "acc_daily", name: "Daily Wallet", role: "daily_expense" as const },
    { id: "acc_bills", name: "Bills Pot", role: "bills" as const },
  ];

  it("validates LOG_EXPENSE, LOG_TRANSFER, ADD_PLANNED_PURCHASE, and ADD_PENDING_INFLOW", () => {
    const actions = validateProposedActions(
      [
        {
          type: "LOG_EXPENSE",
          amountCents: 25000,
          accountName: "Daily Wallet",
          category: "Food",
          note: "Lunch",
          date: "2026-03-10",
        },
        {
          type: "LOG_TRANSFER",
          amountCents: 100000,
          fromAccountId: "acc_daily",
          toAccountName: "Bills Pot",
          note: "Move to bills",
        },
        {
          type: "ADD_PLANNED_PURCHASE",
          name: "USB-C Dock",
          amountCents: 180000,
          status: "PLANNED",
        },
        {
          type: "ADD_PENDING_INFLOW",
          source: "Acme Corp",
          amountCents: 500000,
          expectedDate: "2026-03-20",
        },
      ],
      accounts,
      "2026-03-10"
    );

    expect(actions).toHaveLength(4);
    expect(actions[0].type).toBe("LOG_EXPENSE");
    expect(actions[1].type).toBe("LOG_TRANSFER");
    expect(actions[2].type).toBe("ADD_PLANNED_PURCHASE");
    expect(actions[3].type).toBe("ADD_PENDING_INFLOW");
  });

  it("drops invalid, zero/negative, or same-account transfer proposals", () => {
    const actions = validateProposedActions(
      [
        { type: "LOG_EXPENSE", amountCents: -500, accountId: "acc_daily" },
        { type: "LOG_EXPENSE", amountCents: 0, accountId: "acc_daily" },
        {
          type: "LOG_TRANSFER",
          amountCents: 5000,
          fromAccountId: "acc_daily",
          toAccountId: "acc_daily",
        },
        { type: "UNKNOWN_ACTION", amountCents: 5000 },
        { type: "ADD_PLANNED_PURCHASE", name: "", amountCents: 1000 },
      ],
      accounts,
      "2026-03-10"
    );

    expect(actions).toHaveLength(0);
  });
});

describe("choosing the account and date of a proposed entry", () => {
  const accounts = [
    { id: "a1", name: "Alpha Bank · Daily", role: "daily_expense" as const },
    { id: "a2", name: "Alpha Bank · Tuition", role: "goal_reserve" as const },
    { id: "b1", name: "Beta Bank · Savings", role: "emergency_savings" as const },
    { id: "b2", name: "Gamma Bank · Savings", role: "goal_reserve" as const },
  ];
  const propose = (fields: Record<string, unknown>) =>
    validateProposedActions(
      [{ type: "LOG_EXPENSE", amountCents: 5_000, ...fields }],
      accounts,
      "2026-12-25"
    )[0] as { accountId: string; date: string } | undefined;

  it.each([
    ["the id", { accountId: "a2" }, "a2"],
    ["the full name", { accountName: "beta bank · savings" }, "b1"],
    ["the stash name", { accountName: "Tuition" }, "a2"],
    ["no account at all", {}, "a1"],
    ["a wrong id with a right name", { accountId: "?", accountName: "Tuition" }, "a2"],
    ["part of a name", { accountName: "ph" }, undefined],
    ["an unknown name", { accountName: "Delta" }, undefined],
    ["a stash name two banks share", { accountName: "Savings" }, undefined],
    ["a role two accounts share", { accountName: "goal_reserve" }, undefined],
  ])("uses %s", (_name, fields, expected) => {
    expect(propose(fields)?.accountId).toBe(expected);
  });

  it("replaces a date that cannot be meant", () => {
    expect(propose({ date: "9999-01-01" })?.date).toBe("2026-12-25");
    expect(propose({ date: "0026-12-01" })?.date).toBe("2026-12-25");
    expect(propose({ date: "2026-12-01" })?.date).toBe("2026-12-01");
  });
});

describe("Graceful Missing GEMINI_API_KEY & Hydrogen Config", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;
  const originalThinking = process.env.GEMINI_THINKING_LEVEL;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;

    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;

    if (originalThinking === undefined) delete process.env.GEMINI_THINKING_LEVEL;
    else process.env.GEMINI_THINKING_LEVEL = originalThinking;
  });

  it("defaults to gemini-4-hydrogen and MEDIUM thinking when env vars are unset", () => {
    process.env.GEMINI_API_KEY = "test-key";
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_THINKING_LEVEL;

    const provider = createAIProvider();
    expect(provider.model).toBe("gemini-4-hydrogen");
    expect(provider.thinkingLevel).toBe("MEDIUM");
  });

  it("falls back to MEDIUM when GEMINI_THINKING_LEVEL is invalid (e.g. MINIMAL or typo)", () => {
    expect(normalizeThinkingLevel(undefined)).toBe("MEDIUM");
    expect(normalizeThinkingLevel("")).toBe("MEDIUM");
    expect(normalizeThinkingLevel("MINIMAL")).toBe("MEDIUM");
    expect(normalizeThinkingLevel("minimal")).toBe("MEDIUM");
    expect(normalizeThinkingLevel("ULTRA_FAST")).toBe("MEDIUM");

    expect(normalizeThinkingLevel("low")).toBe("LOW");
    expect(normalizeThinkingLevel("MEDIUM")).toBe("MEDIUM");
    expect(normalizeThinkingLevel("high")).toBe("HIGH");
    expect(normalizeThinkingLevel("XHIGH")).toBe("XHIGH");
  });

  it("omits forbidden parameters (thinkingBudget, temperature, topP, topK, maxOutputTokens) in Gemini config", () => {
    const state = createEmptyState();
    const pace = calculateDailyPace(0, state.paySchedule);
    const snapshot = buildFinanceContextSnapshot(state, pace);

    const config = buildGeminiGenerateConfig(snapshot, "MEDIUM") as Record<
      string,
      unknown
    >;

    expect(config.responseMimeType).toBe("application/json");
    expect(config.thinkingConfig).toEqual({ thinkingLevel: "MEDIUM" });
    expect(config).not.toHaveProperty("temperature");
    expect(config).not.toHaveProperty("topP");
    expect(config).not.toHaveProperty("topK");
    expect(config).not.toHaveProperty("maxOutputTokens");
    expect(config.thinkingConfig as Record<string, unknown>).not.toHaveProperty(
      "thinkingBudget"
    );
  });

  it("throws MissingApiKeyError from createAIProvider when key is unset", () => {
    delete process.env.GEMINI_API_KEY;
    expect(() => createAIProvider()).toThrow(MissingApiKeyError);
  });

  it("returns HTTP 503 with MISSING_API_KEY JSON from POST /api/assistant when key is unset", async () => {
    delete process.env.GEMINI_API_KEY;
    const state = createEmptyState();
    const pace = calculateDailyPace(0, state.paySchedule);
    const snapshot = buildFinanceContextSnapshot(state, pace);

    const req = new Request("http://localhost:3000/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
        snapshot,
      }),
    });

    const res = await assistantPost(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("MISSING_API_KEY");
    expect(body.configured).toBe(false);
  });
});
