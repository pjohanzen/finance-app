import { describe, expect, it } from "vitest";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { addAllocationRules, addBill, moveAllocationRule } from "@/lib/stateOps";
import { AllocationRuleMode, Bill, FinanceState } from "@/types/finance";
import { seededRandom, threeBankState, unwrap } from "./helpers";

function withBills(state: FinanceState): FinanceState {
  const [first, second] = state.paySchedule.cutoffs;
  let next = state;
  for (const bill of [
    { name: "Rent", amountCents: 800_000, cutoffId: first.id },
    { name: "Phone", amountCents: 99_900, cutoffId: first.id },
    { name: "Internet", amountCents: 169_900, cutoffId: second.id },
  ]) {
    next = unwrap(
      addBill(next, { ...bill, isInstallment: false, active: true })
    ).state;
  }
  return unwrap(
    addBill(next, {
      name: "Domain renewal",
      amountCents: 5_000_000,
      cutoffId: first.id,
      frequency: "annual",
      dueDay: 1,
      dueMonth: 1,
      isInstallment: false,
      active: true,
    })
  ).state;
}

const planFor = (state: FinanceState, payoutCents: number, cutoff: 0 | 1) =>
  calculateCutoffAllocation({
    payoutCents,
    cutoffId: state.paySchedule.cutoffs[cutoff].id,
    bills: state.bills,
    rules: state.allocationRules,
    accounts: state.accounts,
  });

const summary = (plan: ReturnType<typeof planFor>) =>
  plan.lines.map((l) => [l.targetAccountName, l.allocatedCents]);

describe("pay-yourself-first waterfall", () => {
  const state = withBills(threeBankState().state);

  it("funds savings, tuition, bills, daily, then luho", () => {
    expect(summary(planFor(state, 2_540_386, 0))).toEqual([
      ["Emergency Fund", 300_000],
      ["Tuition", 250_000],
      ["Bills", 899_900],
      ["Daily Expenses", 600_000],
      ["Travel / Luho Etc", 490_486],
    ]);
  });

  it("uses only the 16th cutoff's bills on the 16th", () => {
    const plan = planFor(state, 2_540_386, 1);
    expect(plan.dueBills.map((b) => b.name)).toEqual(["Internet"]);
    expect(plan.totalBillsCents).toBe(169_900);
  });

  it("never counts an annual renewal, even one saved with a cutoff id", () => {
    const leaky: Bill = {
      ...state.bills.find((b) => b.frequency === "annual")!,
      cutoffId: state.paySchedule.cutoffs[0].id,
    };
    const plan = calculateCutoffAllocation({
      payoutCents: 2_540_386,
      cutoffId: leaky.cutoffId,
      bills: [leaky],
      rules: state.allocationRules,
      accounts: state.accounts,
    });
    expect(plan.totalBillsCents).toBe(0);
  });

  it("shorts later steps first and reports how much of the bills is unfunded", () => {
    const plan = planFor(state, 1_000_000, 0);
    expect(summary(plan)).toEqual([
      ["Emergency Fund", 300_000],
      ["Tuition", 250_000],
      ["Bills", 450_000],
      ["Daily Expenses", 0],
      ["Travel / Luho Etc", 0],
    ]);
    expect(plan.unfundedBillsCents).toBe(449_900);
    expect(plan.shortfallCents).toBe(449_900 + 600_000);
  });

  it("follows a changed order but keeps the surplus last", () => {
    const bills = state.allocationRules.find((r) => r.mode === "bills_sum")!;
    const rest = state.allocationRules.find((r) => r.mode === "remainder")!;
    const once = unwrap(moveAllocationRule(state, bills.id, "up")).state;
    const twice = unwrap(moveAllocationRule(once, bills.id, "up")).state;
    expect(planFor(twice, 1_000_000, 0).lines[0].targetAccountName).toBe("Bills");
    expect(moveAllocationRule(twice, rest.id, "up").ok).toBe(false);
  });

  it("reports bills as unfunded when no rule covers them", () => {
    const noBillsRule = {
      ...state,
      allocationRules: state.allocationRules.filter(
        (r) => r.mode !== "bills_sum"
      ),
    };
    expect(planFor(noBillsRule, 2_540_386, 0).unfundedBillsCents).toBe(899_900);
  });

  it("does not fund the same bills twice through two bills rules", () => {
    const luho = state.accounts.find((a) => a.role === "discretionary")!;
    const doubled = unwrap(
      addAllocationRules(state, [
        {
          cutoffId: "all",
          targetAccountId: luho.id,
          mode: "bills_sum",
          enabled: true,
        },
      ])
    ).state;
    const billLines = planFor(doubled, 2_540_386, 0).lines.filter(
      (l) => l.mode === "bills_sum"
    );
    expect(billLines.map((l) => l.allocatedCents)).toEqual([899_900, 0]);
  });
});

describe("conservation across random rule sets", () => {
  it("accounts for every centavo in 3,000 random plans", () => {
    const base = threeBankState().state;
    const targets = base.accounts.filter((a) => !a.isGroup);
    const modes: AllocationRuleMode[] = [
      "bills_sum",
      "fixed",
      "percent_of_net",
      "percent_of_remaining",
      "remainder",
    ];
    const violations: string[] = [];
    for (let seed = 1; seed <= 3000; seed += 1) {
      const random = seededRandom(seed);
      const int = (max: number) => Math.floor(random() * max);
      const cutoffId = base.paySchedule.cutoffs[int(2)].id;
      const plan = calculateCutoffAllocation({
        payoutCents: int(20_000_000),
        cutoffId,
        accounts: base.accounts,
        bills: Array.from({ length: int(6) }, (_, i) => ({
          id: `b${i}`,
          name: `Bill ${i}`,
          amountCents: 1 + int(900_000),
          cutoffId: base.paySchedule.cutoffs[int(2)].id,
          isInstallment: false,
          active: random() > 0.2,
        })),
        rules: Array.from({ length: 1 + int(8) }, (_, i) => ({
          id: `r${i}`,
          cutoffId: random() > 0.5 ? "all" : cutoffId,
          targetAccountId: targets[int(targets.length)].id,
          mode: modes[int(modes.length)],
          amountCents: int(5_000_000),
          percentage: int(10_001) / 100,
          enabled: random() > 0.1,
          priority: 1 + int(5),
        })),
      });
      const allocated = plan.lines.reduce((s, l) => s + l.allocatedCents, 0);
      const isSound =
        allocated + plan.unallocatedCents === plan.payoutCents &&
        plan.unallocatedCents >= 0 &&
        plan.lines.every(
          (l) =>
            Number.isInteger(l.allocatedCents) &&
            l.allocatedCents >= 0 &&
            l.shortfallCents >= 0
        );
      if (!isSound) violations.push(`seed ${seed}: ${JSON.stringify(plan)}`);
    }
    expect(violations).toEqual([]);
  });
});
