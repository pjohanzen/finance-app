"use client";

import React, { useId, useRef } from "react";
import { Plus, X } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel, getFloorCents } from "@/lib/accounts";
import { centsToInputValue } from "@/lib/currency";
import { Account } from "@/types/finance";
import {
  accountErrorKey,
  amountErrorKey,
  createRow,
  getRemainingCents,
  getRestForRow,
  getRowCents,
  SplitRow,
} from "@/components/planned/splits";
import { Button, IconButton } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { AccountField, MoneyField } from "@/components/ui/Field";

/**
 * Divides an amount over accounts. The form that owns the rows checks them with
 * checkSplits on submit and passes the messages back through `errors`.
 */
export function SplitEditor({
  title,
  accountLabel,
  rows,
  totalCents,
  errors,
  clearError,
  onChange,
  describeRow,
}: {
  title: string;
  accountLabel: string;
  rows: SplitRow[];
  totalCents: number;
  errors: Record<string, string | undefined>;
  clearError: (field: string) => void;
  onChange: (rows: SplitRow[]) => void;
  /** A warning to show under a row, or null. */
  describeRow?: (account: Account, cents: number) => string | null;
}) {
  const { state, usableAccounts } = useFinance();
  const { money } = useFormat();
  const headingId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const remainingCents = getRemainingCents(rows, totalCents);
  const nextAccount = usableAccounts.find(
    (a) => !rows.some((row) => row.accountId === a.id)
  );

  const update = (row: SplitRow, patch: Partial<SplitRow>) => {
    if (patch.accountId !== undefined) clearError(accountErrorKey(row));
    if (patch.amount !== undefined) clearError(amountErrorKey(row));
    clearError("splits");
    onChange(rows.map((r) => (r.key === row.key ? { ...r, ...patch } : r)));
  };

  const remove = (row: SplitRow) => {
    clearError("splits");
    onChange(rows.filter((r) => r.key !== row.key));
    // The pressed button is about to disappear, so keep the focus nearby.
    groupRef.current?.focus();
  };

  const add = () => {
    if (!nextAccount) return;
    clearError("splits");
    onChange([...rows, createRow(nextAccount.id, Math.max(0, remainingCents))]);
  };

  const summary =
    totalCents <= 0
      ? "Enter the amount first"
      : remainingCents === 0
        ? `All of ${money(totalCents)} is assigned`
        : remainingCents > 0
          ? `${money(remainingCents)} left to assign`
          : `${money(-remainingCents)} too much is assigned`;

  return (
    <div
      ref={groupRef}
      role="group"
      aria-labelledby={headingId}
      tabIndex={-1}
      className="space-y-3 border-t border-[var(--apple-divider)] pt-4 !outline-none"
    >
      <h3 id={headingId} className="text-sm font-semibold">
        {title}
      </h3>
      <ul className="space-y-4">
        {rows.map((row) => {
          const account = usableAccounts.find((a) => a.id === row.accountId);
          const floorCents = account ? getFloorCents(account) : 0;
          const restCents = getRestForRow(rows, row.key, totalCents);
          const warning =
            account && describeRow ? describeRow(account, getRowCents(row)) : null;
          const name = account
            ? getAccountLabel(account, state.accounts)
            : "this account";
          return (
            <li key={row.key} className="space-y-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <AccountField
                  label={accountLabel}
                  value={row.accountId}
                  error={errors[accountErrorKey(row)]}
                  hint={
                    account &&
                    `Holds ${money(account.balanceCents)}${
                      floorCents > 0 ? `, floor ${money(floorCents)}` : ""
                    }`
                  }
                  onChange={(e) => update(row, { accountId: e.target.value })}
                />
                <MoneyField
                  label="Amount"
                  value={row.amount}
                  error={errors[amountErrorKey(row)]}
                  onChange={(e) => update(row, { amount: e.target.value })}
                />
              </div>
              {warning && <InlineAlert tone="warning">{warning}</InlineAlert>}
              <div className="flex items-center justify-end gap-1">
                <Button
                  size="sm"
                  variant="plain"
                  disabled={restCents === 0}
                  aria-label={`Assign the rest to ${name}`}
                  onClick={() =>
                    update(row, { amount: centsToInputValue(restCents) })
                  }
                >
                  Assign the Rest
                </Button>
                {rows.length > 1 && (
                  <IconButton
                    label={`Remove ${name}`}
                    tone="danger"
                    onClick={() => remove(row)}
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  </IconButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          role="status"
          className={`text-xs font-medium tabular-nums ${
            totalCents > 0 && remainingCents === 0
              ? "text-[var(--apple-green-text)]"
              : "text-[var(--apple-orange-text)]"
          }`}
        >
          {summary}
        </p>
        <Button
          size="sm"
          variant="secondary"
          disabled={!nextAccount}
          icon={<Plus className="h-4 w-4" strokeWidth={1.75} />}
          onClick={add}
        >
          Add Split
        </Button>
      </div>
      {errors.splits && (
        <p
          role="alert"
          className="text-xs font-medium text-[var(--apple-red-text)]"
        >
          {errors.splits}
        </p>
      )}
    </div>
  );
}
