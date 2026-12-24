"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel } from "@/lib/accounts";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";

export interface HistoryItem {
  id: string;
  name: string;
  cents: number;
  transactionIds?: string[];
  note?: string;
}

interface HistoryProps {
  items: HistoryItem[];
  direction: "in" | "out";
  footer: string;
  /** Names the Undo button of an item for screen readers. */
  undoLabel: (name: string) => string;
  onUndo: (item: HistoryItem) => void;
}

/** Finished items, closed at first. Dates and accounts come from the ledger. */
export function HistoryList({
  title,
  ...props
}: HistoryProps & { title: string }) {
  if (props.items.length === 0) return null;
  return (
    <Disclosure title={`${title} (${props.items.length})`}>
      <HistoryRows {...props} />
    </Disclosure>
  );
}

function HistoryRows({
  items,
  direction,
  footer,
  undoLabel,
  onUndo,
}: HistoryProps) {
  const { accounts, transactions } = useFinance().state;
  const { date } = useFormat();
  const entryById = new Map(transactions.map((t) => [t.id, t]));
  const rows = items
    .map((item) => {
      const entries = (item.transactionIds ?? []).flatMap(
        (id) => entryById.get(id) ?? []
      );
      const names = entries.flatMap((entry) => {
        const account = accounts.find((a) => a.id === entry.accountId);
        return account ? getAccountLabel(account, accounts) : [];
      });
      return { item, day: entries[0]?.date ?? "", names };
    })
    .sort((a, b) => b.day.localeCompare(a.day));

  return (
    <GroupedList footer={footer}>
      {rows.map(({ item, day, names }) => (
        <GroupedRow key={item.id}>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-medium text-[var(--apple-text)]">
              {item.name}
            </span>
            <span className="mt-0.5 block break-words text-xs text-[var(--apple-text-secondary)]">
              {[
                day ? date(day) : "No ledger entry",
                names.join(" and "),
                item.note,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <Money
            cents={item.cents}
            size="sm"
            className="shrink-0"
            tone={direction === "in" ? "positive" : "default"}
            sign={direction === "in" ? "plus" : "minus"}
          />
          <Button
            size="sm"
            variant="plain"
            className="-mr-2 shrink-0"
            aria-label={undoLabel(item.name)}
            onClick={() => onUndo(item)}
          >
            Undo
          </Button>
        </GroupedRow>
      ))}
    </GroupedList>
  );
}
