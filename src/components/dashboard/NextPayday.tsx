"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getDueBillsForCutoff } from "@/lib/bills";
import { toISODate } from "@/lib/dates";
import { getConfirmedItems } from "@/lib/stateOps";
import { Button } from "@/components/ui/Button";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";

export function NextPayday({ onOpenRouter }: { onOpenRouter: () => void }) {
  const { state, dailyPace } = useFinance();
  const { money, date } = useFormat();
  const openRun = state.paydayRuns.find((r) => r.status === "open");
  const { nextCutoff, nextPayDate } = dailyPace;

  let title: string;
  let detail: string;
  if (openRun) {
    const done = getConfirmedItems(openRun, state.transactions).size;
    title = `${openRun.cutoffLabel} payout of ${money(openRun.payoutCents)}`;
    detail = `${done} of ${openRun.items.length} steps done`;
  } else if (nextCutoff && nextPayDate) {
    const bills = getDueBillsForCutoff(state.bills, nextCutoff.id);
    const total = bills.reduce((sum, b) => sum + b.amountCents, 0);
    title = `${nextCutoff.label}, ${date(toISODate(nextPayDate))}`;
    detail =
      bills.length === 0
        ? "No bills on this cutoff"
        : `${money(total)} for ${bills.length} ${bills.length === 1 ? "bill" : "bills"}`;
  } else {
    return null;
  }

  return (
    <GroupedList title={openRun ? "Payday in progress" : "Next payday"}>
      <GroupedRow>
        <div className="min-w-0">
          <div className="text-[15px] font-medium text-[var(--apple-text)]">
            {title}
          </div>
          <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
            {detail}
          </div>
        </div>
        <Button
          size="sm"
          variant={openRun ? "primary" : "tinted"}
          onClick={onOpenRouter}
          className="shrink-0"
        >
          {openRun ? "Continue" : "Split Payout"}
        </Button>
      </GroupedRow>
    </GroupedList>
  );
}
