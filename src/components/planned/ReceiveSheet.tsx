"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { getAccountLabel, getPayrollAccount } from "@/lib/accounts";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { isValidISODate } from "@/lib/dates";
import { PendingInflow } from "@/types/finance";
import { SplitEditor } from "@/components/planned/SplitEditor";
import {
  checkSplits,
  createRow,
  describeOutflow,
  getRowCents,
} from "@/components/planned/splits";
import { revertReceipt } from "@/components/planned/undo";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { AccountField, DateField, MoneyField } from "@/components/ui/Field";
import { Money } from "@/components/ui/Money";
import { SheetModal } from "@/components/ui/SheetModal";
import { Switch } from "@/components/ui/Switch";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

interface FormProps {
  inflow: PendingInflow;
  onClose: () => void;
  /** Shows an error from an Undo, which happens after the sheet is gone. */
  onProblem: (error: string | null) => void;
}

export function ReceiveSheet({
  open,
  openId,
  inflow,
  ...form
}: Omit<FormProps, "inflow"> & {
  open: boolean;
  openId: number;
  inflow: PendingInflow | null;
}) {
  return (
    <SheetModal
      open={open}
      onClose={form.onClose}
      title={inflow ? `Receive from ${inflow.source}` : "Receive money"}
    >
      {inflow && <ReceiveForm key={openId} inflow={inflow} {...form} />}
    </SheetModal>
  );
}

function ReceiveForm({ inflow, onClose, onProblem }: FormProps) {
  const finance = useFinance();
  const { state, today, usableAccounts, receivePendingInflow } = finance;
  const { showToast } = useUndoToast();
  const { money } = useFormat();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);
  const [amount, setAmount] = useState(centsToInputValue(inflow.amountCents));
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState(() => {
    const landing = getPayrollAccount(state) ?? usableAccounts[0];
    return landing ? [createRow(landing.id, inflow.amountCents)] : [];
  });
  // Chosen items by id, with the paying account. "" follows the first split.
  const [buying, setBuying] = useState<Record<string, string>>({});
  // The button stays clickable while the sheet slides away.
  const saved = useRef(false);

  if (usableAccounts.length === 0) {
    return (
      <EmptyState
        title="No accounts yet"
        description="Add the account this money goes into on the Dashboard."
      />
    );
  }

  const receivedCents = Math.max(0, parseAmountToCents(amount) ?? 0);
  const missingCents = inflow.amountCents - receivedCents;
  const wishes = state.plannedPurchases.filter((p) => p.status !== "PURCHASED");
  const chosen = wishes
    .filter((item) => item.id in buying)
    .map((item) => ({
      item,
      accountId: buying[item.id] || rows[0]?.accountId || "",
    }));

  // One warning for each paying account, with the arriving money counted first.
  const warnings = usableAccounts.flatMap((account) => {
    const outCents = chosen
      .filter((c) => c.accountId === account.id)
      .reduce((sum, c) => sum + c.item.amountCents, 0);
    const inCents = rows
      .filter((row) => row.accountId === account.id)
      .reduce((sum, row) => sum + getRowCents(row), 0);
    const text = describeOutflow(
      account,
      { outCents, inCents },
      money,
      getAccountLabel(account, state.accounts)
    );
    return text ? { id: account.id, text } : [];
  });

  const handleAmount = (text: string) => {
    // A single account keeps taking all of it, so there is nothing to correct.
    if (rows.length === 1 && getRowCents(rows[0]) === receivedCents) {
      setRows([{ ...rows[0], amount: text }]);
    }
    setAmount(text);
    setErrors({});
    setFormError(null);
  };

  const setPayer = (id: string, accountId: string) => {
    setBuying((prev) => ({ ...prev, [id]: accountId }));
    setFormError(null);
  };
  const toggle = (id: string, on: boolean) => {
    if (on) return setPayer(id, "");
    setBuying(({ [id]: _removed, ...rest }) => {
      void _removed;
      return rest;
    });
    setFormError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const { splits, errors: splitErrors } = checkSplits(rows, receivedCents);
    const found = {
      ...splitErrors,
      ...(receivedCents > 0 ? {} : { amount: "Enter the amount you received." }),
      ...(isValidISODate(date) ? {} : { date: "Choose a date." }),
    };
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const result = receivePendingInflow({
      id: inflow.id,
      receivedCents,
      splits,
      purchases: chosen.map(({ item, accountId }) => ({
        purchaseId: item.id,
        accountId,
      })),
      date,
    });
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    const bought = chosen.map((c) => c.item);
    const extra =
      bought.length === 0
        ? ""
        : bought.length === 1
          ? `, bought ${bought[0].name}`
          : `, bought ${bought.length} items`;
    showToast({
      message: `Received ${money(receivedCents)} from ${inflow.source}${extra}`,
      onUndo: () => onProblem(revertReceipt(finance, inflow, bought)),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <MoneyField
          label="Amount that arrived"
          value={amount}
          error={errors.amount}
          hint={
            receivedCents > 0 && missingCents > 0
              ? `${money(missingCents)} less than expected. Add a new inflow if the rest is still coming.`
              : `Expected ${money(inflow.amountCents)}.`
          }
          onChange={(e) => handleAmount(e.target.value)}
        />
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
      </div>

      <SplitEditor
        title="Put it into"
        accountLabel="Into"
        rows={rows}
        totalCents={receivedCents}
        errors={errors}
        clearError={clearError}
        onChange={(next) => {
          setRows(next);
          setFormError(null);
        }}
      />

      {wishes.length > 0 && (
        <section className="space-y-3 border-t border-[var(--apple-divider)] pt-4">
          <div>
            <h3 className="text-sm font-semibold">Buy with it (optional)</h3>
            <p className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
              Logs these planned items as bought on the same date.
            </p>
          </div>
          <ul className="space-y-3">
            {wishes.map((item) => {
              const isOn = item.id in buying;
              return (
                <li key={item.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words text-sm">
                      {item.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Money cents={item.amountCents} size="sm" />
                      <Switch
                        checked={isOn}
                        onChange={(on) => toggle(item.id, on)}
                        label={`Buy ${item.name}`}
                      />
                    </span>
                  </div>
                  {isOn && (
                    <AccountField
                      label={`Pay for ${item.name} from`}
                      value={buying[item.id] || rows[0]?.accountId}
                      onChange={(e) => setPayer(item.id, e.target.value)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {warnings.map(({ id, text }) => (
            <InlineAlert key={id} tone="warning">
              {text}
            </InlineAlert>
          ))}
        </section>
      )}

      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">
          {warnings.length > 0 ? "Receive Anyway" : "Receive"}
        </Button>
      </div>
    </form>
  );
}
