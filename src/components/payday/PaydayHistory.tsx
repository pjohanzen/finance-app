"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { getConfirmedItems } from "@/lib/stateOps";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";

const SHOWN = 6;

export function PaydayHistory() {
  const { state } = useFinance();
  const closed = state.paydayRuns.filter((r) => r.status === "closed");
  if (closed.length === 0) return null;

  return (
    <GroupedList title="Past paydays">
      {closed.slice(0, SHOWN).map((run) => {
        const done = getConfirmedItems(run, state.transactions).size;
        return (
          <GroupedRow key={run.id}>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--apple-text)]">
                {run.cutoffLabel}
              </div>
              <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                {run.payoutDate} · {done} of {run.items.length} done
              </div>
            </div>
            <Money cents={run.payoutCents} size="sm" />
          </GroupedRow>
        );
      })}
    </GroupedList>
  );
}
