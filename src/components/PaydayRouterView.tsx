"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { PaydayPlanner } from "@/components/payday/PaydayPlanner";
import { PaydayChecklist } from "@/components/payday/PaydayChecklist";
import { PaydayHistory } from "@/components/payday/PaydayHistory";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Feedback";
import { GroupedList } from "@/components/ui/GroupedList";

interface PaydayRouterViewProps {
  onNavigate: (tab: string) => void;
}

export function PaydayRouterView({ onNavigate }: PaydayRouterViewProps) {
  const { state, usableAccounts } = useFinance();
  const openRun = state.paydayRuns.find((r) => r.status === "open");

  if (usableAccounts.length === 0) {
    return (
      <GroupedList>
        <EmptyState
          title="No accounts yet"
          description="Add the account your pay lands in and the accounts it goes to, then come back to split a payout."
          action={
            <Button onClick={() => onNavigate("dashboard")}>
              Go to Dashboard
            </Button>
          }
        />
      </GroupedList>
    );
  }

  if (state.paySchedule.cutoffs.length === 0) {
    return (
      <GroupedList>
        <EmptyState
          title="No pay cutoffs yet"
          description="Set your cutoff dates so each payout covers the right bills."
          action={
            <Button onClick={() => onNavigate("bills")}>
              Set Pay Schedule
            </Button>
          }
        />
      </GroupedList>
    );
  }

  return (
    <div className="space-y-6">
      {openRun ? (
        <PaydayChecklist run={openRun} />
      ) : (
        <PaydayPlanner onNavigate={onNavigate} />
      )}
      <PaydayHistory />
    </div>
  );
}
