"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { AccountPatch } from "@/lib/stateOps";
import { Account, ACCOUNT_ROLE_META, AccountRole } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import {
  AccountField,
  MoneyField,
  SelectField,
  TextField,
} from "@/components/ui/Field";
import { Money } from "@/components/ui/Money";
import { SheetModal } from "@/components/ui/SheetModal";
import { Switch } from "@/components/ui/Switch";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

interface AccountModalProps {
  open: boolean;
  editingAccount: Account | null;
  onClose: () => void;
}

export function AccountModal({
  open,
  editingAccount,
  onClose,
}: AccountModalProps) {
  const { state } = useFinance();
  // The list hands over a snapshot. Use the current version.
  const account =
    state.accounts.find((a) => a.id === editingAccount?.id) ?? null;

  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={account ? account.name : "Add account"}
    >
      {/* The key gives each account its own form, even while the sheet closes. */}
      <div key={account?.id ?? "new"} className="space-y-6">
        {account && !account.isGroup && !account.archived && (
          <Reconcile account={account} />
        )}
        {account?.archived ? (
          <p className="text-sm text-[var(--apple-text-secondary)]">
            This account is archived. Bring it back to use or edit it.
          </p>
        ) : (
          <Details account={account} onClose={onClose} />
        )}
        {account && <Removal account={account} onClose={onClose} />}
      </div>
    </SheetModal>
  );
}

function Reconcile({ account }: { account: Account }) {
  const { reconcileAccount, deleteTransactions } = useFinance();
  const { showToast } = useUndoToast();
  const { money } = useFormat();
  const [actual, setActual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const actualCents = parseAmountToCents(actual);
  const difference =
    actualCents === null ? null : actualCents - account.balanceCents;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (actualCents === null) {
      setError("Enter the balance your bank shows.");
      return;
    }
    const result = reconcileAccount({
      accountId: account.id,
      actualBalanceCents: actualCents,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setActual("");
    const entry = result.value;
    showToast({
      message: entry
        ? `${account.name} corrected to ${money(actualCents)}`
        : `${account.name} already matches`,
      onUndo: entry ? () => deleteTransactions([entry.id]) : undefined,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-3 rounded-2xl bg-[var(--apple-fill-subtle)] p-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-medium text-[var(--apple-text-secondary)]">
          Balance
        </h3>
        <Money cents={account.balanceCents} size="lg" />
      </div>
      <div className="flex items-start gap-2">
        <MoneyField
          className="min-w-0 flex-1"
          label="What your bank shows"
          value={actual}
          error={error}
          hint={
            difference === null
              ? "A difference is logged as a correction, so your history stays true."
              : difference === 0
                ? "It matches."
                : `Logs a correction of ${difference > 0 ? "+" : "−"}${money(Math.abs(difference))}.`
          }
          onChange={(e) => {
            setActual(e.target.value);
            setError(null);
          }}
        />
        <Button type="submit" variant="secondary" className="mt-5">
          Reconcile
        </Button>
      </div>
    </form>
  );
}

function Details({
  account,
  onClose,
}: {
  account: Account | null;
  onClose: () => void;
}) {
  const { state, addAccount, updateAccount, deleteAccount } = useFinance();
  const { showToast } = useUndoToast();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);

  const [isGroup, setIsGroup] = useState(account?.isGroup ?? false);
  const [name, setName] = useState(account?.name ?? "");
  const [role, setRole] = useState<AccountRole>(
    account?.role ?? "daily_expense"
  );
  const [parentId, setParentId] = useState(account?.parentId ?? "");
  const [opening, setOpening] = useState("");
  const [floor, setFloor] = useState(
    account?.floorCents ? centsToInputValue(account.floorCents) : ""
  );
  const [holdNote, setHoldNote] = useState(account?.temporaryHoldNote ?? "");
  const [holdTarget, setHoldTarget] = useState(
    account?.temporaryHoldTargetAccountId ?? ""
  );

  const hasStashes = state.accounts.some((a) => a.parentId === account?.id);
  const possibleParents = state.accounts.filter(
    (a) => !a.parentId && !a.archived && a.id !== account?.id
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // A bank shows neither field, so what was typed before must not stop it.
    const read = (text: string) =>
      isGroup || !text.trim() ? 0 : parseAmountToCents(text);
    const openingCents = read(opening);
    const floorCents = read(floor);
    const found = {
      name: name.trim() ? undefined : "Enter a name.",
      opening:
        openingCents === null ? "Enter an amount, or leave it blank." : undefined,
      floor:
        floorCents === null || floorCents < 0
          ? "Enter an amount, or leave it blank."
          : undefined,
    };
    setErrors(found);
    if (found.name || found.opening || found.floor) return;

    const patch: AccountPatch = isGroup
      ? { name: name.trim() }
      : {
          name: name.trim(),
          role,
          parentId: parentId || null,
          floorCents: floorCents || null,
          temporaryHoldNote: holdNote.trim() || undefined,
          temporaryHoldTargetAccountId: holdTarget || null,
        };

    if (account) {
      const result = updateAccount(account.id, patch);
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      showToast({
        message: `Saved ${result.value.name}`,
        onUndo: () =>
          updateAccount(account.id, {
            name: account.name,
            role: account.role,
            parentId: account.parentId,
            floorCents: account.floorCents ?? null,
            temporaryHoldNote: account.temporaryHoldNote,
            temporaryHoldTargetAccountId:
              account.temporaryHoldTargetAccountId ?? null,
          }),
      });
    } else {
      const result = addAccount({
        role,
        ...patch,
        name: name.trim(),
        balanceCents: openingCents ?? 0,
        ...(isGroup ? { isGroup: true } : {}),
      });
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      showToast({
        message: `Added ${result.value.name}`,
        onUndo: () => deleteAccount(result.value.id),
      });
    }
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <TextField
        label="Name"
        value={name}
        error={errors.name}
        autoFocus={!account}
        onChange={(e) => {
          setName(e.target.value);
          clearError("name");
        }}
      />

      {!account && (
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm">This is a bank with stashes</div>
            <p className="text-xs text-[var(--apple-text-secondary)]">
              It holds no money itself. Add its stashes as separate accounts.
            </p>
          </div>
          <Switch
            checked={isGroup}
            onChange={setIsGroup}
            label="This is a bank with stashes"
          />
        </div>
      )}

      {!isGroup && (
        <>
          <SelectField
            label="Role"
            hint={ACCOUNT_ROLE_META[role].description}
            value={role}
            onChange={(e) => setRole(e.target.value as AccountRole)}
          >
            {Object.entries(ACCOUNT_ROLE_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </SelectField>

          {!hasStashes && possibleParents.length > 0 && (
            <SelectField
              label="Bank"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
            >
              <option value="">None, it stands alone</option>
              {possibleParents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectField>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!account && (
              <MoneyField
                label="Balance today"
                value={opening}
                error={errors.opening}
                onChange={(e) => {
                  setOpening(e.target.value);
                  clearError("opening");
                }}
              />
            )}
            <MoneyField
              label="Protected floor"
              hint="Optional. Money up to this amount never counts as spendable."
              value={floor}
              error={errors.floor}
              onChange={(e) => {
                setFloor(e.target.value);
                clearError("floor");
              }}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="On hold"
              hint="Optional. A reminder about money parked here."
              value={holdNote}
              onChange={(e) => setHoldNote(e.target.value)}
            />
            <AccountField
              label="Held for"
              placeholder="No account"
              excludeId={account?.id}
              value={holdTarget}
              onChange={(e) => setHoldTarget(e.target.value)}
            />
          </div>
        </>
      )}

      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}

      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">{account ? "Save Changes" : "Add Account"}</Button>
      </div>
    </form>
  );
}

function Removal({
  account,
  onClose,
}: {
  account: Account;
  onClose: () => void;
}) {
  const { setAccountArchived, deleteAccount } = useFinance();
  const { money } = useFormat();
  const { showToast } = useUndoToast();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const setArchived = (archived: boolean) => {
    const result = setAccountArchived(account.id, archived);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    showToast({
      message: archived ? `Archived ${account.name}` : `${account.name} is back`,
      onUndo: () => setAccountArchived(account.id, !archived),
    });
    onClose();
  };

  const handleDelete = () => {
    const result = deleteAccount(account.id);
    if (!result.ok) {
      setError(result.error);
      setConfirming(false);
      return;
    }
    showToast({ message: `Deleted ${account.name}` });
    onClose();
  };

  return (
    <div className="space-y-3 border-t border-[var(--apple-divider)] pt-4">
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <div className="flex flex-wrap items-center gap-2">
        {confirming ? (
          <>
            <p className="mr-auto text-xs text-[var(--apple-text-secondary)]">
              {account.balanceCents !== 0 &&
                `Its balance of ${money(account.balanceCents)} leaves your totals. `}
              Rules that send money here are deleted too. This cannot be undone.
            </p>
            <Button size="sm" variant="plain" onClick={() => setConfirming(false)}>
              Keep It
            </Button>
            <Button size="sm" variant="danger" onClick={handleDelete}>
              Delete Account
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setArchived(!account.archived)}
            >
              {account.archived ? "Bring Back" : "Archive"}
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => setConfirming(true)}
            >
              Delete
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
