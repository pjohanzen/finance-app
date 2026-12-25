/**
 * Every change to the finance state, as pure functions. Each returns either the
 * next state with a value, or an error and no state, so a rejected or partly
 * invalid batch never half-applies.
 */
import {
  Account,
  AllocationRule,
  Bill,
  FinanceState,
  PayCutoff,
  PaydayRun,
  PaydayRunItem,
  PendingInflow,
  PlannedPurchase,
  Transaction,
} from "@/types/finance";
import { EXTERNAL_ACCOUNT_ID } from "@/lib/accounts";
import {
  calculateCutoffAllocation,
  sortRulesByPriority,
} from "@/lib/allocationEngine";
import { getBillStatus, isBillPayable } from "@/lib/bills";
import { generateId, MAX_AMOUNT_CENTS, todayISODate } from "@/lib/currency";
import {
  clampDayToMonth,
  diffDays,
  isValidISODate,
  parseISODate,
  toISODate,
} from "@/lib/dates";
import {
  applyTransactionToAccounts,
  applyTransactionToBills,
  findBalanceDrift,
} from "@/lib/ledger";
import { getNearestDate } from "@/lib/paySchedule";

export type StateResult<T> =
  | { ok: true; state: FinanceState; value: T }
  | { ok: false; error: string };

export type TransactionInput = Omit<
  Transaction,
  "id" | "createdAt" | "installmentDecremented"
>;

const done = <T>(state: FinanceState, value: T): StateResult<T> => ({
  ok: true,
  state,
  value,
});
const refuse = (error: string): { ok: false; error: string } => ({
  ok: false,
  error,
});

function isAmount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_CENTS;
}

/** YYYY-MM, the cycle a monthly due date belongs to. */
const monthOf = (iso: string | null | undefined) => iso?.slice(0, 7) ?? "";

function findUsable(state: FinanceState, id: string | null | undefined) {
  return state.accounts.find((a) => a.id === id && !a.archived && !a.isGroup);
}

function checkTransaction(
  state: FinanceState,
  tx: TransactionInput
): string | null {
  if (tx.type === "adjustment") {
    if (!Number.isSafeInteger(tx.amountCents) || tx.amountCents === 0) {
      return "An adjustment must change the balance.";
    }
    // From the lowest balance allowed to the highest. A larger one could make the
    // balance inexact, and the saved data unreadable.
    if (Math.abs(tx.amountCents) > 2 * MAX_AMOUNT_CENTS) {
      return "That adjustment is too large.";
    }
  } else if (!isAmount(tx.amountCents)) {
    return "Enter an amount greater than 0.";
  }
  if (!isValidISODate(tx.date)) return "Enter a valid date.";

  const fromOutside =
    tx.type === "transfer" && tx.accountId === EXTERNAL_ACCOUNT_ID;
  if (!fromOutside && !findUsable(state, tx.accountId)) {
    return "Choose an active account.";
  }
  if (tx.type === "transfer") {
    if (!findUsable(state, tx.toAccountId)) {
      return "Choose an active destination account.";
    }
    if (tx.accountId === tx.toAccountId) {
      return "Source and destination accounts must differ.";
    }
  }
  return null;
}

/**
 * Totals leave archived accounts out, so money moved into one would vanish. Names
 * the account when a change would do that.
 */
function checkArchivedBalances(
  before: Account[],
  after: Account[]
): string | null {
  const stranded = after.find(
    (a, i) =>
      a.archived && a.balanceCents !== 0 && a.balanceCents !== before[i]?.balanceCents
  );
  return stranded
    ? `${stranded.name} is archived, and this would move money back into it. Bring the account back first.`
    : null;
}

// ---------------------------------------------------------------- transactions

/** Logs transactions together: either all of them or none. */
export function addTransactions(
  state: FinanceState,
  inputs: TransactionInput[]
): StateResult<Transaction[]> {
  let { accounts, bills } = state;
  const created: Transaction[] = [];
  const createdAt = new Date().toISOString();

  for (const input of inputs) {
    const error = checkTransaction(state, input);
    if (error) return refuse(error);

    const bill = input.billId
      ? bills.find((b) => b.id === input.billId)
      : undefined;
    const usesInstallment =
      input.type === "bill_paid" &&
      bill?.isInstallment === true &&
      typeof bill.remainingMonths === "number" &&
      bill.remainingMonths > 0;
    const tx: Transaction = {
      ...input,
      id: generateId("tx"),
      createdAt,
      ...(usesInstallment ? { installmentDecremented: true } : {}),
    };
    accounts = applyTransactionToAccounts(accounts, tx, 1);
    bills = applyTransactionToBills(bills, tx, 1);
    created.push(tx);
  }

  return done(
    {
      ...state,
      accounts,
      bills,
      transactions: [...[...created].reverse(), ...state.transactions],
    },
    created
  );
}

export type TransactionPatch = Partial<
  Pick<
    Transaction,
    | "amountCents"
    | "date"
    | "accountId"
    | "toAccountId"
    | "category"
    | "note"
    | "cutoffId"
    | "externalSourceLabel"
  >
>;

export function updateTransaction(
  state: FinanceState,
  id: string,
  patch: TransactionPatch
): StateResult<Transaction> {
  const existing = state.transactions.find((t) => t.id === id);
  if (!existing) return refuse("That entry no longer exists.");
  const updated: Transaction = { ...existing, ...patch };

  const movesMoney =
    updated.amountCents !== existing.amountCents ||
    updated.accountId !== existing.accountId ||
    (updated.toAccountId ?? null) !== (existing.toAccountId ?? null);
  if (movesMoney) {
    const error = checkTransaction(state, updated);
    if (error) return refuse(error);
  } else if (!isValidISODate(updated.date)) {
    // An old entry on an archived account can still have its text corrected.
    return refuse("Enter a valid date.");
  }

  const reverted = applyTransactionToAccounts(state.accounts, existing, -1);
  const accounts = applyTransactionToAccounts(reverted, updated, 1);
  const stranded = checkArchivedBalances(state.accounts, accounts);
  if (stranded) return refuse(stranded);
  return done(
    {
      ...state,
      accounts,
      transactions: state.transactions.map((t) => (t.id === id ? updated : t)),
    },
    updated
  );
}

/** Removes entries and reverses their effects. Returns them for restoreTransactions. */
export function deleteTransactions(
  state: FinanceState,
  ids: string[]
): StateResult<Transaction[]> {
  const targets = new Set(ids);
  const removed = state.transactions.filter((t) => targets.has(t.id));
  let { accounts, bills } = state;
  for (const tx of removed) {
    accounts = applyTransactionToAccounts(accounts, tx, -1);
    bills = applyTransactionToBills(bills, tx, -1);
  }
  const stranded = checkArchivedBalances(state.accounts, accounts);
  if (stranded) return refuse(stranded);
  return done(
    {
      ...state,
      accounts,
      bills,
      transactions: state.transactions.filter((t) => !targets.has(t.id)),
    },
    removed
  );
}

/** Puts entries back exactly as they were, ids included. Entries already present are skipped. */
export function restoreTransactions(
  state: FinanceState,
  transactions: Transaction[]
): StateResult<Transaction[]> {
  const present = new Set(state.transactions.map((t) => t.id));
  const missing = transactions.filter((t) => !present.has(t.id));
  let { accounts, bills } = state;
  const restored: Transaction[] = [];
  for (const original of missing) {
    // An imported payment can find its installment already used up. It then takes
    // no month, so deleting it later must not give one back.
    const isUsedUp = bills.some(
      (b) => b.id === original.billId && b.remainingMonths === 0
    );
    const tx = { ...original };
    if (isUsedUp) delete tx.installmentDecremented;
    accounts = applyTransactionToAccounts(accounts, tx, 1);
    bills = applyTransactionToBills(bills, tx, 1);
    restored.push(tx);
  }
  const stranded = checkArchivedBalances(state.accounts, accounts);
  if (stranded) return refuse(stranded);
  const merged = [...restored, ...state.transactions]
    .map((tx, index) => ({ tx, index }))
    .sort(
      (a, b) =>
        b.tx.createdAt.localeCompare(a.tx.createdAt) || a.index - b.index
    )
    .map(({ tx }) => tx);
  return done({ ...state, accounts, bills, transactions: merged }, restored);
}

/** Adds rows from a CSV import, keeping their ids so importing twice changes nothing. */
export function importTransactions(
  state: FinanceState,
  transactions: Transaction[]
): StateResult<{ added: Transaction[]; skipped: number }> {
  const seen = new Set<string>();
  for (const [index, tx] of transactions.entries()) {
    const error = checkTransaction(state, tx);
    if (error) return refuse(`Entry ${index + 1}: ${error}`);
    if (seen.has(tx.id)) {
      return refuse(`Entry ${index + 1}: duplicate transaction id.`);
    }
    seen.add(tx.id);
  }
  const result = restoreTransactions(state, transactions);
  if (!result.ok) return result;
  return done(result.state, {
    added: result.value,
    skipped: transactions.length - result.value.length,
  });
}

// -------------------------------------------------------------------- accounts

export type AccountInput = Pick<Account, "name" | "role" | "balanceCents"> &
  Partial<
    Pick<
      Account,
      | "parentId"
      | "isGroup"
      | "floorCents"
      | "temporaryHoldNote"
      | "temporaryHoldTargetAccountId"
    >
  >;

export function addAccounts(
  state: FinanceState,
  inputs: AccountInput[]
): StateResult<Account[]> {
  const created: Account[] = [];
  for (const input of inputs) {
    if (!input.name.trim()) return refuse("Enter a name.");
    const balanceCents = input.isGroup ? 0 : input.balanceCents;
    if (
      !Number.isSafeInteger(balanceCents) ||
      Math.abs(balanceCents) > MAX_AMOUNT_CENTS
    ) {
      return refuse("Enter a valid balance.");
    }
    created.push({
      ...input,
      name: input.name.trim(),
      parentId: input.parentId ?? null,
      balanceCents,
      openingBalanceCents: balanceCents,
      id: generateId("acc"),
      archived: false,
      createdAt: new Date().toISOString(),
    });
  }
  return done({ ...state, accounts: [...state.accounts, ...created] }, created);
}

export type AccountPatch = Partial<
  Pick<
    Account,
    | "name"
    | "role"
    | "parentId"
    | "floorCents"
    | "temporaryHoldNote"
    | "temporaryHoldTargetAccountId"
  >
>;

/** Balances are not editable here. Use reconcileAccount, which leaves a ledger entry. */
export function updateAccount(
  state: FinanceState,
  id: string,
  patch: AccountPatch
): StateResult<Account> {
  const existing = state.accounts.find((a) => a.id === id);
  if (!existing) return refuse("That account no longer exists.");
  if (patch.name !== undefined && !patch.name.trim()) {
    return refuse("Enter a name.");
  }
  if (patch.parentId) {
    const parent = state.accounts.find((a) => a.id === patch.parentId);
    if (!parent || parent.id === id || parent.parentId) {
      return refuse("Choose a top-level bank as the parent.");
    }
    if (state.accounts.some((a) => a.parentId === id)) {
      return refuse("This account has stashes, so it cannot become one.");
    }
  }
  const updated = { ...existing, ...patch };
  return done(
    {
      ...state,
      accounts: state.accounts.map((a) => (a.id === id ? updated : a)),
    },
    updated
  );
}

/** Sets a balance to what the bank shows by logging the difference as an adjustment. */
export function reconcileAccount(
  state: FinanceState,
  params: {
    accountId: string;
    actualBalanceCents: number;
    date?: string;
    note?: string;
  }
): StateResult<Transaction | null> {
  const account = findUsable(state, params.accountId);
  if (!account) return refuse("Choose an active account.");
  if (
    !Number.isSafeInteger(params.actualBalanceCents) ||
    Math.abs(params.actualBalanceCents) > MAX_AMOUNT_CENTS
  ) {
    return refuse("Enter a valid balance.");
  }
  const difference = params.actualBalanceCents - account.balanceCents;
  if (difference === 0) return done(state, null);
  const result = addTransactions(state, [
    {
      type: "adjustment",
      amountCents: difference,
      date: params.date ?? todayISODate(),
      accountId: account.id,
      category: "Reconciliation",
      note: params.note?.trim() || "Matched to actual balance",
    },
  ]);
  return result.ok ? done(result.state, result.value[0]) : result;
}

export interface BalanceDriftFix {
  drift: Array<{ accountId: string; driftCents: number }>;
  previous: Array<{
    accountId: string;
    balanceCents: number;
    openingBalanceCents: number | undefined;
  }>;
}

function driftSnapshot(
  state: FinanceState,
  drift: Array<{ accountId: string; driftCents: number }>
): BalanceDriftFix["previous"] {
  return drift.map(({ accountId }) => {
    const account = state.accounts.find((a) => a.id === accountId)!;
    return {
      accountId,
      balanceCents: account.balanceCents,
      openingBalanceCents: account.openingBalanceCents,
    };
  });
}

/** Makes each drifted balance follow its ledger again. Archived and group accounts stay at zero. */
export function repairBalanceDrift(state: FinanceState): StateResult<BalanceDriftFix> {
  const drift = findBalanceDrift(state.accounts, state.transactions);
  if (drift.length === 0) return done(state, { drift: [], previous: [] });
  const previous = driftSnapshot(state, drift);
  const byAccount = new Map(drift.map((d) => [d.accountId, d.driftCents]));
  const accounts = state.accounts.map((account) => {
    const driftCents = byAccount.get(account.id);
    if (driftCents === undefined) return account;
    return account.archived || account.isGroup
      ? {
          ...account,
          openingBalanceCents: (account.openingBalanceCents ?? 0) + driftCents,
        }
      : { ...account, balanceCents: account.balanceCents - driftCents };
  });
  return done({ ...state, accounts }, { drift, previous });
}

/** Keeps every saved balance and moves each opening balance to match it. */
export function acceptBalanceDrift(
  state: FinanceState
): StateResult<BalanceDriftFix> {
  const drift = findBalanceDrift(state.accounts, state.transactions);
  if (drift.length === 0) return done(state, { drift: [], previous: [] });
  const previous = driftSnapshot(state, drift);
  const byAccount = new Map(drift.map((d) => [d.accountId, d.driftCents]));
  const accounts = state.accounts.map((account) => {
    const driftCents = byAccount.get(account.id);
    return driftCents === undefined
      ? account
      : {
          ...account,
          openingBalanceCents: (account.openingBalanceCents ?? 0) + driftCents,
        };
  });
  return done({ ...state, accounts }, { drift, previous });
}

/** Puts back the balances and opening balances from before a drift fix. */
export function undoBalanceDriftFix(
  state: FinanceState,
  previous: BalanceDriftFix["previous"]
): StateResult<null> {
  if (previous.length === 0) return done(state, null);
  const byAccount = new Map(previous.map((entry) => [entry.accountId, entry]));
  for (const entry of previous) {
    const account = state.accounts.find((a) => a.id === entry.accountId);
    if (!account) {
      return refuse(
        "An account changed since then. Check its balance on the Dashboard."
      );
    }
    if (
      (account.archived || account.isGroup) &&
      entry.balanceCents !== 0
    ) {
      return refuse(
        account.archived
          ? `${account.name} is archived, and this would move money back into it. Bring the account back first.`
          : `${account.name} is a bank group, and this would move money into it. Move it to a stash instead.`
      );
    }
  }
  const accounts = state.accounts.map((account) => {
    const entry = byAccount.get(account.id);
    if (!entry) return account;
    const restored: Account = { ...account, balanceCents: entry.balanceCents };
    if (entry.openingBalanceCents === undefined) {
      delete restored.openingBalanceCents;
    } else {
      restored.openingBalanceCents = entry.openingBalanceCents;
    }
    return restored;
  });
  return done({ ...state, accounts }, null);
}

export function setAccountArchived(
  state: FinanceState,
  id: string,
  archived: boolean
): StateResult<Account> {
  const account = state.accounts.find((a) => a.id === id);
  if (!account) return refuse("That account no longer exists.");
  if (archived && account.balanceCents !== 0) {
    return refuse(
      "Move or reconcile the remaining balance to zero first, so no money disappears from your totals."
    );
  }
  if (
    archived &&
    state.accounts.some((a) => a.parentId === id && !a.archived)
  ) {
    return refuse("Archive this bank's stashes first.");
  }
  const updated = { ...account, archived };
  return done(
    {
      ...state,
      accounts: state.accounts.map((a) => (a.id === id ? updated : a)),
    },
    updated
  );
}

/** Only an account with no history can be deleted. Anything else must be archived. */
export function deleteAccount(
  state: FinanceState,
  id: string
): StateResult<null> {
  if (
    state.transactions.some((t) => t.accountId === id || t.toAccountId === id)
  ) {
    return refuse(
      "This account has ledger entries. Archive it instead to keep your history."
    );
  }
  if (state.accounts.some((a) => a.parentId === id)) {
    return refuse("Move or delete this bank's stashes first.");
  }
  return done(
    {
      ...state,
      accounts: state.accounts
        .filter((a) => a.id !== id)
        .map((a) =>
          a.temporaryHoldTargetAccountId === id
            ? { ...a, temporaryHoldTargetAccountId: null }
            : a
        ),
      allocationRules: state.allocationRules.filter(
        (r) => r.targetAccountId !== id
      ),
      paySchedule:
        state.paySchedule.payrollAccountId === id
          ? { ...state.paySchedule, payrollAccountId: null }
          : state.paySchedule,
    },
    null
  );
}

// ---------------------------------------------------------- schedule and rules

const byDay = (a: PayCutoff, b: PayCutoff) => a.dayOfMonth - b.dayOfMonth;

function checkCutoff(
  state: FinanceState,
  cutoff: Omit<PayCutoff, "id">,
  ignoreId?: string
): string | null {
  if (!cutoff.label.trim()) return "Enter a label.";
  const { dayOfMonth } = cutoff;
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    return "Enter a day from 1 to 31.";
  }
  const clash = state.paySchedule.cutoffs.some(
    (c) => c.id !== ignoreId && c.dayOfMonth === dayOfMonth
  );
  return clash ? "Another cutoff already uses that day." : null;
}

export function addCutoffs(
  state: FinanceState,
  inputs: Array<Omit<PayCutoff, "id">>
): StateResult<PayCutoff[]> {
  let next = state;
  const created: PayCutoff[] = [];
  for (const input of inputs) {
    const error = checkCutoff(next, input);
    if (error) return refuse(error);
    const cutoff = {
      label: input.label.trim(),
      dayOfMonth: input.dayOfMonth,
      id: generateId("cut"),
    };
    created.push(cutoff);
    next = {
      ...next,
      paySchedule: {
        ...next.paySchedule,
        cutoffs: [...next.paySchedule.cutoffs, cutoff].sort(byDay),
      },
    };
  }
  return done(next, created);
}

export function updateCutoff(
  state: FinanceState,
  id: string,
  patch: Partial<Omit<PayCutoff, "id">>
): StateResult<PayCutoff> {
  const existing = state.paySchedule.cutoffs.find((c) => c.id === id);
  if (!existing) return refuse("That cutoff no longer exists.");
  const updated = { ...existing, ...patch };
  const error = checkCutoff(state, updated, id);
  if (error) return refuse(error);
  return done(
    {
      ...state,
      paySchedule: {
        ...state.paySchedule,
        cutoffs: state.paySchedule.cutoffs
          .map((c) => (c.id === id ? updated : c))
          .sort(byDay),
      },
    },
    updated
  );
}

/** Its bills become unassigned rather than vanishing. Rules for this cutoff only are removed. */
export function deleteCutoff(
  state: FinanceState,
  id: string
): StateResult<{ unassignedBills: number; removedRules: number }> {
  const allocationRules = state.allocationRules.filter(
    (r) => r.cutoffId !== id
  );
  return done(
    {
      ...state,
      paySchedule: {
        ...state.paySchedule,
        cutoffs: state.paySchedule.cutoffs.filter((c) => c.id !== id),
      },
      bills: state.bills.map((b) =>
        b.cutoffId === id ? { ...b, cutoffId: "" } : b
      ),
      allocationRules,
    },
    {
      unassignedBills: state.bills.filter((b) => b.cutoffId === id).length,
      removedRules: state.allocationRules.length - allocationRules.length,
    }
  );
}

function checkRule(
  state: FinanceState,
  rule: Omit<AllocationRule, "id">
): string | null {
  if (!findUsable(state, rule.targetAccountId)) {
    return "Choose an active destination account.";
  }
  if (
    rule.cutoffId !== "all" &&
    !state.paySchedule.cutoffs.some((c) => c.id === rule.cutoffId)
  ) {
    return "Choose a cutoff.";
  }
  if (
    rule.mode === "fixed" &&
    !(rule.amountCents === 0 || isAmount(rule.amountCents ?? -1))
  ) {
    return "Enter a valid amount.";
  }
  if (rule.mode === "percent_of_net" || rule.mode === "percent_of_remaining") {
    const pct = rule.percentage ?? 0;
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return "Enter a percentage from 0.01 to 100.";
    }
  }
  return null;
}

/** New rules go to the end of the waterfall unless they carry a priority. */
export function addAllocationRules(
  state: FinanceState,
  inputs: Array<Omit<AllocationRule, "id">>
): StateResult<AllocationRule[]> {
  let last = Math.max(0, ...state.allocationRules.map((r) => r.priority ?? 0));
  const created: AllocationRule[] = [];
  for (const input of inputs) {
    const error = checkRule(state, input);
    if (error) return refuse(error);
    last = Math.max(last + 1, input.priority ?? 0);
    created.push({
      ...input,
      priority: input.priority ?? last,
      id: generateId("rule"),
    });
  }
  return done(
    { ...state, allocationRules: [...state.allocationRules, ...created] },
    created
  );
}

export function updateAllocationRule(
  state: FinanceState,
  id: string,
  patch: Partial<Omit<AllocationRule, "id">>
): StateResult<AllocationRule> {
  const existing = state.allocationRules.find((r) => r.id === id);
  if (!existing) return refuse("That rule no longer exists.");
  const updated = { ...existing, ...patch };
  const onlyToggles = Object.keys(patch).every((k) => k === "enabled");
  const error = onlyToggles ? null : checkRule(state, updated);
  if (error) return refuse(error);
  return done(
    {
      ...state,
      allocationRules: state.allocationRules.map((r) =>
        r.id === id ? updated : r
      ),
    },
    updated
  );
}

/** Moves a rule one step in the waterfall and renumbers every priority 1..n. */
export function moveAllocationRule(
  state: FinanceState,
  id: string,
  direction: "up" | "down"
): StateResult<null> {
  const ordered = sortRulesByPriority(state.allocationRules);
  const from = ordered.findIndex((r) => r.id === id);
  const to = from + (direction === "up" ? -1 : 1);
  if (from < 0 || to < 0 || to >= ordered.length) return done(state, null);
  if (
    (ordered[from].mode === "remainder") !==
    (ordered[to].mode === "remainder")
  ) {
    return refuse("The remaining surplus always runs last.");
  }
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  const position = new Map(ordered.map((r, index) => [r.id, index + 1]));
  return done(
    {
      ...state,
      allocationRules: state.allocationRules.map((r) => ({
        ...r,
        priority: position.get(r.id),
      })),
    },
    null
  );
}

// ----------------------------------------------------------------------- bills

export type BillInput = Omit<Bill, "id" | "createdAt">;

function checkBill(state: FinanceState, bill: BillInput): string | null {
  if (!bill.name.trim()) return "Enter a name.";
  if (!isAmount(bill.amountCents)) return "Enter an amount greater than 0.";
  if (
    bill.dueDay != null &&
    (!Number.isInteger(bill.dueDay) || bill.dueDay < 1 || bill.dueDay > 31)
  ) {
    return "Enter a due day from 1 to 31.";
  }
  if (bill.frequency === "annual") {
    if (!bill.dueMonth || bill.dueMonth < 1 || bill.dueMonth > 12) {
      return "Choose the month this renews.";
    }
    if (!bill.dueDay) return "Enter the day this renews.";
    if (bill.isInstallment) return "An installment must be monthly.";
    return null;
  }
  if (!state.paySchedule.cutoffs.some((c) => c.id === bill.cutoffId)) {
    return "Choose the cutoff that pays this bill.";
  }
  if (
    bill.isInstallment &&
    (!Number.isInteger(bill.remainingMonths) ||
      (bill.remainingMonths ?? -1) < 0 ||
      (bill.remainingMonths ?? 0) > 600)
  ) {
    return "Enter how many months are left.";
  }
  return null;
}

/** Drops fields that do not apply, so an annual bill cannot leak into a cutoff. */
function tidyBill<T extends BillInput>(bill: T): T {
  const annual = bill.frequency === "annual";
  return {
    ...bill,
    name: bill.name.trim(),
    frequency: annual ? "annual" : "monthly",
    cutoffId: annual ? "" : bill.cutoffId,
    dueMonth: annual ? bill.dueMonth : null,
    remainingMonths: bill.isInstallment ? bill.remainingMonths : null,
  };
}

export function addBill(
  state: FinanceState,
  input: BillInput
): StateResult<Bill> {
  const tidy = tidyBill(input);
  const error = checkBill(state, tidy);
  if (error) return refuse(error);
  const bill: Bill = {
    ...tidy,
    id: generateId("bill"),
    createdAt: new Date().toISOString(),
  };
  return done({ ...state, bills: [...state.bills, bill] }, bill);
}

export function updateBill(
  state: FinanceState,
  id: string,
  patch: Partial<BillInput>
): StateResult<Bill> {
  const existing = state.bills.find((b) => b.id === id);
  if (!existing) return refuse("That bill no longer exists.");
  const updated = tidyBill({ ...existing, ...patch });
  const skipsCheck = Object.keys(patch).every((k) => k === "active");
  const error = skipsCheck ? null : checkBill(state, updated);
  if (error) return refuse(error);
  return done(
    { ...state, bills: state.bills.map((b) => (b.id === id ? updated : b)) },
    updated
  );
}

export function deleteBill(state: FinanceState, id: string): StateResult<Bill> {
  const bill = state.bills.find((b) => b.id === id);
  if (!bill) return refuse("That bill no longer exists.");
  return done({ ...state, bills: state.bills.filter((b) => b.id !== id) }, bill);
}

/**
 * Puts an item back as it was: over its current version, or, after a delete, where
 * its creation date places it. Lists are in creation order, some newest first.
 */
function putBack<T extends { id: string; createdAt?: string }>(
  items: T[],
  item: T,
  newestFirst = false
): T[] {
  if (items.some((i) => i.id === item.id)) {
    return items.map((i) => (i.id === item.id ? item : i));
  }
  const made = (i: T) => i.createdAt ?? "";
  const next = items.findIndex((i) =>
    newestFirst ? made(i) < made(item) : made(i) > made(item)
  );
  const at = next === -1 ? items.length : next;
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/** Undoes an edit: puts back the fields it changed and keeps what happened since. */
export function undoBillEdit(
  state: FinanceState,
  before: Bill,
  after: Bill
): StateResult<Bill> {
  const current = state.bills.find((b) => b.id === before.id);
  if (!current) return refuse("That bill no longer exists.");
  const fields = Object.keys({ ...before, ...after }) as Array<keyof Bill>;
  const changed = fields.filter((field) => before[field] !== after[field]);
  return restoreBill(
    state,
    tidyBill({
      ...current,
      ...Object.fromEntries(changed.map((field) => [field, before[field]])),
    })
  );
}

/** Undoes a delete of a bill. */
export function restoreBill(state: FinanceState, bill: Bill): StateResult<Bill> {
  const known = state.paySchedule.cutoffs.some((c) => c.id === bill.cutoffId);
  const restored = known ? bill : { ...bill, cutoffId: "" };
  return done({ ...state, bills: putBack(state.bills, restored) }, restored);
}

/**
 * Moves past the earliest unpaid due date without a payment, for one settled
 * elsewhere. On an installment that is one month less to pay.
 */
export function skipBillPeriod(
  state: FinanceState,
  id: string
): StateResult<{ skipped: string; bill: Bill }> {
  const bill = state.bills.find((b) => b.id === id);
  if (!bill) return refuse("That bill no longer exists.");
  const { nextDueDate } = getBillStatus(bill, {
    transactions: state.transactions,
    cutoffs: state.paySchedule.cutoffs,
  });
  if (!nextDueDate) return refuse("This bill has no due date to skip.");
  const updated: Bill = {
    ...bill,
    settledThrough: nextDueDate,
    ...(bill.isInstallment && bill.remainingMonths
      ? { remainingMonths: bill.remainingMonths - 1 }
      : {}),
  };
  return done(
    { ...state, bills: state.bills.map((b) => (b.id === id ? updated : b)) },
    { skipped: nextDueDate, bill: updated }
  );
}

/**
 * Logs a payment for the bill's earliest unpaid due date. If an open payday
 * checklist is waiting for the same payment, this ticks it, so it is not paid twice.
 */
export function payBill(
  state: FinanceState,
  params: {
    billId: string;
    accountId: string;
    date?: string;
    amountCents?: number;
  }
): StateResult<Transaction> {
  const bill = state.bills.find((b) => b.id === params.billId);
  if (!bill) return refuse("That bill no longer exists.");
  if (!isBillPayable(bill)) return refuse("This bill is paused or finished.");
  const { nextDueDate } = getBillStatus(bill, {
    transactions: state.transactions,
    cutoffs: state.paySchedule.cutoffs,
  });
  const itemKey = `bill:${bill.id}`;
  const waitingRun = state.paydayRuns.find(
    (run) =>
      run.status === "open" &&
      run.items.some(
        // By month: the due day may have changed since the payday started.
        (i) => i.key === itemKey && monthOf(i.billPeriod) === monthOf(nextDueDate)
      ) &&
      !getConfirmedItems(run, state.transactions).has(itemKey)
  );
  const result = addTransactions(state, [
    {
      type: "bill_paid",
      amountCents: params.amountCents ?? bill.amountCents,
      date: params.date ?? todayISODate(),
      accountId: params.accountId,
      category: "Bill Payment",
      note: bill.name,
      cutoffId: bill.cutoffId || null,
      billId: bill.id,
      billPeriod: nextDueDate,
      ...(waitingRun
        ? {
            paydayRunId: waitingRun.id,
            paydayItemKey: itemKey,
            paidSeparately: true,
          }
        : {}),
    },
  ]);
  return result.ok ? done(result.state, result.value[0]) : result;
}

// ---------------------------------------------------------------- payday runs

export interface PaydayRunInput {
  cutoffId: string;
  payoutCents: number;
  payoutDate: string;
  sourceAccountId: string;
  /** Where due bills are paid from. */
  billsAccountId: string;
}

/** Freezes the current plan as a checklist. Nothing moves until items are confirmed. */
export function startPaydayRun(
  state: FinanceState,
  input: PaydayRunInput
): StateResult<PaydayRun> {
  if (!isAmount(input.payoutCents)) {
    return refuse("Enter a payout greater than 0.");
  }
  if (!isValidISODate(input.payoutDate)) return refuse("Enter a valid date.");
  const source = findUsable(state, input.sourceAccountId);
  if (!source) return refuse("Choose the account your pay lands in.");
  const billsAccount = findUsable(state, input.billsAccountId) ?? source;
  const cutoff = state.paySchedule.cutoffs.find((c) => c.id === input.cutoffId);
  if (!cutoff) return refuse("Choose a cutoff.");

  const plan = calculateCutoffAllocation({
    payoutCents: input.payoutCents,
    cutoffId: cutoff.id,
    bills: state.bills,
    rules: state.allocationRules,
    accounts: state.accounts,
  });
  const nameOf = (id: string) =>
    state.accounts.find((a) => a.id === id)?.name ?? "";

  const items: PaydayRunItem[] = [
    {
      key: "income",
      kind: "income",
      label: `Credit ${source.name}`,
      detail: `${cutoff.label} payout`,
      amountCents: input.payoutCents,
      accountId: source.id,
    },
  ];
  let stayingCents = plan.unallocatedCents;
  for (const line of plan.lines) {
    if (line.allocatedCents === 0) continue;
    if (line.targetAccountId === source.id) {
      stayingCents += line.allocatedCents;
      continue;
    }
    items.push({
      key: `transfer:${line.ruleId}`,
      kind: "transfer",
      label: nameOf(line.targetAccountId),
      detail: line.note,
      amountCents: line.allocatedCents,
      accountId: source.id,
      toAccountId: line.targetAccountId,
    });
  }
  // This payout covers bills due before the same cutoff comes around again.
  const cutoffDate = getNearestDate(
    cutoff.dayOfMonth,
    parseISODate(input.payoutDate)!
  );
  const coveredUntil = toISODate(
    clampDayToMonth(
      cutoffDate.getFullYear(),
      cutoffDate.getMonth() + 1,
      cutoff.dayOfMonth
    )
  );
  for (const bill of plan.dueBills) {
    const { nextDueDate, lastPaidPeriod } = getBillStatus(bill, {
      transactions: state.transactions,
      cutoffs: state.paySchedule.cutoffs,
    });
    // Settled early: the split still refills that money, but nothing is left to pay.
    const settled = lastPaidPeriod ?? bill.settledThrough;
    // In a short month both can move to its last day. The bill still comes first.
    const isJustBefore =
      nextDueDate === coveredUntil && (bill.dueDay ?? 31) < cutoff.dayOfMonth;
    if (settled && nextDueDate && nextDueDate >= coveredUntil && !isJustBefore) {
      continue;
    }
    items.push({
      key: `bill:${bill.id}`,
      kind: "bill",
      label: bill.name,
      detail: nextDueDate ? `Due ${nextDueDate}` : "Recurring",
      amountCents: bill.amountCents,
      accountId: billsAccount.id,
      billId: bill.id,
      billPeriod: nextDueDate,
    });
  }

  const run: PaydayRun = {
    id: generateId("run"),
    cutoffId: cutoff.id,
    cutoffLabel: cutoff.label,
    payoutCents: input.payoutCents,
    payoutDate: input.payoutDate,
    sourceAccountId: source.id,
    items,
    stayingCents,
    status: "open",
    createdAt: new Date().toISOString(),
  };
  return done({ ...state, paydayRuns: [run, ...state.paydayRuns] }, run);
}

/** The ledger entry behind each confirmed item, by item key. */
export function getConfirmedItems(
  run: PaydayRun,
  transactions: Transaction[]
): Map<string, Transaction> {
  return new Map(
    transactions
      .filter((t) => t.paydayRunId === run.id && t.paydayItemKey)
      .map((t) => [t.paydayItemKey as string, t])
  );
}

/**
 * Logs the chosen items at once. Items already confirmed are skipped, so a double
 * tap cannot log twice. A transfer also brings in the payout it spends.
 */
export function confirmPaydayItems(
  state: FinanceState,
  runId: string,
  keys: string[]
): StateResult<Transaction[]> {
  const run = state.paydayRuns.find((r) => r.id === runId);
  if (!run) return refuse("That payday run no longer exists.");
  const confirmed = getConfirmedItems(run, state.transactions);
  const wanted = new Set(keys);
  if (run.items.some((i) => wanted.has(i.key) && i.kind === "transfer")) {
    wanted.add("income");
  }
  const items = run.items.filter(
    (item) => wanted.has(item.key) && !confirmed.has(item.key)
  );
  // Possible when a finished payday is reopened after its bill was paid elsewhere.
  const alreadyPaid = items.find(
    (item) =>
      item.billPeriod &&
      state.transactions.some(
        (t) =>
          t.type === "bill_paid" &&
          t.billId === item.billId &&
          monthOf(t.billPeriod ?? t.date) === monthOf(item.billPeriod)
      )
  );
  if (alreadyPaid) {
    return refuse(`${alreadyPaid.label} is already paid for this due date.`);
  }
  const inputs = items.map((item): TransactionInput => {
    const common = {
      amountCents: item.amountCents,
      // A bill is often ticked days after payday, on the day it is really paid.
      date: item.kind === "bill" ? todayISODate() : run.payoutDate,
      accountId: item.accountId,
      cutoffId: run.cutoffId,
      paydayRunId: run.id,
      paydayItemKey: item.key,
    };
    if (item.kind === "income") {
      return {
        ...common,
        type: "income",
        category: "Payroll",
        note: `${run.cutoffLabel} payout`,
      };
    }
    if (item.kind === "transfer") {
      return {
        ...common,
        type: "transfer",
        toAccountId: item.toAccountId,
        category: "Payday Routing",
        note: item.detail,
      };
    }
    return {
      ...common,
      type: "bill_paid",
      category: "Bill Payment",
      note: item.label,
      billId: item.billId,
      billPeriod: item.billPeriod,
    };
  });
  return addTransactions(state, inputs);
}

/** Undoes confirmed items. The payout stays while transfers that spent it remain. */
export function unconfirmPaydayItems(
  state: FinanceState,
  runId: string,
  keys: string[]
): StateResult<Transaction[]> {
  const run = state.paydayRuns.find((r) => r.id === runId);
  if (!run) return refuse("That payday run no longer exists.");
  const confirmed = getConfirmedItems(run, state.transactions);
  const targets = new Set(keys);
  const strandsTransfer = run.items.some(
    (i) =>
      i.kind === "transfer" && confirmed.has(i.key) && !targets.has(i.key)
  );
  if (targets.has("income") && strandsTransfer) {
    return refuse("Undo the transfers first. They moved money from this payout.");
  }
  return deleteTransactions(
    state,
    [...targets].flatMap((key) => confirmed.get(key)?.id ?? [])
  );
}

export function closePaydayRun(
  state: FinanceState,
  runId: string
): StateResult<null> {
  return done(
    {
      ...state,
      paydayRuns: state.paydayRuns.map((r) =>
        r.id === runId ? { ...r, status: "closed" as const } : r
      ),
    },
    null
  );
}

/** Puts a finished payday back on screen, so a missed item can still be ticked. */
export function reopenPaydayRun(
  state: FinanceState,
  runId: string
): StateResult<PaydayRun> {
  const run = state.paydayRuns.find((r) => r.id === runId);
  if (!run) return refuse("That payday run no longer exists.");
  if (state.paydayRuns.some((r) => r.status === "open" && r.id !== runId)) {
    return refuse("Finish the payday in progress first.");
  }
  const reopened: PaydayRun = { ...run, status: "open" };
  return done(
    {
      ...state,
      paydayRuns: state.paydayRuns.map((r) => (r.id === runId ? reopened : r)),
    },
    reopened
  );
}

/** Removes a run and reverses what it logged. Bills paid from the Bills view stay paid. */
export function discardPaydayRun(
  state: FinanceState,
  runId: string
): StateResult<Transaction[]> {
  const result = deleteTransactions(
    state,
    state.transactions
      .filter((t) => t.paydayRunId === runId && !t.paidSeparately)
      .map((t) => t.id)
  );
  if (!result.ok) return result;
  return done(
    {
      ...result.state,
      transactions: result.state.transactions.map((t) => {
        if (t.paydayRunId !== runId) return t;
        const unlinked = { ...t };
        delete unlinked.paydayRunId;
        delete unlinked.paydayItemKey;
        delete unlinked.paidSeparately;
        return unlinked;
      }),
      paydayRuns: result.state.paydayRuns.filter((r) => r.id !== runId),
    },
    result.value
  );
}

/** A run for the same cutoff within 10 days that already logged its payout. */
export function findDuplicateRun(
  state: FinanceState,
  cutoffId: string,
  payoutDate: string
): PaydayRun | null {
  const date = parseISODate(payoutDate);
  if (!date) return null;
  return (
    state.paydayRuns.find((run) => {
      const other = parseISODate(run.payoutDate);
      return (
        run.cutoffId === cutoffId &&
        other !== null &&
        Math.abs(diffDays(date, other)) <= 10 &&
        getConfirmedItems(run, state.transactions).has("income")
      );
    }) ?? null
  );
}

// ------------------------------------------------- planned items and inflows

export function addPlannedPurchase(
  state: FinanceState,
  input: Pick<PlannedPurchase, "name" | "amountCents" | "note"> & {
    status?: "PLANNED" | "WAITING";
  }
): StateResult<PlannedPurchase> {
  if (!input.name.trim()) return refuse("Enter a name.");
  if (!isAmount(input.amountCents)) {
    return refuse("Enter an amount greater than 0.");
  }
  const item: PlannedPurchase = {
    ...input,
    name: input.name.trim(),
    status: input.status ?? "PLANNED",
    id: generateId("plan"),
    createdAt: new Date().toISOString(),
  };
  return done(
    { ...state, plannedPurchases: [item, ...state.plannedPurchases] },
    item
  );
}

export function updatePlannedPurchase(
  state: FinanceState,
  id: string,
  patch: Partial<Pick<PlannedPurchase, "name" | "amountCents" | "note">> & {
    status?: "PLANNED" | "WAITING";
  }
): StateResult<PlannedPurchase> {
  const existing = state.plannedPurchases.find((p) => p.id === id);
  if (!existing) return refuse("That item no longer exists.");
  if (existing.status === "PURCHASED") {
    return refuse("This item is bought. Undo the purchase to edit it.");
  }
  const updated = { ...existing, ...patch };
  if (!updated.name.trim()) return refuse("Enter a name.");
  if (!isAmount(updated.amountCents)) {
    return refuse("Enter an amount greater than 0.");
  }
  return done(
    {
      ...state,
      plannedPurchases: state.plannedPurchases.map((p) =>
        p.id === id ? updated : p
      ),
    },
    updated
  );
}

/** Undoes the delete of an item. */
export function restorePlannedPurchase(
  state: FinanceState,
  item: PlannedPurchase
): StateResult<PlannedPurchase> {
  const plannedPurchases = putBack(state.plannedPurchases, item, true);
  return done({ ...state, plannedPurchases }, item);
}

export interface AccountSplit {
  accountId: string;
  amountCents: number;
}

/** Logs the expense and marks the item bought. The splits must add up to its price. */
export function buyPlannedPurchase(
  state: FinanceState,
  params: { id: string; payments: AccountSplit[]; date?: string }
): StateResult<PlannedPurchase> {
  const item = state.plannedPurchases.find((p) => p.id === params.id);
  if (!item) return refuse("That item no longer exists.");
  if (item.status === "PURCHASED") return refuse("This item is already bought.");
  const total = params.payments.reduce((sum, p) => sum + p.amountCents, 0);
  if (total !== item.amountCents) {
    return refuse("The payments must add up to the price.");
  }
  const result = addTransactions(
    state,
    params.payments.map((p) => ({
      type: "expense" as const,
      amountCents: p.amountCents,
      date: params.date ?? todayISODate(),
      accountId: p.accountId,
      category: "Planned Purchase",
      note: item.name,
    }))
  );
  if (!result.ok) return result;
  const bought: PlannedPurchase = {
    ...item,
    status: "PURCHASED",
    previousStatus: item.status,
    transactionIds: result.value.map((t) => t.id),
  };
  return done(
    {
      ...result.state,
      plannedPurchases: result.state.plannedPurchases.map((p) =>
        p.id === item.id ? bought : p
      ),
    },
    bought
  );
}

/** Reverses a purchase: removes its expenses and returns the item to its old status. */
export function undoPlannedPurchase(
  state: FinanceState,
  id: string
): StateResult<PlannedPurchase> {
  const item = state.plannedPurchases.find((p) => p.id === id);
  if (!item) return refuse("That item no longer exists.");
  if (item.status !== "PURCHASED") return done(state, item);
  const result = deleteTransactions(state, item.transactionIds ?? []);
  if (!result.ok) return result;
  const { transactionIds: _ids, previousStatus = "PLANNED", ...rest } = item;
  void _ids;
  const reopened: PlannedPurchase = { ...rest, status: previousStatus };
  return done(
    {
      ...result.state,
      plannedPurchases: result.state.plannedPurchases.map((p) =>
        p.id === id ? reopened : p
      ),
    },
    reopened
  );
}

export type InflowInput = Pick<
  PendingInflow,
  "source" | "amountCents" | "expectedDate" | "note"
> & { status?: "PLANNED" | "WAITING ON EXTERNAL PARTY" };

export function addPendingInflow(
  state: FinanceState,
  input: InflowInput
): StateResult<PendingInflow> {
  if (!input.source.trim()) return refuse("Enter who this is coming from.");
  if (!isAmount(input.amountCents)) {
    return refuse("Enter an amount greater than 0.");
  }
  const inflow: PendingInflow = {
    ...input,
    source: input.source.trim(),
    status: input.status ?? "WAITING ON EXTERNAL PARTY",
    id: generateId("inf"),
    createdAt: new Date().toISOString(),
  };
  return done(
    { ...state, pendingInflows: [inflow, ...state.pendingInflows] },
    inflow
  );
}

export function updatePendingInflow(
  state: FinanceState,
  id: string,
  patch: Partial<InflowInput>
): StateResult<PendingInflow> {
  const existing = state.pendingInflows.find((i) => i.id === id);
  if (!existing) return refuse("That inflow no longer exists.");
  if (existing.status === "COMPLETED") {
    return refuse("This inflow is completed. Undo it to make changes.");
  }
  const updated = { ...existing, ...patch };
  if (!updated.source.trim()) return refuse("Enter who this is coming from.");
  if (!isAmount(updated.amountCents)) {
    return refuse("Enter an amount greater than 0.");
  }
  return done(
    {
      ...state,
      pendingInflows: state.pendingInflows.map((i) =>
        i.id === id ? updated : i
      ),
    },
    updated
  );
}

/** Undoes the delete of an inflow. */
export function restorePendingInflow(
  state: FinanceState,
  inflow: PendingInflow
): StateResult<PendingInflow> {
  const pendingInflows = putBack(state.pendingInflows, inflow, true);
  return done({ ...state, pendingInflows }, inflow);
}

/**
 * Turns an inflow into cash. The splits must add up to what actually arrived, so
 * no part of it goes unrecorded. Purchases listed are then bought from the given
 * account in the same step.
 */
export function receivePendingInflow(
  state: FinanceState,
  params: {
    id: string;
    receivedCents: number;
    splits: AccountSplit[];
    purchases?: Array<{ purchaseId: string; accountId: string }>;
    date?: string;
  }
): StateResult<PendingInflow> {
  const inflow = state.pendingInflows.find((i) => i.id === params.id);
  if (!inflow) return refuse("That inflow no longer exists.");
  if (inflow.status === "COMPLETED") {
    return refuse("This inflow is already completed.");
  }
  if (!isAmount(params.receivedCents)) {
    return refuse("Enter the amount you received.");
  }
  const total = params.splits.reduce((sum, s) => sum + s.amountCents, 0);
  if (total !== params.receivedCents) {
    return refuse("The splits must add up to the amount received.");
  }
  const date = params.date ?? todayISODate();
  const credited = addTransactions(
    state,
    params.splits.map((s) => ({
      type: "income" as const,
      amountCents: s.amountCents,
      date,
      accountId: s.accountId,
      category: "Inflow Received",
      note: inflow.note ? `${inflow.source}: ${inflow.note}` : inflow.source,
    }))
  );
  if (!credited.ok) return credited;

  let next = credited.state;
  for (const { purchaseId, accountId } of params.purchases ?? []) {
    const item = next.plannedPurchases.find((p) => p.id === purchaseId);
    if (!item) return refuse("A chosen item no longer exists.");
    const bought = buyPlannedPurchase(next, {
      id: purchaseId,
      payments: [{ accountId, amountCents: item.amountCents }],
      date,
    });
    if (!bought.ok) return bought;
    next = bought.state;
  }

  const completed: PendingInflow = {
    ...inflow,
    status: "COMPLETED",
    previousStatus: inflow.status,
    receivedAt: new Date().toISOString(),
    receivedCents: params.receivedCents,
    transactionIds: credited.value.map((t) => t.id),
  };
  return done(
    {
      ...next,
      pendingInflows: next.pendingInflows.map((i) =>
        i.id === inflow.id ? completed : i
      ),
    },
    completed
  );
}

/** Takes the cash back out and returns the inflow to its old status. Purchases stay bought. */
export function undoReceivedInflow(
  state: FinanceState,
  id: string
): StateResult<PendingInflow> {
  const inflow = state.pendingInflows.find((i) => i.id === id);
  if (!inflow) return refuse("That inflow no longer exists.");
  // Reopening it with its income still logged would count the money twice.
  if (!inflow.transactionIds?.length) {
    return refuse(
      "The income logged for this inflow could not be found. Correct it in the Ledger instead."
    );
  }
  const result = deleteTransactions(state, inflow.transactionIds);
  if (!result.ok) return result;
  const reopened: PendingInflow = {
    id: inflow.id,
    source: inflow.source,
    amountCents: inflow.amountCents,
    ...(inflow.expectedDate ? { expectedDate: inflow.expectedDate } : {}),
    ...(inflow.note ? { note: inflow.note } : {}),
    status: inflow.previousStatus ?? "WAITING ON EXTERNAL PARTY",
    createdAt: inflow.createdAt,
  };
  return done(
    {
      ...result.state,
      pendingInflows: result.state.pendingInflows.map((i) =>
        i.id === id ? reopened : i
      ),
    },
    reopened
  );
}
