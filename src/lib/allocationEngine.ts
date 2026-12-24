import { Account, AllocationRule, Bill } from "@/types/finance";
import { percentOfCents } from "@/lib/currency";
import { getDueBillsForCutoff } from "@/lib/bills";

export interface AllocationLine {
  ruleId: string;
  targetAccountId: string;
  targetAccountName: string;
  mode: AllocationRule["mode"];
  requestedCents: number;
  allocatedCents: number;
  /** requestedCents - allocatedCents: how much this step is underfunded. */
  shortfallCents: number;
  note: string;
}

export interface AllocationPlan {
  payoutCents: number;
  cutoffId: string;
  dueBills: Bill[];
  totalBillsCents: number;
  /** Due bills this plan does not set money aside for. */
  unfundedBillsCents: number;
  lines: AllocationLine[];
  totalAllocatedCents: number;
  unallocatedCents: number;
  shortfallCents: number;
}

/** Order used before rules carried an explicit priority. */
export const LEGACY_MODE_PRIORITY: Record<AllocationRule["mode"], number> = {
  bills_sum: 1,
  fixed: 2,
  percent_of_net: 3,
  percent_of_remaining: 4,
  remainder: 5,
};

/** Rules in the order money reaches them. Remainder rules always come last. */
export function sortRulesByPriority(rules: AllocationRule[]): AllocationRule[] {
  const rank = (r: AllocationRule) => r.priority ?? LEGACY_MODE_PRIORITY[r.mode];
  return rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => {
      const aLast = a.rule.mode === "remainder" ? 1 : 0;
      const bLast = b.rule.mode === "remainder" ? 1 : 0;
      return aLast - bLast || rank(a.rule) - rank(b.rule) || a.index - b.index;
    })
    .map(({ rule }) => rule);
}

/**
 * Splits a payout as a waterfall: each rule takes what it asks for, capped at
 * what is left, before the next rule sees any money. All math is in integer
 * centavos, so sum(allocatedCents) + unallocatedCents === payoutCents exactly.
 *
 * Consecutive percent_of_remaining rules share one base, so two 50% rules in a
 * row split the remainder evenly instead of 50% then 25%.
 */
export function calculateCutoffAllocation(params: {
  payoutCents: number;
  cutoffId: string;
  bills: Bill[];
  rules: AllocationRule[];
  accounts: Account[];
}): AllocationPlan {
  const { payoutCents, cutoffId, bills, rules, accounts } = params;
  const safePayout = Math.max(0, Math.round(payoutCents));
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  const dueBills = getDueBillsForCutoff(bills, cutoffId);
  const totalBillsCents = dueBills.reduce((sum, b) => sum + b.amountCents, 0);

  const matchingRules = sortRulesByPriority(
    rules.filter((r) => {
      const target = accountMap.get(r.targetAccountId);
      return (
        r.enabled &&
        (r.cutoffId === "all" || r.cutoffId === cutoffId) &&
        target !== undefined &&
        !target.archived &&
        !target.isGroup
      );
    })
  );
  const remainderRules = matchingRules.filter((r) => r.mode === "remainder");

  let remainingCents = safePayout;
  let billsFundedCents = 0;
  let sharedPercentBase: number | null = null;
  const lines: AllocationLine[] = [];

  for (const rule of matchingRules) {
    if (rule.mode === "remainder") continue;
    if (rule.mode !== "percent_of_remaining") sharedPercentBase = null;

    let requested = 0;
    let note = "";
    if (rule.mode === "bills_sum") {
      // A second bills rule only tops up what the first could not cover.
      requested = totalBillsCents - billsFundedCents;
      note = `${dueBills.length} due bill${dueBills.length === 1 ? "" : "s"}`;
    } else if (rule.mode === "fixed") {
      requested = Math.max(0, Math.round(rule.amountCents ?? 0));
      note = "Fixed amount";
    } else {
      const pct = Math.min(100, Math.max(0, rule.percentage ?? 0));
      if (rule.mode === "percent_of_net") {
        requested = percentOfCents(safePayout, pct);
        note = `${pct}% of net payout`;
      } else {
        sharedPercentBase ??= remainingCents;
        requested = percentOfCents(sharedPercentBase, pct);
        note = `${pct}% of remaining`;
      }
    }

    const allocated = Math.min(requested, remainingCents);
    remainingCents -= allocated;
    if (rule.mode === "bills_sum") billsFundedCents += allocated;

    // Rounding each half up can ask for one centavo more than the shared base.
    const isRoundingOnly =
      rule.mode === "percent_of_remaining" && requested - allocated <= 1;
    lines.push({
      ruleId: rule.id,
      targetAccountId: rule.targetAccountId,
      targetAccountName: accountMap.get(rule.targetAccountId)!.name,
      mode: rule.mode,
      requestedCents: isRoundingOnly ? allocated : requested,
      allocatedCents: allocated,
      shortfallCents: isRoundingOnly ? 0 : requested - allocated,
      note,
    });
  }

  if (remainderRules.length > 0) {
    const share = Math.floor(remainingCents / remainderRules.length);
    let oddCents = remainingCents - share * remainderRules.length;
    for (const rule of remainderRules) {
      const allocated = share + (oddCents > 0 ? 1 : 0);
      if (oddCents > 0) oddCents -= 1;
      remainingCents -= allocated;
      lines.push({
        ruleId: rule.id,
        targetAccountId: rule.targetAccountId,
        targetAccountName: accountMap.get(rule.targetAccountId)!.name,
        mode: rule.mode,
        requestedCents: allocated,
        allocatedCents: allocated,
        shortfallCents: 0,
        note: "Remaining surplus",
      });
    }
  }

  return {
    payoutCents: safePayout,
    cutoffId,
    dueBills,
    totalBillsCents,
    unfundedBillsCents: totalBillsCents - billsFundedCents,
    lines,
    totalAllocatedCents: safePayout - remainingCents,
    unallocatedCents: remainingCents,
    shortfallCents: lines.reduce((sum, l) => sum + l.shortfallCents, 0),
  };
}
