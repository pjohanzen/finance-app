"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { downloadFile } from "@/lib/download";
import { findBalanceDrift, sortTransactions } from "@/lib/ledger";
import { exportLedgerCsv } from "@/lib/ledgerCsv";
import { Transaction } from "@/types/finance";
import { QuickLogMode } from "@/components/QuickLogSheet";
import { EntryRow } from "@/components/ledger/EntryRow";
import { EntrySheet } from "@/components/ledger/EntrySheet";
import { ImportSheet } from "@/components/ledger/ImportSheet";
import { LedgerFilterBar } from "@/components/ledger/LedgerFilterBar";
import { LedgerTotals } from "@/components/ledger/LedgerTotals";
import {
  buildSearchIndex,
  countFilters,
  filterTransactions,
  groupByDate,
  LedgerFilters,
  NO_FILTERS,
} from "@/components/ledger/ledgerFilters";
import { getPartyLabel } from "@/components/ledger/TransactionSummary";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { GroupedList } from "@/components/ui/GroupedList";

/** Entries drawn at a time, so a ledger with thousands of them stays fast. */
const PAGE_SIZE = 100;

interface LedgerViewProps {
  onOpenQuickLog: (mode?: QuickLogMode) => void;
}

export function LedgerView({ onOpenQuickLog }: LedgerViewProps) {
  const { state, today, deleteTransactions, restoreTransactions } = useFinance();
  const { money, date } = useFormat();
  const { showToast } = useUndoToast();
  const { transactions, accounts, bills } = state;

  const [filters, setFilters] = useState(NO_FILTERS);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [importing, setImporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const newestFirst = useMemo(
    () => sortTransactions(transactions),
    [transactions]
  );
  const searchIndex = useMemo(
    () => buildSearchIndex({ transactions, accounts, bills }),
    [transactions, accounts, bills]
  );
  const filtered = useMemo(
    () => filterTransactions(newestFirst, filters, searchIndex),
    [newestFirst, filters, searchIndex]
  );
  const days = useMemo(
    () => groupByDate(filtered.slice(0, shown)),
    [filtered, shown]
  );
  const drift = useMemo(
    () => findBalanceDrift(accounts, transactions),
    [accounts, transactions]
  );

  const changeFilters = (patch: Partial<LedgerFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setShown(PAGE_SIZE);
  };
  const clearFilters = () => changeFilters(NO_FILTERS);

  const handleDelete = useCallback(
    (tx: Transaction) => {
      const result = deleteTransactions([tx.id]);
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      setProblem(null);
      showToast({
        message: `Deleted entry of ${money(Math.abs(tx.amountCents))}`,
        onUndo: () => {
          const undone = restoreTransactions(result.value);
          if (!undone.ok) setProblem(undone.error);
        },
      });
    },
    [deleteTransactions, restoreTransactions, showToast, money]
  );

  const isFiltered = countFilters(filters) > 0;
  const handleExport = () =>
    downloadFile(
      `payday-router-ledger-${isFiltered ? "filtered-" : ""}${today}.csv`,
      exportLedgerCsv(filtered, accounts),
      "text/csv;charset=utf-8"
    );

  const importButton = (
    <Button size="sm" variant="secondary" onClick={() => setImporting(true)}>
      Import CSV
    </Button>
  );

  return (
    <div className="space-y-6">
      {problem && <InlineAlert tone="error">{problem}</InlineAlert>}
      {drift.map(({ accountId, driftCents }) => (
        <InlineAlert key={accountId} tone="warning">
          {getPartyLabel(accountId, accounts)} holds{" "}
          {money(Math.abs(driftCents))} {driftCents > 0 ? "more" : "less"} than
          its starting balance and entries add up to. Compare it with your bank,
          then correct the balance on the Dashboard.
        </InlineAlert>
      ))}

      <div className="grid grid-cols-3 gap-2 sm:flex">
        <Button size="sm" onClick={() => onOpenQuickLog("expense")}>
          Log Expense
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onOpenQuickLog("income")}
        >
          Log Income
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onOpenQuickLog("transfer")}
        >
          Transfer
        </Button>
      </div>

      {transactions.length === 0 ? (
        <GroupedList>
          <EmptyState
            title="No entries yet"
            description={
              accounts.length === 0
                ? "Add an account on the Dashboard first. What you spend, receive, and move is then listed here."
                : "What you spend, receive, and move is listed here. You can also import a CSV file you exported before."
            }
            action={importButton}
          />
        </GroupedList>
      ) : (
        <>
          <LedgerFilterBar
            filters={filters}
            onChange={changeFilters}
            onClear={clearFilters}
          />
          <LedgerTotals
            entries={filtered}
            accountLabel={
              filters.accountId
                ? getPartyLabel(filters.accountId, accounts)
                : undefined
            }
            actions={
              <span className="flex flex-wrap gap-2">
                {importButton}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={filtered.length === 0}
                  onClick={handleExport}
                >
                  {isFiltered ? "Export Filtered" : "Export All"}
                </Button>
              </span>
            }
          />

          {filtered.length === 0 && (
            <GroupedList>
              <EmptyState
                title="No entries match"
                description="Change the search or the filters to see more."
                action={
                  <Button size="sm" variant="secondary" onClick={clearFilters}>
                    Clear Filters
                  </Button>
                }
              />
            </GroupedList>
          )}
          {days.map((day) => (
            <GroupedList
              key={day.date}
              title={
                day.date === today
                  ? "Today"
                  : date(day.date, { weekday: true })
              }
            >
              <ul>
                {day.entries.map((tx) => (
                  <EntryRow
                    key={tx.id}
                    tx={tx}
                    accountId={filters.accountId}
                    onEdit={setEditing}
                    onDelete={handleDelete}
                  />
                ))}
              </ul>
            </GroupedList>
          ))}
          {filtered.length > shown && (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-[var(--apple-text-secondary)]">
                Showing {shown} of {filtered.length} entries
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setShown(shown + PAGE_SIZE)}
              >
                Show More
              </Button>
            </div>
          )}
        </>
      )}

      <EntrySheet
        tx={editing}
        onClose={() => setEditing(null)}
        onUndoFailed={setProblem}
      />
      <ImportSheet
        open={importing}
        onClose={() => setImporting(false)}
        onUndoFailed={setProblem}
      />
    </div>
  );
}
