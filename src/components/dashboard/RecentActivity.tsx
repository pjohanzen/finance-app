"use client";

import React, { useMemo } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { sortTransactions } from "@/lib/ledger";
import { TransactionSummary } from "@/components/ledger/TransactionSummary";
import { TextButton } from "@/components/ui/Button";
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
        <TextButton onClick={onOpenLedger}>See all</TextButton>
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
