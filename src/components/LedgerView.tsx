"use client";

import React, { useMemo, useState } from "react";
import { Pencil, Trash2, Search, ArrowLeftRight } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { Transaction, TransactionType } from "@/types/finance";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { QuickLogMode } from "@/components/QuickLogSheet";
import { Money } from "@/components/ui/Money";
import { GroupedList } from "@/components/ui/GroupedList";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SheetModal } from "@/components/ui/SheetModal";
import { StatusBadge, BadgeVariant } from "@/components/ui/StatusBadge";

interface LedgerViewProps {
  onOpenQuickLog: (mode?: QuickLogMode) => void;
}

const TYPE_META: Record<
  TransactionType,
  { label: string; variant: BadgeVariant }
> = {
  expense: { label: "Expense", variant: "negative" },
  transfer: { label: "Transfer", variant: "accent" },
  income: { label: "Income", variant: "positive" },
  bill_paid: { label: "Bill Paid", variant: "warning" },
};

export function LedgerView({ onOpenQuickLog }: LedgerViewProps) {
  const { state, addTransaction, updateTransaction, deleteTransaction } =
    useFinance();
  const { showToast } = useUndoToast();
  const { currencySymbol } = state.settings;

  const [accountFilter, setAccountFilter] = useState("all");
  const [cutoffFilter, setCutoffFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [query, setQuery] = useState("");

  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editAccountId, setEditAccountId] = useState("");
  const [editToAccountId, setEditToAccountId] = useState("");

  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of state.accounts) map.set(a.id, a.name);
    return map;
  }, [state.accounts]);

  const cutoffLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of state.paySchedule.cutoffs) map.set(c.id, c.label);
    return map;
  }, [state.paySchedule.cutoffs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (
        accountFilter !== "all" &&
        tx.accountId !== accountFilter &&
        tx.toAccountId !== accountFilter
      ) {
        return false;
      }
      if (cutoffFilter !== "all" && tx.cutoffId !== cutoffFilter) return false;
      if (q) {
        const hay =
          `${tx.category} ${tx.note} ${tx.externalSourceLabel ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.transactions, typeFilter, accountFilter, cutoffFilter, query]);

  const openEdit = (tx: Transaction) => {
    setEditingTx(tx);
    setEditAmount(centsToInputValue(tx.amountCents));
    setEditDate(tx.date);
    setEditCategory(tx.category);
    setEditNote(tx.note);
    setEditAccountId(tx.accountId);
    setEditToAccountId(tx.toAccountId ?? "");
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    const cents = parseAmountToCents(editAmount);
    if (!cents || cents <= 0) return;

    updateTransaction(editingTx.id, {
      amountCents: cents,
      date: editDate,
      category: editCategory.trim() || editingTx.category,
      note: editNote.trim(),
      accountId: editAccountId,
      toAccountId:
        editingTx.type === "transfer" ? editToAccountId || null : undefined,
    });
    setEditingTx(null);
  };

  const handleDeleteWithUndo = (tx: Transaction) => {
    deleteTransaction(tx.id);
    showToast({
      message: `Deleted ${tx.category}`,
      onUndo: () => {
        const { id: _id, createdAt: _createdAt, ...rest } = tx;
        void _id;
        void _createdAt;
        addTransaction(rest);
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Segmented Type Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="overflow-x-auto">
          <SegmentedControl
            layoutId="ledger-type-filter"
            size="sm"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: "all", label: "All" },
              { value: "expense", label: "Expense" },
              { value: "transfer", label: "Transfer" },
              { value: "income", label: "Income" },
              { value: "bill_paid", label: "Bills" },
            ]}
          />
        </div>

        <button
          onClick={() => onOpenQuickLog("transfer")}
          disabled={state.accounts.length === 0}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--apple-fill-subtle)] px-3.5 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-95 disabled:opacity-40"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          Transfer
        </button>
      </div>

      {/* Search & Secondary Filters */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--apple-text-secondary)]"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search category or note"
            className="min-h-[38px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] pl-9 pr-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
          />
        </div>

        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
        >
          <option value="all">All Accounts</option>
          {state.accounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.name}
            </option>
          ))}
        </select>

        <select
          value={cutoffFilter}
          onChange={(e) => setCutoffFilter(e.target.value)}
          className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
        >
          <option value="all">All Cutoffs</option>
          {state.paySchedule.cutoffs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {/* Inset Grouped Transaction List */}
      <GroupedList title={`Transactions (${filtered.length})`}>
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[var(--apple-text-secondary)]">
            {state.transactions.length === 0
              ? "No transactions logged yet. Press N or click Log to record an expense or transfer."
              : "No transactions match the selected filters."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--apple-divider)] text-[11px] font-medium text-[var(--apple-text-secondary)]">
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Account</th>
                  <th className="px-4 py-2.5 font-medium">Description</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="w-20 px-4 py-2.5 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--apple-divider)]">
                {filtered.map((tx) => {
                  const meta = TYPE_META[tx.type];
                  const fromName =
                    tx.accountId === "external"
                      ? tx.externalSourceLabel || "External / Credit"
                      : accountNameById.get(tx.accountId) ?? "Deleted Account";
                  const toName = tx.toAccountId
                    ? accountNameById.get(tx.toAccountId) ?? "Deleted Account"
                    : null;

                  const moneySign =
                    tx.type === "income"
                      ? "plus"
                      : tx.type === "expense" || tx.type === "bill_paid"
                      ? "minus"
                      : "none";
                  const moneyTone =
                    tx.type === "income"
                      ? "positive"
                      : tx.type === "expense" || tx.type === "bill_paid"
                      ? "negative"
                      : "default";

                  return (
                    <tr
                      key={tx.id}
                      className="transition hover:bg-[var(--apple-hover)]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-[11px] text-[var(--apple-text-secondary)] tabular-nums">
                        {tx.date}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusBadge variant={meta.variant} dot>
                          {meta.label}
                        </StatusBadge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--apple-text)]">
                        {tx.type === "transfer" && toName
                          ? `${fromName} → ${toName}`
                          : fromName}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-medium text-[var(--apple-text)]">
                          {tx.category}
                        </span>
                        {tx.note && (
                          <span className="ml-1.5 text-[var(--apple-text-secondary)]">
                            · {tx.note}
                          </span>
                        )}
                        {tx.cutoffId && cutoffLabelById.has(tx.cutoffId) && (
                          <span className="ml-2 text-[10px] text-[var(--apple-text-secondary)]">
                            {cutoffLabelById.get(tx.cutoffId)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Money
                          cents={tx.amountCents}
                          size="sm"
                          sign={moneySign}
                          tone={moneyTone}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openEdit(tx)}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-fill-subtle)] hover:text-[var(--apple-text)] active:scale-95"
                            title="Edit transaction"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            onClick={() => handleDeleteWithUndo(tx)}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-red-subtle)] hover:text-[var(--apple-red)] active:scale-95"
                            title="Delete transaction"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GroupedList>

      {/* Edit Transaction Sheet */}
      <SheetModal
        open={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        title="Edit Transaction"
        maxWidthClass="sm:max-w-md"
      >
        {editingTx && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  Amount ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm font-medium tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  Date
                </label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                {editingTx.type === "transfer" ? "From Account" : "Account"}
              </label>
              <select
                value={editAccountId}
                onChange={(e) => setEditAccountId(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
              >
                {editingTx.type === "transfer" && (
                  <option value="external">External / Credit Source</option>
                )}
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            {editingTx.type === "transfer" && (
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  To Account
                </label>
                <select
                  value={editToAccountId}
                  onChange={(e) => setEditToAccountId(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                >
                  {state.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  Category
                </label>
                <input
                  type="text"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  Note
                </label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="min-h-[40px] rounded-xl px-4 text-sm font-medium text-[var(--apple-text-secondary)] hover:bg-[var(--apple-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-[var(--apple-blue)] px-5 text-sm font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
              >
                Save Changes
              </button>
            </div>
          </form>
        )}
      </SheetModal>
    </div>
  );
}
