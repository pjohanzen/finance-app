"use client";

import React, { useMemo, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import {
  EXTERNAL_ACCOUNT_ID,
  getAccountLabel,
  getFloorStatus,
} from "@/lib/accounts";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { isValidISODate } from "@/lib/dates";
import {
  TransactionPatch,
  updateTransaction as updateTransactionInState,
} from "@/lib/stateOps";
import { Transaction } from "@/types/finance";
import { describeOrigin } from "@/components/ledger/entryOrigin";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import {
  DateField,
  MoneyField,
  SelectField,
  TextField,
} from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

export function EntrySheet({
  tx,
  onClose,
  onUndoFailed,
}: {
  /** The entry to edit. Null keeps the sheet closed. */
  tx: Transaction | null;
  onClose: () => void;
  onUndoFailed: (error: string) => void;
}) {
  return (
    <SheetModal
      open={tx !== null}
      onClose={onClose}
      title="Edit entry"
      maxWidthClass="sm:max-w-md"
    >
      {tx && (
        <EntryForm tx={tx} onClose={onClose} onUndoFailed={onUndoFailed} />
      )}
    </SheetModal>
  );
}

function EntryForm({
  tx,
  onClose,
  onUndoFailed,
}: {
  tx: Transaction;
  onClose: () => void;
  onUndoFailed: (error: string) => void;
}) {
  const { state, updateTransaction } = useFinance();
  const { money, date: formatDate } = useFormat();
  const { showToast } = useUndoToast();
  const { cutoffs } = state.paySchedule;
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);

  const [amount, setAmount] = useState(
    centsToInputValue(Math.abs(tx.amountCents))
  );
  const [date, setDate] = useState(tx.date);
  const [accountId, setAccountId] = useState(tx.accountId);
  const [toAccountId, setToAccountId] = useState(tx.toAccountId ?? "");
  const [source, setSource] = useState(tx.externalSourceLabel ?? "");
  const [category, setCategory] = useState(tx.category);
  const [note, setNote] = useState(tx.note);
  const [cutoffId, setCutoffId] = useState(tx.cutoffId ?? "");

  const isTransfer = tx.type === "transfer";
  const isCorrection = tx.type === "adjustment";
  const fromOutside = accountId === EXTERNAL_ACCOUNT_ID;
  const origin = describeOrigin(tx, state, formatDate);
  const cents = parseAmountToCents(amount) ?? 0;

  const edit =
    (field: string, set: (value: string) => void) =>
    (e: { target: { value: string } }) => {
      set(e.target.value);
      clearError(field);
      setFormError(null);
    };

  const formPatch = useMemo<TransactionPatch>(
    () => ({
      // The field shows no sign, so a correction keeps the one it has.
      amountCents: isCorrection && tx.amountCents < 0 ? -cents : cents,
      date,
      accountId,
      category: category.trim(),
      note: note.trim(),
      cutoffId: cutoffId || null,
      ...(isTransfer
        ? {
            toAccountId,
            externalSourceLabel: fromOutside
              ? source.trim() || undefined
              : undefined,
          }
        : {}),
    }),
    [
      cents,
      date,
      accountId,
      category,
      note,
      cutoffId,
      isTransfer,
      toAccountId,
      fromOutside,
      source,
      isCorrection,
      tx.amountCents,
    ]
  );

  // Preview the edit without touching state, so a floor or overdraft is caught first.
  const warnings = useMemo(() => {
    if (cents <= 0 || !isValidISODate(date)) return [];
    const projected = updateTransactionInState(state, tx.id, formPatch);
    if (!projected.ok) return [];
    const messages: Array<{ id: string; text: string }> = [];
    for (const account of projected.state.accounts) {
      if (account.archived) continue;
      const before = state.accounts.find((a) => a.id === account.id);
      if (!before || account.balanceCents >= before.balanceCents) continue;
      const label = getAccountLabel(account, state.accounts);
      if (account.balanceCents < 0) {
        messages.push({
          id: account.id,
          text: `This takes ${label} to ${money(account.balanceCents)}.`,
        });
        continue;
      }
      const floor = getFloorStatus(account, account.balanceCents);
      if (floor.state === "breached") {
        messages.push({
          id: account.id,
          text: `This takes ${label} below its protected floor of ${money(
            floor.floorCents
          )}.`,
        });
      }
    }
    return messages;
  }, [cents, date, state, tx.id, formPatch, money]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = {
      amount: cents > 0 ? undefined : "Enter an amount greater than 0.",
      date: isValidISODate(date) ? undefined : "Enter a valid date.",
      toAccountId:
        isTransfer && toAccountId === accountId
          ? "Choose a different account from the first."
          : undefined,
      category:
        category.trim() || !tx.category ? undefined : "Enter a category.",
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const result = updateTransaction(tx.id, formPatch);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    showToast({
      message: `Saved entry of ${money(cents)}`,
      onUndo: () => {
        const undone = updateTransaction(tx.id, editableFields(tx));
        if (!undone.ok) onUndoFailed(undone.error);
      },
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {origin.length > 0 && (
        <InlineAlert tone="info">{origin.join(" ")}</InlineAlert>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <MoneyField
          label="Amount"
          hint={
            isCorrection
              ? tx.amountCents < 0
                ? "Lowers the balance."
                : "Raises the balance."
              : undefined
          }
          value={amount}
          error={errors.amount}
          onChange={edit("amount", setAmount)}
        />
        <DateField
          label="Date"
          value={date}
          error={errors.date}
          onChange={edit("date", setDate)}
        />
        <EntryAccountField
          label={isTransfer ? "From" : "Account"}
          className={isTransfer ? undefined : "sm:col-span-2"}
          value={accountId}
          savedId={tx.accountId}
          allowExternal={isTransfer}
          onChange={(e) => {
            setAccountId(e.target.value);
            clearError("toAccountId");
            setFormError(null);
          }}
        />
        {isTransfer && (
          <EntryAccountField
            label="To"
            value={toAccountId}
            savedId={tx.toAccountId ?? ""}
            error={errors.toAccountId}
            onChange={edit("toAccountId", setToAccountId)}
          />
        )}
        {isTransfer && fromOutside && (
          <TextField
            className="sm:col-span-2"
            label="Where the money comes from"
            value={source}
            placeholder="Credit card, cash, another bank"
            onChange={edit("source", setSource)}
          />
        )}
        <TextField
          label="Category"
          value={category}
          error={errors.category}
          onChange={edit("category", setCategory)}
        />
        <SelectField
          label="Cutoff"
          value={cutoffId}
          onChange={edit("cutoffId", setCutoffId)}
        >
          <option value="">No cutoff</option>
          {cutoffs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
          {tx.cutoffId && !cutoffs.some((c) => c.id === tx.cutoffId) && (
            <option value={tx.cutoffId}>Deleted cutoff</option>
          )}
        </SelectField>
        <TextField
          className="sm:col-span-2"
          label="Note (optional)"
          value={note}
          onChange={edit("note", setNote)}
        />
      </div>

      {warnings.map((warning) => (
        <InlineAlert key={warning.id} tone="warning">
          {warning.text}
        </InlineAlert>
      ))}

      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}

      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">
          {warnings.length > 0 ? "Save Anyway" : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}

function editableFields(tx: Transaction): TransactionPatch {
  return {
    amountCents: tx.amountCents,
    date: tx.date,
    accountId: tx.accountId,
    toAccountId: tx.toAccountId,
    externalSourceLabel: tx.externalSourceLabel,
    category: tx.category,
    note: tx.note,
    cutoffId: tx.cutoffId,
  };
}

/**
 * Like AccountField, but it also lists the account the entry is on now. That one
 * can be archived, and without it the field would show some other account.
 */
function EntryAccountField({
  savedId,
  allowExternal = false,
  ...rest
}: Omit<React.ComponentProps<typeof SelectField>, "children"> & {
  savedId: string;
  allowExternal?: boolean;
}) {
  const { state, usableAccounts } = useFinance();
  const isListed =
    (allowExternal && savedId === EXTERNAL_ACCOUNT_ID) ||
    usableAccounts.some((a) => a.id === savedId);
  const saved = state.accounts.find((a) => a.id === savedId);
  return (
    <SelectField {...rest}>
      {!isListed && (
        <option value={savedId}>
          {saved
            ? `${getAccountLabel(saved, state.accounts)} (archived)`
            : "Deleted account"}
        </option>
      )}
      {usableAccounts.map((a) => (
        <option key={a.id} value={a.id}>
          {getAccountLabel(a, state.accounts)}
        </option>
      ))}
      {allowExternal && (
        <option value={EXTERNAL_ACCOUNT_ID}>External / Credit</option>
      )}
    </SelectField>
  );
}
