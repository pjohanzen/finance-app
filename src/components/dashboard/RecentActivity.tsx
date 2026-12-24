"use client";

import React, { useMemo } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { sortTransactions } from "@/lib/ledger";
import { TransactionSummary } from "@/components/ledger/TransactionSummary";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";

const SHOWN = 5;

export function RecentActivity({ onOpenLedger }: { onOpenLedger: () => void }) {
  const { transactions } = useFinance().state;
  const { date } = useFormat();
  const latest = useMemo(
    () => sortTransactions(transactions).slice(0, SHOWN),
    [transactions]
  );
  if (latest.length === 0) return null;

  return (
    <GroupedList
      title="Recent activity"
      headerRight={
        <button
          type="button"
          onClick={onOpenLedger}
          className="text-xs font-medium text-[var(--apple-blue-text)]"
        >
          See all
        </button>
      }
    >
      {latest.map((tx) => (
        <GroupedRow key={tx.id}>
          <TransactionSummary tx={tx} date={date(tx.date)} />
        </GroupedRow>
      ))}
    </GroupedList>
  );
}
