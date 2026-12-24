"use client";

import React from "react";
import { Pencil, Plus } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel, getFloorStatus } from "@/lib/accounts";
import { Account, ACCOUNT_ROLE_META } from "@/types/finance";
import { Button, IconButton } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";

const FLOOR_TONE = {
  ok: { text: "text-[var(--apple-text-secondary)]", bar: "bg-[var(--apple-green)]" },
  low: { text: "text-[var(--apple-orange-text)]", bar: "bg-[var(--apple-orange)]" },
  breached: { text: "text-[var(--apple-red-text)]", bar: "bg-[var(--apple-red)]" },
};

function FloorMeter({ account }: { account: Account }) {
  const { money } = useFormat();
  const { state, floorCents, headroomCents } = getFloorStatus(account);
  if (state === "none") return null;
  const share = Math.max(0, Math.min(1, account.balanceCents / floorCents));
  return (
    <span className="mt-1.5 block max-w-60">
      <span
        aria-hidden
        className="block h-1 overflow-hidden rounded-full bg-[var(--apple-fill-subtle)]"
      >
        <span
          className={`block h-full rounded-full ${FLOOR_TONE[state].bar}`}
          style={{ width: `${share * 100}%` }}
        />
      </span>
      <span className={`mt-1 block text-xs ${FLOOR_TONE[state].text}`}>
        {state === "breached"
          ? `${money(-headroomCents)} below the ${money(floorCents)} floor`
          : `${state === "low" ? "Low: " : ""}${money(headroomCents)} above the ${money(floorCents)} floor`}
      </span>
    </span>
  );
}

function AccountRow({
  account,
  name = account.name,
  onEdit,
}: {
  account: Account;
  name?: string;
  onEdit: (account: Account) => void;
}) {
  const { state } = useFinance();
  const holdTarget = state.accounts.find(
    (a) => a.id === account.temporaryHoldTargetAccountId
  );
  const hold = [
    account.temporaryHoldNote,
    holdTarget && `for ${getAccountLabel(holdTarget, state.accounts)}`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <GroupedRow onClick={() => onEdit(account)}>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] font-medium text-[var(--apple-text)]">
          {name}
        </span>
        <span className="mt-0.5 block text-xs text-[var(--apple-text-secondary)]">
          {ACCOUNT_ROLE_META[account.role].label}
        </span>
        {hold && (
          <span className="mt-0.5 block break-words text-xs text-[var(--apple-orange-text)]">
            On hold: {hold}
          </span>
        )}
        <FloorMeter account={account} />
      </span>
      <Money
        cents={account.balanceCents}
        size="md"
        className="shrink-0"
        tone={account.balanceCents < 0 ? "negative" : "default"}
      />
    </GroupedRow>
  );
}

export function AccountGroups({
  onAdd,
  onEdit,
}: {
  onAdd: () => void;
  onEdit: (account: Account) => void;
}) {
  const { accounts } = useFinance().state;
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const activeIds = new Set(active.map((a) => a.id));
  // A stash whose bank is archived still holds money, so it is listed on its own.
  const topLevel = active.filter((a) => !a.parentId || !activeIds.has(a.parentId));
  const stashesOf = (bank: Account) =>
    active.filter((a) => a.parentId === bank.id);
  const banks = topLevel.filter((a) => a.isGroup || stashesOf(a).length > 0);
  const single = topLevel.filter((a) => !banks.includes(a));

  return (
    <div className="space-y-6">
      {banks.map((bank) => {
        const stashes = stashesOf(bank);
        const total = stashes.reduce((sum, s) => sum + s.balanceCents, bank.balanceCents);
        return (
          <GroupedList
            key={bank.id}
            title={bank.name}
            headerRight={
              <span className="flex items-center gap-1">
                <Money cents={total} size="sm" />
                <IconButton
                  label={`Edit ${bank.name}`}
                  onClick={() => onEdit(bank)}
                  className="-mr-2"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                </IconButton>
              </span>
            }
          >
            {!bank.isGroup && (
              <AccountRow account={bank} name="Main balance" onEdit={onEdit} />
            )}
            {stashes.map((stash) => (
              <AccountRow key={stash.id} account={stash} onEdit={onEdit} />
            ))}
            {bank.isGroup && stashes.length === 0 && (
              <GroupedRow>
                <span className="text-xs text-[var(--apple-text-secondary)]">
                  No stashes yet. Add an account and choose {bank.name} as its bank.
                </span>
              </GroupedRow>
            )}
          </GroupedList>
        );
      })}

      {single.length > 0 && (
        <GroupedList title={banks.length > 0 ? "Other accounts" : "Accounts"}>
          {single.map((account) => (
            <AccountRow key={account.id} account={account} onEdit={onEdit} />
          ))}
        </GroupedList>
      )}

      <div className="flex justify-center">
        <Button
          variant="tinted"
          size="sm"
          onClick={onAdd}
          icon={<Plus className="h-4 w-4" strokeWidth={1.75} />}
        >
          Add Account
        </Button>
      </div>

      {archived.length > 0 && (
        <Disclosure title={`Archived (${archived.length})`}>
          <GroupedList>
            {archived.map((account) => (
              <AccountRow
                key={account.id}
                account={account}
                name={getAccountLabel(account, accounts)}
                onEdit={onEdit}
              />
            ))}
          </GroupedList>
        </Disclosure>
      )}
    </div>
  );
}
