"use client";

import React, { memo, useId, useState } from "react";
import { ChevronRight, Pencil, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { toLedgerEntries } from "@/lib/ledger";
import { Transaction } from "@/types/finance";
import { describeOrigin } from "@/components/ledger/entryOrigin";
import { getEffectOn } from "@/components/ledger/ledgerFilters";
import {
  getPartyLabel,
  TransactionSummary,
} from "@/components/ledger/TransactionSummary";
import { Button } from "@/components/ui/Button";
import { Money } from "@/components/ui/Money";

interface EntryRowProps {
  tx: Transaction;
  /** When set, the amount reads as the effect on this account. */
  accountId: string;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}

/** Memoized, so typing in the search box redraws only the rows that change. */
export const EntryRow = memo(function EntryRow({
  tx,
  accountId,
  onEdit,
  onDelete,
}: EntryRowProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="relative after:pointer-events-none after:absolute after:bottom-0 after:left-4 after:right-0 after:h-px after:bg-[var(--apple-divider)] last:after:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-[48px] w-full items-center gap-2 px-4 py-3 text-left transition hover:bg-[var(--apple-hover)]"
      >
        <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <TransactionSummary
            tx={tx}
            effectCents={accountId ? getEffectOn(tx, accountId) : undefined}
          />
        </span>
        <ChevronRight
          className={`h-4 w-4 shrink-0 text-[var(--apple-text-secondary)] transition-transform ${
            open ? "rotate-90" : ""
          }`}
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      <div id={id} hidden={!open} className="space-y-3 px-4 pb-4 pt-1">
        {open && (
          <EntryDetails
            tx={tx}
            onEdit={() => onEdit(tx)}
            onDelete={() => onDelete(tx)}
          />
        )}
      </div>
    </li>
  );
});

function EntryDetails({
  tx,
  onEdit,
  onDelete,
}: {
  tx: Transaction;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { state } = useFinance();
  const { date, money } = useFormat();
  const cutoff = state.paySchedule.cutoffs.find((c) => c.id === tx.cutoffId);
  const isTransfer = tx.type === "transfer";
  // The row above already shows the category, except on these two types.
  const showsCategory = isTransfer || tx.type === "adjustment";
  const facts = [
    showsCategory && tx.category && `Category: ${tx.category}`,
    tx.cutoffId && `Cutoff: ${cutoff?.label ?? "Deleted cutoff"}`,
  ].filter(Boolean);
  const amount = money(Math.abs(tx.amountCents));

  return (
    <>
      {isTransfer && (
        <ul className="space-y-1.5">
          {toLedgerEntries([tx]).map((side) => (
            <li key={side.id} className="flex items-baseline gap-3 text-xs">
              <span className="w-10 shrink-0 text-[var(--apple-text-secondary)]">
                {side.direction === "debit" ? "Debit" : "Credit"}
              </span>
              <span className="min-w-0 flex-1 break-words">
                {getPartyLabel(
                  side.accountId,
                  state.accounts,
                  tx.externalSourceLabel
                )}
              </span>
              <Money
                cents={side.signedCents}
                size="xs"
                className="shrink-0"
                sign={side.direction === "debit" ? "minus" : "plus"}
              />
            </li>
          ))}
        </ul>
      )}
      {[facts.join(" · "), ...describeOrigin(tx, state, date)]
        .filter(Boolean)
        .map((line) => (
          <p
            key={line}
            className="break-words text-xs text-[var(--apple-text-secondary)]"
          >
            {line}
          </p>
        ))}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Edit entry of ${amount}`}
          icon={<Pencil className="h-4 w-4" strokeWidth={1.75} />}
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          size="sm"
          variant="danger"
          aria-label={`Delete entry of ${amount}`}
          icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
          onClick={onDelete}
        >
          Delete
        </Button>
      </div>
    </>
  );
}
