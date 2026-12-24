import { PurchaseEvaluation } from "@/lib/purchaseEvaluator";

export interface Verdict {
  label: string;
  tone: "positive" | "warning" | "negative";
  /** One short sentence with the numbers behind the label. */
  reason: string;
  /** True when the advice is not to buy now. */
  isHold: boolean;
}

export function describeVerdict(
  evaluation: PurchaseEvaluation,
  hasSchedule: boolean,
  money: (cents: number) => string
): Verdict {
  const fromDaily = money(evaluation.shortfallFromDailyCents);
  switch (evaluation.verdict) {
    case "AFFORDABLE_DISCRETIONARY":
      return {
        label: "Affordable",
        tone: "positive",
        reason: "Your wants money covers all of it.",
        isHold: false,
      };
    case "AFFORDABLE_WITH_DAILY_SPLIT":
      return {
        label: "Uses daily money",
        tone: "warning",
        // Without pay dates there is no daily amount to speak of.
        reason: hasSchedule
          ? `Takes ${fromDaily} from daily money, leaving ${money(evaluation.newDailyPaceCents)} a day.`
          : `Takes ${fromDaily} from your daily money.`,
        isHold: false,
      };
    case "HOLD_DAILY_THRESHOLD":
      return {
        label: "Hold",
        tone: "negative",
        reason: `Leaves ${money(evaluation.newDailyPaceCents)} a day, below your ${money(evaluation.minDailyPaceCents)} minimum.`,
        isHold: true,
      };
    case "HOLD_PROTECTED_REQUIRED": {
      const spendable =
        evaluation.discretionaryBalanceCents + evaluation.dailyBalanceCents;
      return {
        label: "Not enough",
        tone: "negative",
        reason:
          spendable > 0
            ? `Costs ${money(evaluation.shortfallBeyondSpendableCents)} more than your wants and daily money.`
            : "You have no wants or daily money to spend now.",
        isHold: true,
      };
    }
  }
}
