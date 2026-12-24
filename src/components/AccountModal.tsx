"use client";

import React, { useEffect, useState } from "react";
import { Archive, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { Account, ACCOUNT_ROLE_META, AccountRole } from "@/types/finance";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { SheetModal } from "@/components/ui/SheetModal";

interface AccountModalProps {
  open: boolean;
  editingAccount: Account | null;
  onClose: () => void;
}

const ROLES: AccountRole[] = [
  "payroll_source",
  "daily_expense",
  "bills",
  "emergency_savings",
  "goal_reserve",
  "discretionary",
];

export function AccountModal({
  open,
  editingAccount,
  onClose,
}: AccountModalProps) {
  const {
    state,
    addAccount,
    updateAccount,
    reconcileAccount,
    setAccountArchived,
    deleteAccount,
  } = useFinance();

  const [name, setName] = useState("");
  const [role, setRole] = useState<AccountRole>("daily_expense");
  const [parentId, setParentId] = useState<string>("");
  const [balanceInput, setBalanceInput] = useState("0.00");
  const [tempHoldNote, setTempHoldNote] = useState("");
  const [tempHoldTargetId, setTempHoldTargetId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingAccount) {
      setName(editingAccount.name);
      setRole(editingAccount.role);
      setParentId(editingAccount.parentId ?? "");
      setBalanceInput(centsToInputValue(editingAccount.balanceCents));
      setTempHoldNote(editingAccount.temporaryHoldNote ?? "");
      setTempHoldTargetId(editingAccount.temporaryHoldTargetAccountId ?? "");
    } else {
      setName("");
      setRole("daily_expense");
      setParentId("");
      setBalanceInput("0.00");
      setTempHoldNote("");
      setTempHoldTargetId("");
    }
    setError(null);
  }, [open, editingAccount]);

  const potentialParents = state.accounts.filter(
    (a) => !a.archived && !a.parentId && a.id !== editingAccount?.id
  );
  const otherAccounts = state.accounts.filter(
    (a) => !a.archived && a.id !== editingAccount?.id
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Account or stash name is required.");
      return;
    }
    const cents = parseAmountToCents(balanceInput);
    if (cents === null) {
      setError("Enter a valid numeric balance.");
      return;
    }

    const payload = {
      name: trimmed,
      role,
      parentId: parentId || null,
      temporaryHoldNote: tempHoldNote.trim() || undefined,
      temporaryHoldTargetAccountId: tempHoldTargetId || null,
    };

    const saved = editingAccount
      ? updateAccount(editingAccount.id, payload)
      : addAccount({ ...payload, balanceCents: cents });
    const result =
      saved.ok && editingAccount && !editingAccount.isGroup
        ? reconcileAccount({
            accountId: editingAccount.id,
            actualBalanceCents: cents,
          })
        : saved;
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
  };

  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={editingAccount ? "Edit Account" : "New Account or Stash"}
    >
      {error && (
        <div className="mb-4 rounded-xl bg-[var(--apple-red-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--apple-red)]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
            Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Main Checking, Bills Pot, Emergency Stash"
            className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
            autoFocus
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
              Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AccountRole)}
              className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ACCOUNT_ROLE_META[r].label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[var(--apple-text-secondary)]">
              {ACCOUNT_ROLE_META[role].description}
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
              Current Balance ({state.settings.currencySymbol})
            </label>
            <input
              type="number"
              step="0.01"
              value={balanceInput}
              onChange={(e) => setBalanceInput(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm font-medium tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
            />
          </div>
        </div>

        {potentialParents.length > 0 && (
          <div>
            <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
              Parent Bank / Account (optional)
            </label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
            >
              <option value="">None (top-level account)</option>
              {potentialParents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="border-t border-[var(--apple-divider)] pt-4">
          <label className="mb-1 block text-xs font-medium text-[var(--apple-text)]">
            Temporary Hold Note (optional)
          </label>
          <p className="mb-2 text-[11px] text-[var(--apple-text-secondary)]">
            Flag funds temporarily held here while a bank transfer is
            unavailable.
          </p>
          <input
            type="text"
            value={tempHoldNote}
            onChange={(e) => setTempHoldNote(e.target.value)}
            placeholder="e.g., Holding 2,500 meant for Savings"
            className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
          />
          {otherAccounts.length > 0 && (
            <select
              value={tempHoldTargetId}
              onChange={(e) => setTempHoldTargetId(e.target.value)}
              className="mt-2 min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
            >
              <option value="">Intended destination account (optional)</option>
              {otherAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  Meant for: {acc.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--apple-divider)] pt-4">
          {editingAccount ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const result = setAccountArchived(
                    editingAccount.id,
                    !editingAccount.archived
                  );
                  if (result.ok) onClose();
                  else setError(result.error);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--apple-fill-subtle)] px-3 text-xs font-medium text-[var(--apple-text)] transition active:scale-95"
              >
                <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                {editingAccount.archived ? "Unarchive" : "Archive"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const result = deleteAccount(editingAccount.id);
                  if (result.ok) onClose();
                  else setError(result.error);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--apple-red-subtle)] px-3 text-xs font-medium text-[var(--apple-red)] transition active:scale-95"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Delete
              </button>
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl px-4 text-sm font-medium text-[var(--apple-text-secondary)] hover:bg-[var(--apple-hover)] active:scale-95"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-[var(--apple-blue)] px-5 text-sm font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
            >
              {editingAccount ? "Save" : "Create"}
            </button>
          </div>
        </div>
      </form>
    </SheetModal>
  );
}
