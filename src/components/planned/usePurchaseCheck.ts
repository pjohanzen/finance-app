"use client";

import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { evaluatePurchase } from "@/lib/purchaseEvaluator";
import { describeVerdict } from "@/components/planned/verdict";

/** Judges a price against the money that can be spent today. */
export function usePurchaseCheck() {
  const { state, dailyPace } = useFinance();
  const { money } = useFormat();
  return (priceCents: number) => {
    const evaluation = evaluatePurchase({
      itemAmountCents: priceCents,
      accounts: state.accounts,
      dailyPace,
      minDailyPaceCents: state.settings.minDailyPaceCents,
    });
    return {
      evaluation,
      verdict: describeVerdict(evaluation, dailyPace.hasSchedule, money),
    };
  };
}
