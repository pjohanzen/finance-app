"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { EXTERNAL_ACCOUNT_ID, getAccountLabel } from "@/lib/accounts";
import { Money } from "@/components/ui/Money";
import { Account, Transaction, TransactionType } from "@/types/finance";

export const TYPE_LABELS: Record<TransactionType, string> = {
  expense: "Expense",
  income: "Income",
  transfer: "Transfer",
  bill_paid: "Bill paid",
  adjustment: "Balance correction",
};

export function getPartyLabel(
  accountId: string | null | undefined,
  accounts: Account[],
  externalLabel?: string
): string {
  if (accountId === EXTERNAL_ACCOUNT_ID) return externalLabel || "External";
  const account = accounts.find((a) => a.id === accountId);
  return account ? getAccountLabel(account, accounts) : "Deleted account";
}

/** Name, place, and amount of one entry. Fills a GroupedRow. */
export function TransactionSummary({
  tx,
  date,
  effectCents,
}: {
  tx: Transaction;
  /** Shown before the details, where rows are not already grouped by day. */
  date?: string;
  /** Effect on one account, when the list is about that account. */
  effectCents?: number;
}) {
  const { accounts } = useFinance().state;
  const from = getPartyLabel(tx.accountId, accounts, tx.externalSourceLabel);
  const isTransfer = tx.type === "transfer";
  const title = isTransfer
    ? `${from} → ${getPartyLabel(tx.toAccountId, accounts)}`
    : tx.note || tx.category || TYPE_LABELS[tx.type];
  const details = [
    date,
    isTransfer ? "Transfer" : from,
    isTransfer
      ? tx.note
      : tx.type === "adjustment"
        ? TYPE_LABELS.adjustment
        : tx.category !== title
          ? tx.category
          : null,
  ].filter(Boolean);

  // A correction is stored with its sign. Everything else gets one from its type.
  const signed =
    effectCents ??
    (tx.type === "expense" || tx.type === "bill_paid"
      ? -tx.amountCents
      : tx.amountCents);
  const neutral = isTransfer && effectCents === undefined;

  return (
    <>
      <span className="min-w-0">
        <span className="block break-words text-sm font-medium text-[var(--apple-text)]">
          {title}
        </span>
        <span className="mt-0.5 block break-words text-xs text-[var(--apple-text-secondary)]">
          {details.join(" · ")}
        </span>
      </span>
      <Money
        cents={signed}
        size="sm"
        className="shrink-0"
        tone={tx.type === "income" ? "positive" : "default"}
        sign={neutral ? "none" : signed < 0 ? "minus" : "plus"}
      />
    </>
  );
}
