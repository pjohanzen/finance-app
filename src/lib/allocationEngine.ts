import { Account, AllocationRule, Bill } from "@/types/finance";

export interface AllocationLine {
  ruleId: string;
  targetAccountId: string;
  targetAccountName: string;
  mode: AllocationRule["mode"];
  requestedCents: number;
  allocatedCents: number;
  note: string;
}

export interface AllocationPlan {
  payoutCents: number;
  cutoffId: string;
  dueBills: Bill[];
  totalBillsCents: number;
  lines: AllocationLine[];
  totalAllocatedCents: number;
  unallocatedCents: number;
  shortfallCents: number;
}

const MODE_ORDER: Record<AllocationRule["mode"], number> = {
  bills_sum: 1,
  fixed: 2,
  percent_of_net: 3,
  percent_of_remaining: 4,
  remainder: 5,
};

/**
 * Computes exact cutoff allocation transfers in integer cents so that:
 * sum(allocatedCents) + unallocatedCents === payoutCents (with zero rounding drift).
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

  const accountMap = new Map<string, Account>();
  for (const acc of accounts) {
    accountMap.set(acc.id, acc);
  }

  const dueBills = bills.filter(
    (b) => b.active && b.cutoffId === cutoffId && b.amountCents > 0
  );
  const totalBillsCents = dueBills.reduce((sum, b) => sum + b.amountCents, 0);

  const matchingRules = rules
    .filter(
      (r) =>
        r.enabled &&
        (r.cutoffId === "all" || r.cutoffId === cutoffId) &&
        accountMap.has(r.targetAccountId) &&
        !accountMap.get(r.targetAccountId)?.archived
    )
    .sort((a, b) => MODE_ORDER[a.mode] - MODE_ORDER[b.mode]);

  const nonRemainderRules = matchingRules.filter((r) => r.mode !== "remainder");
  const remainderRules = matchingRules.filter((r) => r.mode === "remainder");

  let remainingCents = safePayout;
  let shortfallCents = 0;
  const lines: AllocationLine[] = [];

  // Snapshot remaining before percent_of_remaining rules so multiple rules share the same base
  let remainingBaseForPercent: number | null = null;

  for (const rule of nonRemainderRules) {
    const targetAcc = accountMap.get(rule.targetAccountId)!;
    let requested = 0;
    let note = "";

    if (rule.mode === "bills_sum") {
      requested = totalBillsCents;
      note = `${dueBills.length} due bill${dueBills.length === 1 ? "" : "s"}`;
    } else if (rule.mode === "fixed") {
      requested = Math.max(0, Math.round(rule.amountCents ?? 0));
      note = "Fixed target";
    } else if (rule.mode === "percent_of_net") {
      const pct = Math.max(0, rule.percentage ?? 0);
      requested = Math.round((safePayout * pct) / 100);
      note = `${pct}% of net payout`;
    } else if (rule.mode === "percent_of_remaining") {
      if (remainingBaseForPercent === null) {
        remainingBaseForPercent = remainingCents;
      }
      const pct = Math.max(0, rule.percentage ?? 0);
      requested = Math.round((remainingBaseForPercent * pct) / 100);
      note = `${pct}% of remaining`;
    }

    const allocated = Math.min(requested, remainingCents);
    if (requested > remainingCents) {
      shortfallCents += requested - remainingCents;
    }
    remainingCents -= allocated;

    lines.push({
      ruleId: rule.id,
      targetAccountId: rule.targetAccountId,
      targetAccountName: targetAcc.name,
      mode: rule.mode,
      requestedCents: requested,
      allocatedCents: allocated,
      note,
    });
  }

  // Distribute remaining surplus across remainder rules with exact cent-level conservation
  if (remainderRules.length > 0) {
    const shareBase = Math.floor(remainingCents / remainderRules.length);
    let leftoverPennies = remainingCents - shareBase * remainderRules.length;

    for (const rule of remainderRules) {
      const targetAcc = accountMap.get(rule.targetAccountId)!;
      const bonus = leftoverPennies > 0 ? 1 : 0;
      if (leftoverPennies > 0) leftoverPennies -= 1;

      const allocated = shareBase + bonus;
      remainingCents -= allocated;

      lines.push({
        ruleId: rule.id,
        targetAccountId: rule.targetAccountId,
        targetAccountName: targetAcc.name,
        mode: rule.mode,
        requestedCents: allocated,
        allocatedCents: allocated,
        note: "Remaining surplus",
      });
    }
  }

  const totalAllocatedCents = lines.reduce(
    (sum, line) => sum + line.allocatedCents,
    0
  );

  return {
    payoutCents: safePayout,
    cutoffId,
    dueBills,
    totalBillsCents,
    lines,
    totalAllocatedCents,
    unallocatedCents: safePayout - totalAllocatedCents,
    shortfallCents,
  };
}
