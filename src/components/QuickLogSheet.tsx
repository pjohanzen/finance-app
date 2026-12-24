"use client";

import React, { useEffect, useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { formatMoney, parseAmountToCents } from "@/lib/currency";
import { EXTERNAL_ACCOUNT_ID, getOutflowRisk } from "@/lib/accounts";
import { getFlowTotals } from "@/lib/ledger";
import { detectCurrentCutoff } from "@/lib/paySchedule";
import { TransactionInput } from "@/lib/stateOps";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { AccountField, DateField, TextField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

export type QuickLogMode = "expense" | "income" | "transfer";

interface QuickLogSheetProps {
  open: boolean;
  initialMode?: QuickLogMode;
  onClose: () => void;
}

const DEFAULT_CATEGORY: Record<QuickLogMode, string> = {
  expense: "Daily",
  income: "Income",
  transfer: "Transfer",
};

const SUBMIT_LABEL: Record<QuickLogMode, string> = {
  expense: "Record Expense",
  income: "Record Income",
  transfer: "Record Transfer",
};

export function QuickLogSheet(props: QuickLogSheetProps) {
  const [mode, setMode] = useState<QuickLogMode>(props.initialMode ?? "expense");
  useEffect(() => {
    if (props.open) setMode(props.initialMode ?? "expense");
  }, [props.open, props.initialMode]);

  return (
    <SheetModal
      open={props.open}
      onClose={props.onClose}
      title="Log an entry"
      maxWidthClass="sm:max-w-md"
      headerLeft={
        <SegmentedControl
          layoutId="quick-log-mode"
          label="Entry type"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "expense", label: "Expense" },
            { value: "income", label: "Income" },
            { value: "transfer", label: "Transfer" },
          ]}
        />
      }
    >
      <QuickLogForm key={mode} mode={mode} onClose={props.onClose} />
    </SheetModal>
  );
}

/** Mounted fresh for each opening and mode, so fields never carry over. */
function QuickLogForm({
  mode,
  onClose,
}: {
  mode: QuickLogMode;
  onClose: () => void;
}) {
  const { state, today, usableAccounts, addTransaction, deleteTransactions } =
    useFinance();
  const { showToast } = useUndoToast();
  const { currencySymbol, locale } = state.settings;

  const daily = usableAccounts.find((a) => a.role === "daily_expense");
  const defaultId = (daily ?? usableAccounts[0])?.id ?? "";
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState(defaultId);
  const [toAccountId, setToAccountId] = useState(
    usableAccounts.find((a) => a.id !== defaultId)?.id ?? ""
  );
  const [externalLabel, setExternalLabel] = useState("");
  const [category, setCategory] = useState(DEFAULT_CATEGORY[mode]);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  if (usableAccounts.length === 0) {
    return (
      <EmptyState
        title="No accounts yet"
        description="Add an account on the Dashboard before logging entries."
      />
    );
  }

  const cents = parseAmountToCents(amount) ?? 0;
  const source = usableAccounts.find((a) => a.id === accountId);
  const risk =
    mode !== "income" && source && cents > 0
      ? getOutflowRisk(source, cents)
      : "none";
  const money = (value: number) => formatMoney(value, currencySymbol, locale);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cents <= 0) {
      setError("Enter an amount greater than 0.");
      amountRef.current?.focus();
      return;
    }
    const input: TransactionInput = {
      type: mode,
      amountCents: cents,
      date,
      accountId,
      category: category.trim() || DEFAULT_CATEGORY[mode],
      note: note.trim(),
      cutoffId: detectCurrentCutoff(state.paySchedule)?.id ?? null,
      ...(mode === "transfer" ? { toAccountId } : {}),
      ...(mode === "transfer" && accountId === EXTERNAL_ACCOUNT_ID
        ? { externalSourceLabel: externalLabel.trim() || "External / Credit" }
        : {}),
    };
    const result = addTransaction(input);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const { outCents, transferredCents } = getFlowTotals([result.value]);
    showToast({
      message:
        transferredCents > 0
          ? `Transferred ${money(cents)}`
          : `Logged ${outCents > 0 ? "−" : "+"}${money(cents)}`,
      onUndo: () => deleteTransactions([result.value.id]),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      <div className="rounded-2xl bg-[var(--apple-fill-subtle)] px-4 py-3 focus-within:ring-2 focus-within:ring-[var(--apple-blue)]">
        <label
          htmlFor="quick-log-amount"
          className="block text-xs font-medium text-[var(--apple-text-secondary)]"
        >
          Amount ({currencySymbol})
        </label>
        <input
          id="quick-log-amount"
          ref={amountRef}
          autoFocus
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
          placeholder="0.00"
          className="mt-1 w-full bg-transparent !text-3xl font-semibold tracking-[-0.025em] tabular-nums !outline-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <AccountField
          label={
            mode === "transfer" ? "From" : mode === "income" ? "Into" : "Account"
          }
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          allowExternal={mode === "transfer"}
        />
        {mode === "transfer" ? (
          <AccountField
            label="To"
            value={toAccountId}
            onChange={(e) => setToAccountId(e.target.value)}
            placeholder="Choose an account"
          />
        ) : (
          <TextField
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        )}
        {mode === "transfer" && accountId === EXTERNAL_ACCOUNT_ID && (
          <TextField
            className="col-span-2"
            label="Where the money comes from"
            value={externalLabel}
            onChange={(e) => setExternalLabel(e.target.value)}
            placeholder="Credit card, cash, another bank"
          />
        )}
        <TextField
          label="Note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional"
        />
        <DateField
          label="Date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      {risk !== "none" && source && (
        <InlineAlert tone="warning">
          {risk === "goes_negative"
            ? `This takes ${source.name} to ${money(source.balanceCents - cents)}.`
            : `This takes ${source.name} below its protected floor of ${money(source.floorCents ?? 0)}.`}
        </InlineAlert>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">
          {risk === "none" ? SUBMIT_LABEL[mode] : "Record Anyway"}
        </Button>
      </div>
    </form>
  );
}
