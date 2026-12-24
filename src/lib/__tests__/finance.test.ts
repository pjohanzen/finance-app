import { describe, expect, it } from "vitest";
import { parsePayoutFromEmail } from "@/lib/emailParser";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { calculateDailyPace, getNextPayDate } from "@/lib/paySchedule";
import { evaluatePurchase } from "@/lib/purchaseEvaluator";
import { generateGoogleAppsScript } from "@/lib/gasGenerator";
import {
  applyTransactionToAccounts,
  validateAndMigrateState,
} from "@/lib/storage";
import {
  Account,
  AllocationRule,
  Bill,
  createEmptyState,
  PaySchedule,
  Transaction,
} from "@/types/finance";

describe("Email Payout Regex Parser", () => {
  it("parses formatted currency with commas and decimals ('You received 25,403.86 PHP')", () => {
    const res = parsePayoutFromEmail(
      "Hi there, You received 25,403.86 PHP from Employer Payroll."
    );
    expect(res.success).toBe(true);
    expect(res.amountCents).toBe(2540386);
  });

  it("parses 'Amount received' format with symbol", () => {
    const res = parsePayoutFromEmail("Amount received: ₱18,500.50 on your account.");
    expect(res.success).toBe(true);
    expect(res.amountCents).toBe(1850050);
  });

  it("supports custom user regex patterns", () => {
    const res = parsePayoutFromEmail(
      "NET PAYOUT => 31,200.75",
      "NET PAYOUT => ([0-9,]+\\.[0-9]{2})"
    );
    expect(res.success).toBe(true);
    expect(res.amountCents).toBe(3120075);
  });

  it("gracefully rejects invalid or non-monetary text", () => {
    expect(parsePayoutFromEmail("").success).toBe(false);
    expect(parsePayoutFromEmail("Meeting reminder for tomorrow at noon").success).toBe(false);
    expect(parsePayoutFromEmail("You received 0.00 PHP").success).toBe(false);
  });

  it("handles invalid custom regex syntax without throwing", () => {
    const res = parsePayoutFromEmail("You received 500 PHP", "[unclosed(");
    expect(res.success).toBe(false);
    expect(res.error).toContain("Invalid regex");
  });
});

describe("Cutoff Allocation Math (Zero Rounding Drift)", () => {
  const accounts: Account[] = [
    {
      id: "acc_pay",
      name: "Main Payroll",
      parentId: null,
      role: "payroll_source",
      balanceCents: 0,
      archived: false,
      createdAt: "2026-01-01",
    },
    {
      id: "acc_bills",
      name: "Bills Pot",
      parentId: null,
      role: "bills",
      balanceCents: 0,
      archived: false,
      createdAt: "2026-01-01",
    },
    {
      id: "acc_ef",
      name: "Emergency Fund",
      parentId: null,
      role: "emergency_savings",
      balanceCents: 0,
      archived: false,
      createdAt: "2026-01-01",
    },
    {
      id: "acc_daily",
      name: "Daily Wallet",
      parentId: null,
      role: "daily_expense",
      balanceCents: 0,
      archived: false,
      createdAt: "2026-01-01",
    },
    {
      id: "acc_wants",
      name: "Wants Stash",
      parentId: null,
      role: "discretionary",
      balanceCents: 0,
      archived: false,
      createdAt: "2026-01-01",
    },
  ];

  const bills: Bill[] = [
    {
      id: "b1",
      name: "Internet",
      amountCents: 169900,
      cutoffId: "c1",
      isInstallment: false,
      active: true,
    },
    {
      id: "b2",
      name: "Power",
      amountCents: 234567,
      cutoffId: "c1",
      isInstallment: false,
      active: true,
    },
    {
      id: "b3",
      name: "Other Cutoff Bill",
      amountCents: 500000,
      cutoffId: "c2",
      isInstallment: false,
      active: true,
    },
  ];

  const rules: AllocationRule[] = [
    { id: "r1", cutoffId: "all", targetAccountId: "acc_bills", mode: "bills_sum", enabled: true },
    { id: "r2", cutoffId: "all", targetAccountId: "acc_ef", mode: "percent_of_net", percentage: 15, enabled: true },
    { id: "r3", cutoffId: "all", targetAccountId: "acc_daily", mode: "fixed", amountCents: 800000, enabled: true },
    { id: "r4", cutoffId: "all", targetAccountId: "acc_wants", mode: "remainder", enabled: true },
  ];

  it("conserves exact cents so bills + fixed + percent + remainder === net payout", () => {
    const payoutCents = 2540386; // 25,403.86
    const plan = calculateCutoffAllocation({
      payoutCents,
      cutoffId: "c1",
      bills,
      rules,
      accounts,
    });

    expect(plan.totalBillsCents).toBe(169900 + 234567); // 404467
    expect(plan.totalAllocatedCents + plan.unallocatedCents).toBe(payoutCents);
    expect(plan.unallocatedCents).toBe(0);
    expect(plan.shortfallCents).toBe(0);

    const sumOfLines = plan.lines.reduce((s, l) => s + l.allocatedCents, 0);
    expect(sumOfLines).toBe(payoutCents);
  });

  it("handles multiple remainder rules with odd cents without drift", () => {
    const oddRules: AllocationRule[] = [
      { id: "r1", cutoffId: "all", targetAccountId: "acc_daily", mode: "remainder", enabled: true },
      { id: "r2", cutoffId: "all", targetAccountId: "acc_wants", mode: "remainder", enabled: true },
    ];
    const plan = calculateCutoffAllocation({
      payoutCents: 10001, // 100.01
      cutoffId: "c1",
      bills: [],
      rules: oddRules,
      accounts,
    });

    expect(plan.totalAllocatedCents).toBe(10001);
    expect(plan.unallocatedCents).toBe(0);
    expect(plan.lines[0].allocatedCents + plan.lines[1].allocatedCents).toBe(10001);
  });

  it("flags shortfall cleanly when payout is smaller than bills + fixed targets", () => {
    const plan = calculateCutoffAllocation({
      payoutCents: 300000,
      cutoffId: "c1",
      bills,
      rules,
      accounts,
    });

    expect(plan.totalAllocatedCents).toBe(300000);
    expect(plan.shortfallCents).toBeGreaterThan(0);
    expect(plan.lines.every((l) => l.allocatedCents >= 0)).toBe(true);
  });
});

describe("Daily Spending Pace across Month Boundaries", () => {
  const schedule: PaySchedule = {
    cutoffs: [
      { id: "c1", label: "1st Cutoff", dayOfMonth: 1 },
      { id: "c2", label: "16th Cutoff", dayOfMonth: 16 },
    ],
    delayBufferDays: 2,
  };

  it("crosses month boundary accurately (Jan 28 -> Feb 1 + 2 day buffer = 6 days)", () => {
    const refDate = new Date(2026, 0, 28); // Jan 28, 2026
    const next = getNextPayDate(schedule, refDate);
    expect(next?.nextDate.getMonth()).toBe(1); // Feb
    expect(next?.nextDate.getDate()).toBe(1);

    const pace = calculateDailyPace(600000, schedule, refDate); // 6,000.00
    expect(pace.daysUntilNextPay).toBe(4);
    expect(pace.effectiveDays).toBe(6); // 4 + 2 buffer
    expect(pace.dailyPaceCents).toBe(100000); // 1,000.00/day
  });

  it("crosses December-to-January year boundary accurately", () => {
    const refDate = new Date(2026, 11, 29); // Dec 29, 2026
    const pace = calculateDailyPace(500000, schedule, refDate);
    expect(pace.nextPayDate?.getFullYear()).toBe(2027);
    expect(pace.nextPayDate?.getMonth()).toBe(0);
    expect(pace.nextPayDate?.getDate()).toBe(1);
    expect(pace.daysUntilNextPay).toBe(3);
    expect(pace.effectiveDays).toBe(5); // 3 + 2 buffer
    expect(pace.dailyPaceCents).toBe(100000);
  });

  it("clamps day 31 cutoffs in February properly", () => {
    const monthEndSchedule: PaySchedule = {
      cutoffs: [{ id: "c31", label: "Month End", dayOfMonth: 31 }],
      delayBufferDays: 1,
    };
    const refDate = new Date(2026, 1, 20); // Feb 20, 2026 (non-leap)
    const pace = calculateDailyPace(90000, monthEndSchedule, refDate);
    expect(pace.nextPayDate?.getMonth()).toBe(1);
    expect(pace.nextPayDate?.getDate()).toBe(28);
    expect(pace.daysUntilNextPay).toBe(8);
    expect(pace.effectiveDays).toBe(9);
    expect(pace.dailyPaceCents).toBe(10000);
  });
});

describe("Purchase Evaluator Logic", () => {
  const accounts: Account[] = [
    {
      id: "a_wants",
      name: "Wants",
      parentId: null,
      role: "discretionary",
      balanceCents: 200000, // 2,000
      archived: false,
      createdAt: "2026-01-01",
    },
    {
      id: "a_daily",
      name: "Daily",
      parentId: null,
      role: "daily_expense",
      balanceCents: 500000, // 5,000
      archived: false,
      createdAt: "2026-01-01",
    },
    {
      id: "a_ef",
      name: "Emergency",
      parentId: null,
      role: "emergency_savings",
      balanceCents: 5000000, // 50,000 protected
      archived: false,
      createdAt: "2026-01-01",
    },
  ];

  const schedule: PaySchedule = {
    cutoffs: [{ id: "c1", label: "16th", dayOfMonth: 16 }],
    delayBufferDays: 1,
  };
  const dailyPace = calculateDailyPace(500000, schedule, new Date(2026, 2, 7)); // 9 + 1 = 10 days -> 500/day

  it("approves Discretionary-only purchase without affecting daily pace", () => {
    const res = evaluatePurchase({
      itemAmountCents: 150000, // 1,500
      accounts,
      dailyPace,
      minDailyPaceCents: 30000,
    });
    expect(res.verdict).toBe("AFFORDABLE_DISCRETIONARY");
    expect(res.shortfallFromDailyCents).toBe(0);
    expect(res.newDailyPaceCents).toBe(dailyPace.dailyPaceCents);
  });

  it("calculates Discretionary + Daily split and new daily pace when above threshold", () => {
    const res = evaluatePurchase({
      itemAmountCents: 300000, // 3,000 -> 2,000 wants + 1,000 daily -> 4,000 / 10 = 400/day
      accounts,
      dailyPace,
      minDailyPaceCents: 30000, // 300/day
    });
    expect(res.verdict).toBe("AFFORDABLE_WITH_DAILY_SPLIT");
    expect(res.shortfallFromDailyCents).toBe(100000);
    expect(res.newDailyPaceCents).toBe(40000);
  });

  it("triggers Hold guardrail when Daily split drops pace below threshold", () => {
    const res = evaluatePurchase({
      itemAmountCents: 450000, // 4,500 -> 2,000 wants + 2,500 daily -> 2,500 / 10 = 250/day < 300/day
      accounts,
      dailyPace,
      minDailyPaceCents: 30000,
    });
    expect(res.verdict).toBe("HOLD_DAILY_THRESHOLD");
    expect(res.newDailyPaceCents).toBe(25000);
    expect(res.warning).toBeTruthy();
  });

  it("triggers Hold guardrail when purchase would require protected savings", () => {
    const res = evaluatePurchase({
      itemAmountCents: 800000, // 8,000 > 2,000 + 5,000
      accounts,
      dailyPace,
      minDailyPaceCents: 30000,
    });
    expect(res.verdict).toBe("HOLD_PROTECTED_REQUIRED");
    expect(res.shortfallBeyondSpendableCents).toBe(100000);
    expect(res.warning).toContain("Protected savings");
  });
});

describe("Dynamic Google Apps Script Generator", () => {
  it("generates syntactically valid JS reflecting user bills, accounts, and keywords", () => {
    const state = createEmptyState();
    state.accounts.push({
      id: "acc_1",
      name: "Alpha Checking",
      parentId: null,
      role: "bills",
      balanceCents: 100000,
      archived: false,
      createdAt: "2026-01-01",
    });
    state.paySchedule.cutoffs.push({
      id: "cut_1",
      label: "1st Wave",
      dayOfMonth: 1,
    });
    state.bills.push({
      id: "bill_1",
      name: "Fiber Broadband",
      amountCents: 189900,
      cutoffId: "cut_1",
      isInstallment: true,
      remainingMonths: 5,
      active: true,
    });
    state.allocationRules.push({
      id: "rule_1",
      cutoffId: "all",
      targetAccountId: "acc_1",
      mode: "bills_sum",
      enabled: true,
    });

    const script = generateGoogleAppsScript(state, {
      emailKeywords: 'from:payroll@example.com subject:"Pay Advice"',
      recipientEmail: "me@example.com",
    });

    expect(script).toContain("function checkPayrollAndNotify()");
    expect(script).toContain("Alpha Checking");
    expect(script).toContain("Fiber Broadband");
    expect(script).toContain("1899");
    expect(script).toContain("payroll@example.com");
    expect(script).toContain("me@example.com");

    // Verify generated script is syntactically valid JavaScript
    expect(() => new Function(script)).not.toThrow();
  });
});

describe("Empty State & Transaction Balance Recalculation", () => {
  it("starts completely empty with zero hardcoded personal data", () => {
    const empty = createEmptyState();
    expect(empty.accounts).toHaveLength(0);
    expect(empty.bills).toHaveLength(0);
    expect(empty.transactions).toHaveLength(0);
    expect(empty.plannedPurchases).toHaveLength(0);
    expect(empty.pendingInflows).toHaveLength(0);
    expect(empty.paySchedule.cutoffs).toHaveLength(0);
    expect(empty.allocationRules).toHaveLength(0);
  });

  it("applies and reverses transfer and expense balance deltas accurately", () => {
    const accounts: Account[] = [
      {
        id: "a1",
        name: "Source",
        parentId: null,
        role: "payroll_source",
        balanceCents: 100000,
        archived: false,
        createdAt: "2026-01-01",
      },
      {
        id: "a2",
        name: "Daily",
        parentId: null,
        role: "daily_expense",
        balanceCents: 20000,
        archived: false,
        createdAt: "2026-01-01",
      },
    ];

    const transfer: Transaction = {
      id: "t1",
      type: "transfer",
      amountCents: 35000,
      date: "2026-01-02",
      accountId: "a1",
      toAccountId: "a2",
      category: "Transfer",
      note: "Route",
      createdAt: "2026-01-02",
    };

    const afterApply = applyTransactionToAccounts(accounts, transfer, 1);
    expect(afterApply[0].balanceCents).toBe(65000);
    expect(afterApply[1].balanceCents).toBe(55000);

    const afterReverse = applyTransactionToAccounts(afterApply, transfer, -1);
    expect(afterReverse[0].balanceCents).toBe(100000);
    expect(afterReverse[1].balanceCents).toBe(20000);
  });

  it("validates exported state round-trip cleanly", () => {
    const state = createEmptyState();
    const json = JSON.stringify(state);
    const restored = validateAndMigrateState(JSON.parse(json));
    expect(restored).toEqual(state);
  });
});
