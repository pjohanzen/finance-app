"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { formatMoney, parseAmountToCents } from "@/lib/currency";
import { EXTERNAL_ACCOUNT_ID, getOutflowRisk } from "@/lib/accounts";
import { getFlowTotals } from "@/lib/ledger";
import { parseISODate } from "@/lib/dates";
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

export function QuickLogSheet({
  open,
  initialMode = "expense",
  onClose,
}: QuickLogSheetProps) {
  const [mode, setMode] = useState(initialMode);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setMode(initialMode);
  }

  return (
    <SheetModal
      open={open}
      onClose={onClose}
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
      <QuickLogForm mode={mode} onClose={onClose} />
    </SheetModal>
  );
}

/** Mounted fresh for each opening. Changing the type keeps what was typed. */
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
  const [pickedId, setPickedId] = useState(defaultId);
  // Null until picked, so the default is never the account the money comes from.
  const [pickedToId, setPickedToId] = useState<string | null>(null);
  const [externalLabel, setExternalLabel] = useState("");
  // Null until typed, so the default follows the type.
  const [typedCategory, setTypedCategory] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [problem, setProblem] = useState<{
    mode: QuickLogMode;
    text: string;
  } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  if (usableAccounts.length === 0) {
    return (
      <EmptyState
        title="No accounts yet"
        description="Add an account on the Dashboard before logging entries."
      />
    );
  }

  // Only a transfer can start outside your accounts.
  const accountId =
    mode !== "transfer" && pickedId === EXTERNAL_ACCOUNT_ID
      ? defaultId
      : pickedId;
  const otherIds = usableAccounts.map((a) => a.id).filter((id) => id !== defaultId);
  const toAccountId =
    pickedToId ?? [...otherIds, defaultId].find((id) => id !== accountId) ?? "";
  // A transfer has no category field, so one typed before must not be saved unseen.
  const category =
    (mode === "transfer" ? null : typedCategory) ?? DEFAULT_CATEGORY[mode];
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
      setProblem({ mode, text: "Enter an amount greater than 0." });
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
      cutoffId:
        detectCurrentCutoff(state.paySchedule, parseISODate(date) ?? undefined)
          ?.id ?? null,
      ...(mode === "transfer" ? { toAccountId } : {}),
      ...(mode === "transfer" && accountId === EXTERNAL_ACCOUNT_ID
        ? { externalSourceLabel: externalLabel.trim() || "External / Credit" }
        : {}),
    };
    const result = addTransaction(input);
    if (!result.ok) {
      setProblem({ mode, text: result.error });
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
      {problem?.mode === mode && (
        <InlineAlert tone="error">{problem.text}</InlineAlert>
      )}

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
            setProblem(null);
          }}
          placeholder="0.00"
          className="mt-1 w-full bg-transparent !text-3xl font-semibold tracking-[-0.025em] tabular-nums !outline-none"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AccountField
          label={
            mode === "transfer" ? "From" : mode === "income" ? "Into" : "Account"
          }
          value={accountId}
          onChange={(e) => setPickedId(e.target.value)}
          allowExternal={mode === "transfer"}
        />
        {mode === "transfer" ? (
          <AccountField
            label="To"
            value={toAccountId}
            onChange={(e) => setPickedToId(e.target.value)}
            placeholder="Choose an account"
          />
        ) : (
          <TextField
            label="Category"
            value={category}
            onChange={(e) => setTypedCategory(e.target.value)}
          />
        )}
        {mode === "transfer" && accountId === EXTERNAL_ACCOUNT_ID && (
          <TextField
            className="sm:col-span-2"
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
