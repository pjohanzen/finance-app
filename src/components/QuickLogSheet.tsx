"use client";

import React, { useEffect, useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { formatMoney, parseAmountToCents, todayISODate } from "@/lib/currency";
import { detectCurrentCutoff } from "@/lib/paySchedule";
import { SheetModal } from "@/components/ui/SheetModal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

export type QuickLogMode = "expense" | "transfer";

interface QuickLogSheetProps {
  open: boolean;
  initialMode?: QuickLogMode;
  onClose: () => void;
}

export function QuickLogSheet({
  open,
  initialMode = "expense",
  onClose,
}: QuickLogSheetProps) {
  const { state, addTransaction, deleteTransaction } = useFinance();
  const { showToast } = useUndoToast();
  const activeAccounts = state.accounts.filter((a) => !a.archived);
  const { currencySymbol, locale } = state.settings;

  const [mode, setMode] = useState<QuickLogMode>(initialMode);
  const [amountInput, setAmountInput] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [externalLabel, setExternalLabel] = useState("");
  const [category, setCategory] = useState("Daily");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayISODate());
  const [cutoffId, setCutoffId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setAmountInput("");
    setCategory("Daily");
    setNote("");
    setExternalLabel("");
    setDate(todayISODate());
    setError(null);

    const defaultDaily =
      activeAccounts.find((a) => a.role === "daily_expense") ??
      activeAccounts[0];
    setAccountId(defaultDaily?.id ?? "external");
    setToAccountId(
      activeAccounts.find((a) => a.id !== defaultDaily?.id)?.id ??
        activeAccounts[0]?.id ??
        ""
    );

    const detected = detectCurrentCutoff(state.paySchedule);
    setCutoffId(detected?.id ?? "");

    const timer = setTimeout(() => {
      amountRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [open, initialMode, state.accounts, state.paySchedule]);

  const handleModeSwitch = (nextMode: QuickLogMode) => {
    setMode(nextMode);
    setError(null);
    if (nextMode === "transfer") {
      setAccountId(activeAccounts[0]?.id ?? "external");
      setToAccountId(activeAccounts[1]?.id ?? activeAccounts[0]?.id ?? "");
    } else {
      const defaultDaily =
        activeAccounts.find((a) => a.role === "daily_expense") ??
        activeAccounts[0];
      setAccountId(defaultDaily?.id ?? "");
    }
    requestAnimationFrame(() => amountRef.current?.focus());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseAmountToCents(amountInput);
    if (!cents || cents <= 0) {
      setError("Enter an amount greater than 0.");
      amountRef.current?.focus();
      return;
    }

    if (mode === "expense") {
      if (!accountId || accountId === "external") {
        setError("Select an account to deduct from.");
        return;
      }
      const created = addTransaction({
        type: "expense",
        amountCents: cents,
        accountId,
        date: date || todayISODate(),
        category: category.trim() || "Expense",
        note: note.trim(),
        cutoffId: cutoffId || null,
      });
      const accName =
        activeAccounts.find((a) => a.id === accountId)?.name ?? "account";
      showToast({
        message: `Logged −${formatMoney(cents, currencySymbol, locale)} from ${accName}`,
        onUndo: () => deleteTransaction(created.id),
      });
      onClose();
      return;
    }

    if (!toAccountId) {
      setError("Select a destination account.");
      return;
    }
    if (accountId === toAccountId) {
      setError("Source and destination accounts must differ.");
      return;
    }

    const created = addTransaction({
      type: "transfer",
      amountCents: cents,
      accountId,
      toAccountId,
      externalSourceLabel:
        accountId === "external"
          ? externalLabel.trim() || "External / Credit"
          : undefined,
      date: date || todayISODate(),
      category: "Transfer",
      note: note.trim(),
      cutoffId: cutoffId || null,
    });
    const toName =
      activeAccounts.find((a) => a.id === toAccountId)?.name ?? "account";
    showToast({
      message: `Transferred ${formatMoney(cents, currencySymbol, locale)} to ${toName}`,
      onUndo: () => deleteTransaction(created.id),
    });
    onClose();
  };

  return (
    <SheetModal
      open={open}
      onClose={onClose}
      maxWidthClass="sm:max-w-md"
      headerLeft={
        <SegmentedControl
          layoutId="quick-log-mode"
          size="sm"
          value={mode}
          onChange={handleModeSwitch}
          options={[
            { value: "expense", label: "Expense" },
            { value: "transfer", label: "Transfer" },
          ]}
        />
      }
    >
      {activeAccounts.length === 0 ? (
        <div className="py-8 text-center text-sm text-[var(--apple-text-secondary)]">
          Add an account on the Dashboard before logging transactions.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl bg-[var(--apple-red-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--apple-red)]">
              {error}
            </div>
          )}

          {/* Hero Amount Input */}
          <div className="rounded-2xl bg-[var(--apple-fill-subtle)] px-4 py-3">
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
              Amount ({currencySymbol})
            </label>
            <input
              ref={amountRef}
              type="number"
              step="0.01"
              min="0.01"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              className="mt-1 w-full bg-transparent text-3xl font-semibold tracking-[-0.025em] tabular-nums focus:outline-none"
            />
          </div>

          {mode === "expense" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    Account
                  </label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Food, Transport..."
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    Note
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional"
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    From
                  </label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                    <option value="external">External / Credit</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    To
                  </label>
                  <select
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {accountId === "external" && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    External Source Label
                  </label>
                  <input
                    type="text"
                    value={externalLabel}
                    onChange={(e) => setExternalLabel(e.target.value)}
                    placeholder="e.g., Credit Line, Cash Deposit"
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    Note
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional"
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl px-4 text-sm font-medium text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-hover)] active:scale-[0.98]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-[var(--apple-blue)] px-5 text-sm font-medium text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-[0.98]"
            >
              {mode === "expense" ? "Record Expense" : "Record Transfer"}
            </button>
          </div>
        </form>
      )}
    </SheetModal>
  );
}
