"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getConfirmedItems } from "@/lib/stateOps";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";

const SHOWN = 6;

export function PaydayHistory() {
  const { state, reopenPaydayRun } = useFinance();
  const { date } = useFormat();
  const [error, setError] = useState<string | null>(null);
  const closed = state.paydayRuns.filter((r) => r.status === "closed");
  if (closed.length === 0) return null;
  const canReopen = !state.paydayRuns.some((r) => r.status === "open");

  const reopen = (id: string) => {
    const result = reopenPaydayRun(id);
    setError(result.ok ? null : result.error);
    if (result.ok) window.scrollTo({ top: 0 });
  };

  return (
    <GroupedList title="Past paydays">
      {error && (
        <div className="p-3">
          <InlineAlert tone="error">{error}</InlineAlert>
        </div>
      )}
      {closed.slice(0, SHOWN).map((run) => {
        const done = getConfirmedItems(run, state.transactions).size;
        return (
          <GroupedRow key={run.id}>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--apple-text)]">
                {run.cutoffLabel}
              </div>
              <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                {date(run.payoutDate)} · {done} of {run.items.length} done
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Money cents={run.payoutCents} size="sm" />
              {canReopen && (
                <Button
                  size="sm"
                  variant="plain"
                  aria-label={`Reopen ${run.cutoffLabel}, ${date(run.payoutDate)}`}
                  onClick={() => reopen(run.id)}
                >
                  Reopen
                </Button>
              )}
            </div>
          </GroupedRow>
        );
      })}
    </GroupedList>
  );
}
