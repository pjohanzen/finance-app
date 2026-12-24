import { Account } from "@/types/finance";
import { DailyPaceResult } from "@/lib/paySchedule";

export type PurchaseVerdict =
  | "AFFORDABLE_DISCRETIONARY"
  | "AFFORDABLE_WITH_DAILY_SPLIT"
  | "HOLD_DAILY_THRESHOLD"
  | "HOLD_PROTECTED_REQUIRED";

export interface PurchaseEvaluation {
  itemAmountCents: number;
  discretionaryBalanceCents: number;
  dailyBalanceCents: number;
  protectedBalanceCents: number;
  coveredByDiscretionaryCents: number;
  shortfallFromDailyCents: number;
  shortfallBeyondSpendableCents: number;
  currentDailyPaceCents: number;
  newDailyPaceCents: number;
  minDailyPaceCents: number;
  verdict: PurchaseVerdict;
  recommendation: string;
  warning: string | null;
}

/**
 * Evaluates a planned or ad-hoc purchase against Discretionary / Wants and Daily Expense pools
 * without touching protected Emergency Fund / Savings or Goal / Reserve accounts.
 */
export function evaluatePurchase(params: {
  itemAmountCents: number;
  accounts: Account[];
  dailyPace: DailyPaceResult;
  minDailyPaceCents: number;
}): PurchaseEvaluation {
  const { itemAmountCents, accounts, dailyPace, minDailyPaceCents } = params;
  const amount = Math.max(0, Math.round(itemAmountCents));

  const activeAccounts = accounts.filter((a) => !a.archived);

  const discretionaryBalanceCents = activeAccounts
    .filter((a) => a.role === "discretionary")
    .reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);

  const dailyBalanceCents = activeAccounts
    .filter((a) => a.role === "daily_expense")
    .reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);

  const protectedBalanceCents = activeAccounts
    .filter(
      (a) => a.role === "emergency_savings" || a.role === "goal_reserve"
    )
    .reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);

  const currentDailyPaceCents = dailyPace.dailyPaceCents;
  const effectiveDays = Math.max(1, dailyPace.effectiveDays || 1);

  // Case 1: Fully covered by Discretionary / Wants
  if (discretionaryBalanceCents >= amount) {
    return {
      itemAmountCents: amount,
      discretionaryBalanceCents,
      dailyBalanceCents,
      protectedBalanceCents,
      coveredByDiscretionaryCents: amount,
      shortfallFromDailyCents: 0,
      shortfallBeyondSpendableCents: 0,
      currentDailyPaceCents,
      newDailyPaceCents: currentDailyPaceCents,
      minDailyPaceCents,
      verdict: "AFFORDABLE_DISCRETIONARY",
      recommendation:
        "Fully covered by your Discretionary / Wants pool. Daily spending pace is unaffected.",
      warning: null,
    };
  }

  // Case 2: Exceeds Discretionary + Daily (would touch Protected Savings/Reserves)
  const totalSpendable = discretionaryBalanceCents + dailyBalanceCents;
  if (amount > totalSpendable) {
    const shortfallBeyond = amount - totalSpendable;
    return {
      itemAmountCents: amount,
      discretionaryBalanceCents,
      dailyBalanceCents,
      protectedBalanceCents,
      coveredByDiscretionaryCents: discretionaryBalanceCents,
      shortfallFromDailyCents: dailyBalanceCents,
      shortfallBeyondSpendableCents: shortfallBeyond,
      currentDailyPaceCents,
      newDailyPaceCents: 0,
      minDailyPaceCents,
      verdict: "HOLD_PROTECTED_REQUIRED",
      recommendation:
        "Hold until next cutoff. Buying now would require touching protected Emergency Fund / Goal Reserve accounts.",
      warning:
        "Guardrail triggered: Protected savings and goal reserves are off-limits for discretionary purchases.",
    };
  }

  // Case 3: Covered by Discretionary + Daily Expense split
  const shortfallFromDailyCents = amount - discretionaryBalanceCents;
  const remainingDailyCents = Math.max(
    0,
    dailyBalanceCents - shortfallFromDailyCents
  );
  const newDailyPaceCents = dailyPace.hasSchedule
    ? Math.floor(remainingDailyCents / effectiveDays)
    : remainingDailyCents;

  if (
    minDailyPaceCents > 0 &&
    dailyPace.hasSchedule &&
    newDailyPaceCents < minDailyPaceCents
  ) {
    return {
      itemAmountCents: amount,
      discretionaryBalanceCents,
      dailyBalanceCents,
      protectedBalanceCents,
      coveredByDiscretionaryCents: discretionaryBalanceCents,
      shortfallFromDailyCents,
      shortfallBeyondSpendableCents: 0,
      currentDailyPaceCents,
      newDailyPaceCents,
      minDailyPaceCents,
      verdict: "HOLD_DAILY_THRESHOLD",
      recommendation:
        "Hold until next cutoff. Covering the shortfall from Daily Expense drops your daily pace below your configured guardrail threshold.",
      warning:
        "Guardrail triggered: Resulting daily spending pace falls below your minimum daily threshold.",
    };
  }

  return {
    itemAmountCents: amount,
    discretionaryBalanceCents,
    dailyBalanceCents,
    protectedBalanceCents,
    coveredByDiscretionaryCents: discretionaryBalanceCents,
    shortfallFromDailyCents,
    shortfallBeyondSpendableCents: 0,
    currentDailyPaceCents,
    newDailyPaceCents,
    minDailyPaceCents,
    verdict: "AFFORDABLE_WITH_DAILY_SPLIT",
    recommendation:
      "Affordable if you cover the remaining shortfall from your Daily Expense pool. Review your adjusted daily pace before buying.",
    warning: null,
  };
}
