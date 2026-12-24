"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { isValidISODate } from "@/lib/dates";
import { Account, PlannedPurchase } from "@/types/finance";
import { SplitEditor } from "@/components/planned/SplitEditor";
import {
  checkSplits,
  createRow,
  describeOutflow,
  getRowCents,
  SplitRow,
  suggestPayment,
} from "@/components/planned/splits";
import { getError } from "@/components/planned/undo";
import { usePurchaseCheck } from "@/components/planned/usePurchaseCheck";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { DateField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

interface FormProps {
  item: PlannedPurchase;
  onClose: () => void;
  /** Shows an error from an Undo, which happens after the sheet is gone. */
  onProblem: (error: string | null) => void;
}

export function BuySheet({
  open,
  openId,
  item,
  ...form
}: Omit<FormProps, "item"> & {
  open: boolean;
  openId: number;
  item: PlannedPurchase | null;
}) {
  const { money } = useFormat();
  return (
    <SheetModal
      open={open}
      onClose={form.onClose}
      title={item ? `Buy ${item.name}` : "Buy item"}
      subtitle={item ? money(item.amountCents) : undefined}
    >
      {item && <BuyForm key={openId} item={item} {...form} />}
    </SheetModal>
  );
}

function firstRows(accounts: Account[], priceCents: number): SplitRow[] {
  const splits = suggestPayment(accounts, priceCents);
  if (splits.length > 0) {
    return splits.map((s) => createRow(s.accountId, s.amountCents));
  }
  const fallback =
    accounts.find((a) => a.role === "discretionary") ??
    accounts.find((a) => a.role === "daily_expense") ??
    accounts[0];
  return fallback ? [createRow(fallback.id)] : [];
}

function BuyForm({ item, onClose, onProblem }: FormProps) {
  const { today, usableAccounts, buyPlannedPurchase, undoPlannedPurchase } =
    useFinance();
  const { showToast } = useUndoToast();
  const { money } = useFormat();
  const { verdict } = usePurchaseCheck()(item.amountCents);
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState(() =>
    firstRows(usableAccounts, item.amountCents)
  );
  // The button stays clickable while the sheet slides away.
  const saved = useRef(false);

  if (usableAccounts.length === 0) {
    return (
      <EmptyState
        title="No accounts yet"
        description="Add the account you pay from on the Dashboard."
      />
    );
  }

  const describeRow = (account: Account, outCents: number) =>
    describeOutflow(account, { outCents }, money);
  const isRisky =
    verdict.isHold ||
    rows.some((row) => {
      const account = usableAccounts.find((a) => a.id === row.accountId);
      return account && describeRow(account, getRowCents(row)) !== null;
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const { splits, errors: splitErrors } = checkSplits(rows, item.amountCents);
    const found = {
      ...splitErrors,
      ...(isValidISODate(date) ? {} : { date: "Choose a date." }),
    };
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const result = buyPlannedPurchase({ id: item.id, payments: splits, date });
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    showToast({
      message: `Bought ${item.name} for ${money(item.amountCents)}`,
      onUndo: () => onProblem(getError(undoPlannedPurchase(item.id))),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {verdict.isHold && (
        <InlineAlert tone="warning">
          {verdict.label}. {verdict.reason}
        </InlineAlert>
      )}
      <DateField
        label="Date"
        value={date}
        error={errors.date}
        onChange={(e) => {
          setDate(e.target.value);
          clearError("date");
          setFormError(null);
        }}
      />
      <SplitEditor
        title="Pay with"
        accountLabel="From"
        rows={rows}
        totalCents={item.amountCents}
        errors={errors}
        clearError={clearError}
        onChange={(next) => {
          setRows(next);
          setFormError(null);
        }}
        describeRow={describeRow}
      />
      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">{isRisky ? "Buy Anyway" : "Buy"}</Button>
      </div>
    </form>
  );
}
