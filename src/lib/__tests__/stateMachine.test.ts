/**
 * Long random sequences of every operation in stateOps. The financial invariants
 * are checked after each step. A failure names its seed and its last steps.
 *
 * More seeds: STATE_MACHINE_SEEDS=2000 STATE_MACHINE_FROM=1 npx vitest run stateMachine
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXTERNAL_ACCOUNT_ID } from "@/lib/accounts";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { getBillStatus } from "@/lib/bills";
import { MAX_AMOUNT_CENTS } from "@/lib/currency";
import { clampDayToMonth, parseISODate, toISODate } from "@/lib/dates";
import { getFlowTotals } from "@/lib/ledger";
import { exportLedgerCsv, planLedgerImport } from "@/lib/ledgerCsv";
import {
  calculateDailyPace,
  getLastPayDate,
  getNearestDate,
  getNextPayDate,
} from "@/lib/paySchedule";
import { evaluatePurchase } from "@/lib/purchaseEvaluator";
import * as ops from "@/lib/stateOps";
import { validateAndMigrateState } from "@/lib/storage";
import {
  ACCOUNT_ROLE_META,
  AccountRole,
  AllocationRuleMode,
  Bill,
  createEmptyState,
  FinanceState,
  Transaction,
  TransactionType,
} from "@/types/finance";
import { getActiveCash, seededRandom, threeBankState, unwrap } from "./helpers";

const SEEDS = Number(process.env.STATE_MACHINE_SEEDS ?? 30);
const FROM = Number(process.env.STATE_MACHINE_FROM ?? 31);
const STEPS = Number(process.env.STATE_MACHINE_STEPS ?? 100);

const ROLES = Object.keys(ACCOUNT_ROLE_META) as AccountRole[];
const MODES: AllocationRuleMode[] = [
  "bills_sum",
  "fixed",
  "percent_of_net",
  "percent_of_remaining",
  "remainder",
];
const TEXTS = ["Food", "", "=SUM(A1)", "'-quoted", 'a "b", c', "two\nlines", " ñ ₱ "];

// ------------------------------------------------------------------- checking

/** Makes any write to the state or to an argument throw. */
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

/** Frozen data cannot change, and most of a state is shared with the one before it. */
const printed = new WeakMap<object, string>();

/** Text that is equal for equal data. A missing field and an empty one are the same. */
function print(value: unknown): string {
  if (!value || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  const known = printed.get(value);
  if (known !== undefined) return known;
  const text = printObject(value);
  if (Object.isFrozen(value)) printed.set(value, text);
  return text;
}

function printObject(value: object): string {
  if (Array.isArray(value)) return `[${value.map(print).join(",")}]`;
  const fields = Object.entries(value)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}:${print(v)}`);
  return `{${fields.join(",")}}`;
}

/** Entries logged in the same instant may come back in another order (accepted). */
function printState(state: FinanceState): string {
  const transactions = [...state.transactions].sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? -1 : 1)
  );
  return print({ ...state, transactions });
}

/** The signed effects of an entry, written again here so ledger.ts is checked too. */
function effectsOf(tx: Transaction): Array<[string, number]> {
  if (tx.type === "transfer") {
    return [
      [tx.accountId, -tx.amountCents],
      [tx.toAccountId!, tx.amountCents],
    ];
  }
  const isOut = tx.type === "expense" || tx.type === "bill_paid";
  return [[tx.accountId, isOut ? -tx.amountCents : tx.amountCents]];
}

function checkBalances(state: FinanceState): string[] {
  const found: string[] = [];
  const sums = new Map<string, number>();
  for (const tx of state.transactions) {
    for (const [id, cents] of effectsOf(tx)) {
      sums.set(id, (sums.get(id) ?? 0) + cents);
    }
  }
  let opening = 0;
  for (const a of state.accounts) {
    opening += a.openingBalanceCents!;
    if (!Number.isSafeInteger(a.balanceCents)) {
      found.push(`${a.name}: ${a.balanceCents} is not a safe integer`);
    }
    if (a.balanceCents !== a.openingBalanceCents! + (sums.get(a.id) ?? 0)) {
      found.push(`${a.name}: balance does not match its entries`);
    }
    if ((a.archived || a.isGroup) && a.balanceCents !== 0) {
      found.push(`${a.name}: archived or group account holds money`);
    }
  }
  const flow = getFlowTotals(state.transactions);
  const explained =
    opening + flow.inCents - flow.outCents + flow.adjustedCents;
  if (getActiveCash(state) !== explained) {
    found.push(`cash ${getActiveCash(state)}, but the ledger explains ${explained}`);
  }
  return found;
}

/**
 * Entries may name a deleted bill or cutoff, and a bought item an expense deleted
 * from the ledger: both are history. Everything else has to exist.
 */
function checkReferences(state: FinanceState): string[] {
  const found: string[] = [];
  const accounts = new Map(state.accounts.map((a) => [a.id, a]));
  const cutoffs = new Set(state.paySchedule.cutoffs.map((c) => c.id));
  const runs = new Set(state.paydayRuns.map((r) => r.id));
  const need = (ok: boolean, what: string) => {
    if (!ok) found.push(what);
  };
  const logged = new Set<string>();
  for (const tx of state.transactions) {
    for (const [id, cents] of effectsOf(tx)) {
      const outside =
        id === EXTERNAL_ACCOUNT_ID && tx.type === "transfer" && cents < 0;
      need(outside || accounts.get(id)?.isGroup !== true, "entry on a group");
      need(outside || accounts.has(id), "entry on a missing account");
    }
    if (tx.paydayRunId) {
      const item = `${tx.paydayRunId} ${tx.paydayItemKey}`;
      need(runs.has(tx.paydayRunId), "entry of a missing payday");
      need(!logged.has(item), "payday item logged twice");
      logged.add(item);
    }
  }
  for (const a of state.accounts) {
    const parent = a.parentId ? accounts.get(a.parentId) : undefined;
    need(!a.parentId || (parent !== undefined && !parent.parentId), "bad parent");
    need(
      !a.temporaryHoldTargetAccountId ||
        accounts.has(a.temporaryHoldTargetAccountId),
      "held for a missing account"
    );
  }
  for (const r of state.allocationRules) {
    need(accounts.has(r.targetAccountId), "rule to a missing account");
    need(r.cutoffId === "all" || cutoffs.has(r.cutoffId), "rule of a missing cutoff");
  }
  for (const b of state.bills) {
    need(!b.cutoffId || cutoffs.has(b.cutoffId), "bill of a missing cutoff");
    const months = b.remainingMonths;
    need(
      b.isInstallment
        ? Number.isInteger(months) && months! >= 0 && months! <= 600
        : months == null,
      `bill with ${months} months left`
    );
  }
  for (const run of state.paydayRuns) {
    const moved = run.items
      .filter((i) => i.kind === "transfer")
      .reduce((sum, i) => sum + i.amountCents, 0);
    need(moved + run.stayingCents === run.payoutCents, "split is not the payout");
  }
  const { payrollAccountId } = state.paySchedule;
  need(!payrollAccountId || accounts.has(payrollAccountId), "missing payroll account");
  const dates = state.transactions.map((t) => t.createdAt);
  need(
    dates.every((d, i) => i === 0 || dates[i - 1] >= d),
    "ledger out of order"
  );
  return found;
}

function checkReload(state: FinanceState): string[] {
  const reload = (s: FinanceState) =>
    validateAndMigrateState(JSON.parse(JSON.stringify(s)));
  try {
    const once = reload(state);
    if (print(once) !== print(state)) {
      const keys = Object.keys(state) as Array<keyof FinanceState>;
      return [`reload changes ${keys.filter((k) => print(once[k]) !== print(state[k]))}`];
    }
    return print(reload(once)) === print(once) ? [] : ["second reload differs"];
  } catch (err) {
    return [`reload fails: ${(err as Error).message}`];
  }
}

function checkCsv(state: FinanceState): string[] {
  if (state.transactions.length === 0) return [];
  const blank: FinanceState = {
    ...state,
    transactions: [],
    // Import refuses archived accounts, and says so.
    accounts: state.accounts.map((a) => ({
      ...a,
      archived: false,
      balanceCents: a.openingBalanceCents!,
    })),
  };
  const plan = planLedgerImport(
    exportLedgerCsv(state.transactions, state.accounts),
    blank
  );
  if (!plan.ok) return [`CSV refused: ${plan.problems[0].message}`];
  const imported = ops.importTransactions(blank, plan.value.toAdd);
  if (!imported.ok) return [`CSV refused: ${imported.error}`];
  const balances = (s: FinanceState) => print(s.accounts.map((a) => a.balanceCents));
  return balances(imported.state) === balances(state)
    ? []
    : ["CSV round trip changes balances"];
}

/** A due date that has a payment must not get a second one from Bills or a payday. */
function checkPaidOnce(before: FinanceState, after: FinanceState): string[] {
  const old = new Set(before.transactions);
  const isPaid = (tx: Transaction) =>
    before.transactions.some(
      (t) =>
        t.type === "bill_paid" &&
        t.billId === tx.billId &&
        (t.billPeriod ?? t.date).slice(0, 7) === tx.billPeriod!.slice(0, 7)
    );
  return after.transactions.some((t) => !old.has(t) && t.billPeriod && isPaid(t))
    ? ["one due date paid twice"]
    : [];
}

const checkAll = (state: FinanceState) => [
  ...checkBalances(state),
  ...checkReferences(state),
  ...checkReload(state),
  ...checkCsv(state),
];

// ------------------------------------------------------------------- one step

type Next = ops.StateResult<unknown>;
interface Step {
  name: string;
  result: Next;
  /** The undo the app offers for it, given the state it produced. */
  undo?: (after: FinanceState) => Next;
}

const patched = (state: FinanceState, patch: Partial<FinanceState>): Next => ({
  ok: true,
  state: { ...state, ...patch },
  value: null,
});

/** How often a step is dealt; 3 when not listed. Removals are rare so that data builds up. */
const WEIGHTS: Record<string, number> = {
  addTransactions: 10,
  payBill: 10,
  addBill: 6,
  startPaydayRun: 5,
  confirmPaydayItems: 10,
  setAccountArchived: 6,
  importTransactions: 6,
  buyPlannedPurchase: 6,
  receivePendingInflow: 6,
  addCutoffs: 5,
  deleteCutoff: 1,
  deleteAccount: 1,
  deleteAllocationRule: 1,
  deletePlannedPurchase: 1,
  deletePendingInflow: 1,
  repairBalanceDrift: 1,
  acceptBalanceDrift: 1,
  undoBalanceDriftFix: 1,
};

/** Things removed earlier, put back at any later point. */
interface Bin {
  transactions: Transaction[][];
  bills: FinanceState["bills"];
  billEdits: Array<[before: Bill, after: Bill]>;
  purchases: FinanceState["plannedPurchases"];
  inflows: FinanceState["pendingInflows"];
}

function createDriver(random: () => number) {
  const int = (max: number) => Math.floor(random() * max);
  const chance = (p: number) => random() < p;
  const pick = <T>(items: readonly T[]): T => items[int(items.length)];
  const bin: Bin = { transactions: [], bills: [], billEdits: [], purchases: [], inflows: [] };

  const idOf = (items: Array<{ id: string }>) =>
    items.length === 0 || chance(0.04) ? "missing" : pick(items).id;
  /** One of the preferred items when there are any, otherwise one of all. */
  const idOfPreferred = <T extends { id: string }>(items: T[], prefer: (item: T) => boolean) => {
    const preferred = items.filter(prefer);
    return idOf(preferred.length > 0 && chance(0.6) ? preferred : items);
  };
  const amount = () =>
    chance(0.06)
      ? pick([0, -500, 1.5, NaN, Infinity, MAX_AMOUNT_CENTS + 1])
      : chance(0.04)
        ? MAX_AMOUNT_CENTS
        : 1 + int(pick([5, 1_000, 5_000_000]));
  const signed = () => (chance(0.5) ? 1 : -1) * amount();
  const date = () =>
    chance(0.04)
      ? pick(["2027-02-29", "soon", ""])
      : toISODate(new Date(2027, 11, 1 + int(180)));
  const accountOf = (state: FinanceState) => idOf(state.accounts);
  /** Splits a total, now and then wrongly. */
  const split = (state: FinanceState, total: number) => {
    const first = chance(0.5) ? total : int(total);
    const parts = first === total ? [total] : [first, total - first];
    if (chance(0.05)) parts[0] += 1;
    return parts.map((amountCents) => ({
      accountId: accountOf(state),
      amountCents,
    }));
  };
  const entry = (state: FinanceState): ops.TransactionInput => {
    const type = pick<TransactionType>([
      "expense",
      "income",
      "transfer",
      "transfer",
      "adjustment",
      "bill_paid",
    ]);
    const outside = type === "transfer" && chance(0.2);
    return {
      type,
      amountCents: type === "adjustment" ? signed() : amount(),
      date: date(),
      accountId: outside ? EXTERNAL_ACCOUNT_ID : accountOf(state),
      ...(type === "transfer" ? { toAccountId: accountOf(state) } : {}),
      ...(outside ? { externalSourceLabel: "Card" } : {}),
      ...(type === "bill_paid" ? { billId: idOf(state.bills) } : {}),
      category: pick(TEXTS),
      note: pick(TEXTS),
      cutoffId: chance(0.3) ? idOf(state.paySchedule.cutoffs) : null,
    };
  };
  const bill = (state: FinanceState): ops.BillInput => {
    const isInstallment = chance(0.5);
    const annual = chance(0.15);
    return {
      name: chance(0.03) ? " " : pick(["Rent", " Laptop ", "Water"]),
      amountCents: amount(),
      cutoffId: idOf(state.paySchedule.cutoffs),
      frequency: annual ? "annual" : "monthly",
      dueDay: chance(0.3) ? null : pick([1, 1, 15, 28, 29, 30, 31, 31, 0]),
      dueMonth: annual ? pick([1, 2, 12]) : null,
      isInstallment,
      remainingMonths: isInstallment ? pick([0, 1, 1, 1, 2, 3, 500, 601, 1.5]) : null,
      active: chance(0.9),
    };
  };
  const rule = (state: FinanceState) => {
    const mode = pick(MODES);
    const { cutoffs } = state.paySchedule;
    return {
      cutoffId: chance(0.6) || cutoffs.length === 0 ? "all" : pick(cutoffs).id,
      targetAccountId: accountOf(state),
      mode,
      amountCents: mode === "fixed" ? (chance(0.1) ? 0 : amount()) : undefined,
      percentage: mode.startsWith("percent")
        ? pick([33.33, 50, 12.5, 100, 0.01, 0, 101])
        : undefined,
      enabled: chance(0.9),
    };
  };
  /** A copy of the state with one account's balance out of line with its ledger. */
  const driftedCopy = (state: FinanceState): FinanceState => {
    const accounts = state.accounts.filter(
      (a) => a.openingBalanceCents !== undefined
    );
    if (accounts.length === 0) return state;
    const target = pick(accounts);
    const delta = (chance(0.5) ? 1 : -1) * (1 + int(1_000_000));
    return {
      ...state,
      accounts: state.accounts.map((a) =>
        a.id !== target.id
          ? a
          : target.archived || target.isGroup
            ? {
                ...a,
                openingBalanceCents: (a.openingBalanceCents ?? 0) + delta,
              }
            : { ...a, balanceCents: a.balanceCents + delta }
      ),
    };
  };
  /** Entries removed earlier that still have a place to go back to. */
  const returnable = (state: FinanceState): Transaction[] => {
    const accounts = new Set([EXTERNAL_ACCOUNT_ID, ...state.accounts.map((a) => a.id)]);
    const present = new Set(state.transactions.map((t) => t.id));
    const fits = (tx: Transaction) => {
      const run = state.paydayRuns.find((r) => r.id === tx.paydayRunId);
      const isLogged =
        run && ops.getConfirmedItems(run, state.transactions).has(tx.paydayItemKey!);
      return (
        effectsOf(tx).every(([id]) => accounts.has(id)) &&
        (!tx.paydayRunId || (run && !isLogged) || present.has(tx.id))
      );
    };
    const batches = bin.transactions.filter((batch) => batch.every(fits));
    return batches.length > 0 ? pick(batches) : [];
  };

  const steps: Record<string, (state: FinanceState) => Omit<Step, "name">> = {
    addTransactions: (state) => {
      const inputs = Array.from({ length: 1 + int(3) }, () => entry(state));
      const result = ops.addTransactions(state, freeze(inputs));
      return {
        result,
        undo: (after) =>
          ops.deleteTransactions(after, result.ok ? result.value.map((t) => t.id) : []),
      };
    },
    updateTransaction: (state) => {
      const id = idOf(state.transactions);
      const old = state.transactions.find((t) => t.id === id);
      const patch: ops.TransactionPatch = {
        ...(chance(0.6)
          ? { amountCents: old?.type === "adjustment" ? signed() : amount() }
          : {}),
        ...(chance(0.4) ? { accountId: accountOf(state) } : {}),
        ...(chance(0.4) && old?.type === "transfer"
          ? { toAccountId: accountOf(state) }
          : {}),
        ...(chance(0.3) ? { date: date() } : {}),
        note: pick(TEXTS),
      };
      return {
        result: ops.updateTransaction(state, id, freeze(patch)),
        undo: (after) =>
          ops.updateTransaction(after, id, {
            amountCents: old!.amountCents,
            accountId: old!.accountId,
            toAccountId: old!.toAccountId,
            date: old!.date,
            note: old!.note,
          }),
      };
    },
    deleteTransactions: (state) => {
      const archived = new Set(state.accounts.flatMap((a) => (a.archived ? [a.id] : [])));
      const held = state.transactions.filter(
        (t) => archived.has(t.accountId) || archived.has(t.toAccountId ?? "")
      );
      const ids =
        held.length > 0 && chance(0.4)
          ? [pick(held).id]
          : Array.from({ length: 1 + int(3) }, () => idOf(state.transactions));
      const result = ops.deleteTransactions(state, freeze(ids));
      if (result.ok) bin.transactions.push(result.value);
      return {
        result,
        undo: (after) => ops.restoreTransactions(after, result.ok ? result.value : []),
      };
    },
    restoreTransactions: (state) => {
      const result = ops.restoreTransactions(state, returnable(state));
      return {
        result,
        undo: (after) =>
          ops.deleteTransactions(after, result.ok ? result.value.map((t) => t.id) : []),
      };
    },
    importTransactions: (state) => {
      const old = returnable(state);
      const extra = Array.from({ length: int(3) }, (_, i) => ({
        ...entry(state),
        id: `import_${int(1e9)}_${i}`,
        createdAt: new Date(2027, 5, 1 + int(150)).toISOString(),
        ...(chance(0.3) && state.bills.length > 0
          ? {
              type: "bill_paid" as const,
              toAccountId: undefined,
              amountCents: 1 + int(1_000),
              billId: idOfPreferred(state.bills, (b) => b.remainingMonths === 0),
              installmentDecremented: true,
            }
          : {}),
      }));
      const result = ops.importTransactions(state, freeze([...old, ...extra]));
      return {
        result,
        undo: (after) =>
          ops.deleteTransactions(
            after,
            result.ok ? result.value.added.map((t) => t.id) : []
          ),
      };
    },

    addAccounts: (state) => {
      const banks = state.accounts.filter((a) => !a.parentId);
      const isGroup = chance(0.2);
      const result = ops.addAccounts(state, [
        {
          name: chance(0.05) ? " " : `Account ${int(1000)}`,
          role: pick(ROLES),
          balanceCents: chance(0.4) ? 0 : signed(),
          ...(isGroup ? { isGroup } : {}),
          ...(!isGroup && chance(0.4) && banks.length ? { parentId: pick(banks).id } : {}),
          ...(chance(0.3) ? { floorCents: 1 + int(100_000) } : {}),
        },
      ]);
      return {
        result,
        undo: (after) => ops.deleteAccount(after, result.ok ? result.value[0].id : ""),
      };
    },
    updateAccount: (state) => {
      const id = accountOf(state);
      const old = state.accounts.find((a) => a.id === id);
      return {
        result: ops.updateAccount(state, id, {
          name: chance(0.05) ? "" : `Renamed ${int(1000)}`,
          role: pick(ROLES),
          floorCents: chance(0.5) ? 1 + int(100_000) : null,
          ...(chance(0.3) && !old?.isGroup
            ? { parentId: chance(0.3) ? null : accountOf(state) }
            : {}),
          ...(chance(0.3) && state.accounts.length
            ? { temporaryHoldTargetAccountId: pick(state.accounts).id }
            : {}),
        }),
        undo: (after) =>
          ops.updateAccount(after, id, {
            name: old!.name,
            role: old!.role,
            floorCents: old!.floorCents ?? null,
            parentId: old!.parentId,
            temporaryHoldTargetAccountId: old!.temporaryHoldTargetAccountId ?? null,
          }),
      };
    },
    reconcileAccount: (state) => {
      const accountId = accountOf(state);
      const result = ops.reconcileAccount(state, {
        accountId,
        actualBalanceCents: chance(0.4) ? 0 : signed(),
        ...(chance(0.3) ? { date: date() } : {}),
      });
      return {
        result,
        undo: (after) =>
          ops.deleteTransactions(
            after,
            result.ok && result.value ? [result.value.id] : []
          ),
      };
    },
    repairBalanceDrift: (state) => {
      const drifted = driftedCopy(state);
      const result = ops.repairBalanceDrift(freeze(drifted));
      if (result.ok) {
        const undone = ops.undoBalanceDriftFix(result.state, result.value.previous);
        if (!undone.ok || printState(undone.state) !== printState(drifted)) {
          throw new Error("undo after repair does not give back the drifted state");
        }
      }
      return { result };
    },
    acceptBalanceDrift: (state) => {
      const drifted = driftedCopy(state);
      const result = ops.acceptBalanceDrift(freeze(drifted));
      if (result.ok) {
        const undone = ops.undoBalanceDriftFix(result.state, result.value.previous);
        if (!undone.ok || printState(undone.state) !== printState(drifted)) {
          throw new Error("undo after accept does not give back the drifted state");
        }
      }
      return { result };
    },
    undoBalanceDriftFix: (state) => {
      const account =
        state.accounts.length > 0 && chance(0.5) ? pick(state.accounts) : null;
      const previous = account
        ? [
            {
              accountId: account.id,
              balanceCents: account.balanceCents,
              openingBalanceCents: account.openingBalanceCents,
            },
          ]
        : [];
      const result = ops.undoBalanceDriftFix(state, freeze(previous));
      if (result.ok && printState(result.state) !== printState(state)) {
        throw new Error("a no-op drift restore changes the state");
      }
      return { result };
    },
    setAccountArchived: (state) => {
      const used = new Set(state.transactions.flatMap((t) => [t.accountId, t.toAccountId]));
      const id = idOfPreferred(
        state.accounts,
        (a) => a.balanceCents === 0 && !a.archived && used.has(a.id)
      );
      const was = state.accounts.find((a) => a.id === id)?.archived ?? false;
      return {
        result: ops.setAccountArchived(state, id, !was),
        // A bank is only archived again once its stashes are.
        undo: state.accounts.some((a) => was && a.parentId === id && !a.archived)
          ? undefined
          : (after) => ops.setAccountArchived(after, id, was),
      };
    },
    deleteAccount: (state) => ({ result: ops.deleteAccount(state, accountOf(state)) }),
    setPayrollAccount: (state) => ({
      result: patched(state, {
        paySchedule: {
          ...state.paySchedule,
          payrollAccountId: state.accounts.length ? pick(state.accounts).id : null,
        },
      }),
    }),

    addCutoffs: (state) => {
      const result = ops.addCutoffs(state, [
        { label: pick(["Mid", "End", ""]), dayOfMonth: pick([1, 15, 28, 29, 30, 31, 0, 32]) },
      ]);
      return {
        result,
        undo: (after) => ops.deleteCutoff(after, result.ok ? result.value[0].id : ""),
      };
    },
    updateCutoff: (state) => {
      const id = idOf(state.paySchedule.cutoffs);
      const old = state.paySchedule.cutoffs.find((c) => c.id === id);
      return {
        result: ops.updateCutoff(state, id, { dayOfMonth: 1 + int(33) }),
        undo: (after) => ops.updateCutoff(after, id, { dayOfMonth: old!.dayOfMonth }),
      };
    },
    deleteCutoff: (state) => ({
      result: ops.deleteCutoff(state, idOf(state.paySchedule.cutoffs)),
    }),

    addAllocationRules: (state) => {
      const result = ops.addAllocationRules(state, freeze([rule(state)]));
      return {
        result,
        undo: (after) =>
          patched(after, {
            allocationRules: after.allocationRules.filter(
              (r) => !result.ok || r.id !== result.value[0].id
            ),
          }),
      };
    },
    updateAllocationRule: (state) => {
      const id = idOf(state.allocationRules);
      const old = state.allocationRules.find((r) => r.id === id);
      return {
        result: ops.updateAllocationRule(
          state,
          id,
          chance(0.3) ? { enabled: !old?.enabled } : rule(state)
        ),
        undo: (after) =>
          patched(after, {
            allocationRules: after.allocationRules.map((r) => (r.id === id ? old! : r)),
          }),
      };
    },
    moveAllocationRule: (state) => ({
      result: ops.moveAllocationRule(
        state,
        idOf(state.allocationRules),
        pick(["up", "down"])
      ),
    }),
    deleteAllocationRule: (state) => {
      const id = idOf(state.allocationRules);
      return {
        result: patched(state, {
          allocationRules: state.allocationRules.filter((r) => r.id !== id),
        }),
      };
    },

    addBill: (state) => {
      const result = ops.addBill(state, freeze(bill(state)));
      return {
        result,
        undo: (after) => ops.deleteBill(after, result.ok ? result.value.id : ""),
      };
    },
    updateBill: (state) => {
      const id = idOf(state.bills);
      const old = state.bills.find((b) => b.id === id);
      const patch = chance(0.3) ? { active: !old?.active } : bill(state);
      const result = ops.updateBill(state, id, freeze(patch));
      if (result.ok) bin.billEdits.push([old!, result.value]);
      return {
        result,
        undo: (after) => ops.undoBillEdit(after, old!, result.ok ? result.value : old!),
      };
    },
    undoBillEdit: (state) => ({
      result: bin.billEdits.length
        ? ops.undoBillEdit(state, ...pick(bin.billEdits))
        : patched(state, {}),
    }),
    deleteBill: (state) => {
      const result = ops.deleteBill(state, idOf(state.bills));
      if (result.ok) bin.bills.push(result.value);
      return {
        result,
        undo: (after) => ops.restoreBill(after, result.ok ? result.value : state.bills[0]),
      };
    },
    restoreBill: (state) => ({
      result: bin.bills.length
        ? ops.restoreBill(state, pick(bin.bills))
        : patched(state, {}),
    }),
    skipBillPeriod: (state) => {
      const id = idOf(state.bills);
      const old = state.bills.find((b) => b.id === id);
      const result = ops.skipBillPeriod(state, id);
      return {
        result,
        undo: (after) =>
          ops.undoBillEdit(after, old!, result.ok ? result.value.bill : old!),
      };
    },
    payBill: (state) => {
      const result = ops.payBill(state, {
        billId: idOfPreferred(state.bills, (b) =>
          state.paydayRuns.some((r) => r.items.some((i) => i.billId === b.id))
        ),
        accountId: accountOf(state),
        ...(chance(0.3) ? { date: date() } : {}),
        ...(chance(0.3) ? { amountCents: amount() } : {}),
      });
      return {
        result,
        undo: (after) => ops.deleteTransactions(after, result.ok ? [result.value.id] : []),
      };
    },

    startPaydayRun: (state) => {
      const result = ops.startPaydayRun(state, {
        cutoffId: idOf(state.paySchedule.cutoffs),
        payoutCents: amount(),
        payoutDate: date(),
        sourceAccountId: accountOf(state),
        billsAccountId: accountOf(state),
      });
      return {
        result,
        undo: (after) => ops.discardPaydayRun(after, result.ok ? result.value.id : ""),
      };
    },
    confirmPaydayItems: (state) => {
      const withBills = state.paydayRuns.filter((r) => r.items.some((i) => i.billId));
      const runs = withBills.length > 0 && chance(0.5) ? withBills : state.paydayRuns;
      const run = runs.length > 0 ? pick(runs) : null;
      const keys = (run?.items ?? []).map((i) => i.key).filter(() => chance(0.6));
      const result = ops.confirmPaydayItems(state, run?.id ?? "missing", freeze(keys));
      return {
        result,
        undo: (after) =>
          ops.unconfirmPaydayItems(
            after,
            run!.id,
            result.ok ? result.value.map((t) => t.paydayItemKey!) : []
          ),
      };
    },
    unconfirmPaydayItems: (state) => {
      const run = state.paydayRuns.length ? pick(state.paydayRuns) : null;
      const keys = (run?.items ?? []).map((i) => i.key).filter(() => chance(0.4));
      const result = ops.unconfirmPaydayItems(state, run?.id ?? "missing", keys);
      return {
        result,
        undo: (after) => ops.restoreTransactions(after, result.ok ? result.value : []),
      };
    },
    closePaydayRun: (state) => {
      const run = state.paydayRuns.find((r) => r.status === "open");
      return {
        result: ops.closePaydayRun(state, run?.id ?? "missing"),
        // The app starts one payday at a time, so there is no other to refuse it.
        undo:
          run && state.paydayRuns.every((r) => r === run || r.status === "closed")
            ? (after) => ops.reopenPaydayRun(after, run.id)
            : undefined,
      };
    },
    reopenPaydayRun: (state) => {
      const id = idOf(state.paydayRuns);
      const was = state.paydayRuns.find((r) => r.id === id)?.status;
      return {
        result: ops.reopenPaydayRun(state, id),
        undo: was === "closed" ? (after) => ops.closePaydayRun(after, id) : undefined,
      };
    },
    discardPaydayRun: (state) => ({
      result: ops.discardPaydayRun(state, idOf(state.paydayRuns)),
    }),

    addPlannedPurchase: (state) => {
      const result = ops.addPlannedPurchase(state, {
        name: chance(0.05) ? "" : " Desk ",
        amountCents: amount(),
        note: pick(TEXTS) || undefined,
        status: pick([undefined, "PLANNED", "WAITING"]),
      });
      return {
        result,
        undo: (after) =>
          patched(after, {
            plannedPurchases: after.plannedPurchases.filter(
              (p) => !result.ok || p.id !== result.value.id
            ),
          }),
      };
    },
    updatePlannedPurchase: (state) => {
      const id = idOf(state.plannedPurchases);
      const old = state.plannedPurchases.find((p) => p.id === id);
      return {
        result: ops.updatePlannedPurchase(state, id, {
          amountCents: amount(),
          status: pick(["PLANNED", "WAITING"]),
        }),
        undo: (after) =>
          ops.updatePlannedPurchase(after, id, {
            amountCents: old!.amountCents,
            status: old!.status as "PLANNED" | "WAITING",
          }),
      };
    },
    deletePlannedPurchase: (state) => {
      const id = idOf(state.plannedPurchases);
      const item = state.plannedPurchases.find((p) => p.id === id);
      if (item) bin.purchases.push(item);
      return {
        result: patched(state, {
          plannedPurchases: state.plannedPurchases.filter((p) => p.id !== id),
        }),
        undo: item && ((after) => ops.restorePlannedPurchase(after, item)),
      };
    },
    restorePlannedPurchase: (state) => ({
      result: bin.purchases.length
        ? ops.restorePlannedPurchase(state, pick(bin.purchases))
        : patched(state, {}),
    }),
    buyPlannedPurchase: (state) => {
      const id = idOf(state.plannedPurchases);
      const price = state.plannedPurchases.find((p) => p.id === id)?.amountCents ?? 1;
      return {
        result: ops.buyPlannedPurchase(state, { id, payments: split(state, price) }),
        undo: (after) => ops.undoPlannedPurchase(after, id),
      };
    },
    undoPlannedPurchase: (state) => ({
      result: ops.undoPlannedPurchase(state, idOf(state.plannedPurchases)),
    }),

    addPendingInflow: (state) => {
      const result = ops.addPendingInflow(state, {
        source: chance(0.05) ? "" : "Client",
        amountCents: amount(),
        note: pick(TEXTS) || undefined,
        status: pick([undefined, "PLANNED"]),
      });
      return {
        result,
        undo: (after) =>
          patched(after, {
            pendingInflows: after.pendingInflows.filter(
              (i) => !result.ok || i.id !== result.value.id
            ),
          }),
      };
    },
    updatePendingInflow: (state) => {
      const id = idOf(state.pendingInflows);
      const old = state.pendingInflows.find((i) => i.id === id);
      return {
        result: ops.updatePendingInflow(state, id, { amountCents: amount() }),
        undo: (after) =>
          ops.updatePendingInflow(after, id, { amountCents: old!.amountCents }),
      };
    },
    deletePendingInflow: (state) => {
      const id = idOf(state.pendingInflows);
      const item = state.pendingInflows.find((i) => i.id === id);
      if (item) bin.inflows.push(item);
      return {
        result: patched(state, {
          pendingInflows: state.pendingInflows.filter((i) => i.id !== id),
        }),
        undo: item && ((after) => ops.restorePendingInflow(after, item)),
      };
    },
    restorePendingInflow: (state) => ({
      result: bin.inflows.length
        ? ops.restorePendingInflow(state, pick(bin.inflows))
        : patched(state, {}),
    }),
    receivePendingInflow: (state) => {
      const id = idOf(state.pendingInflows);
      const receivedCents = amount();
      const wanted = state.plannedPurchases.filter(() => chance(0.15)).map((p) => p.id);
      return {
        result: ops.receivePendingInflow(state, {
          id,
          receivedCents,
          splits: split(state, receivedCents),
          purchases: wanted.map((purchaseId) => ({
            purchaseId,
            accountId: accountOf(state),
          })),
        }),
        // What was bought with it goes back first, as in components/planned/undo.ts.
        undo: (after) => {
          let next = after;
          for (const purchase of wanted) {
            const undone = ops.undoPlannedPurchase(next, purchase);
            if (!undone.ok) return undone;
            next = undone.state;
          }
          return ops.undoReceivedInflow(next, id);
        },
      };
    },
    undoReceivedInflow: (state) => ({
      result: ops.undoReceivedInflow(state, idOf(state.pendingInflows)),
    }),
  };

  const deck = Object.keys(steps).flatMap((name) =>
    Array.from({ length: WEIGHTS[name] ?? 3 }, () => name)
  );
  return (state: FinanceState): Step => {
    const name = pick(deck);
    return { name, ...steps[name](state) };
  };
}

/** Plays one seed. Returns the first problem with the steps before it, or null. */
function play(seed: number, tally: Map<string, number>): string | null {
  const random = seededRandom(seed);
  const deal = createDriver(random);
  vi.setSystemTime(new Date(2027, 11, 28, 9));
  let state = freeze(threeBankState().state);
  const trail: string[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    // Mostly minutes, sometimes weeks: a run crosses month ends and 29 February.
    const pause = random() < 0.1 ? random() * 9 * 86_400_000 : 60_000;
    vi.setSystemTime(Date.now() + pause);
    const stop = (problem: string) =>
      `seed ${seed}, step ${i}: ${problem}\n  ${trail.slice(-12).join(" > ")}`;
    let step: Step;
    try {
      step = deal(state);
    } catch (err) {
      return stop(`threw ${(err as Error).stack}`);
    }
    const { name, result, undo } = step;
    trail.push(result.ok ? name : `(${name})`);
    if (!result.ok) {
      if (!result.error || "state" in result) return stop("refused without a reason");
      continue;
    }
    tally.set(name, (tally.get(name) ?? 0) + 1);
    const problems = checkAll(freeze(result.state));
    if (name === "payBill" || name === "confirmPaydayItems") {
      problems.push(...checkPaidOnce(state, result.state));
    }
    if (problems.length > 0) return stop(problems.join("; "));
    if (undo) {
      const undone = undo(result.state);
      if (!undone.ok) {
        // Ticking a payout whose transfers were already logged: they depend on it.
        if (undone.error.startsWith("Undo the transfers first")) {
          state = result.state;
          continue;
        }
        return stop(`undo refused: ${undone.error}`);
      }
      if (printState(undone.state) !== printState(state)) {
        return stop("undo gives another state");
      }
    }
    state = result.state;
  }
  return null;
}

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

describe("random sequences of every operation", () => {
  it(`keep the financial invariants (${SEEDS} seeds, ${STEPS} steps each)`, async () => {
    const tally = new Map<string, number>();
    const failures: string[] = [];
    for (let seed = FROM; seed < FROM + SEEDS; seed += 1) {
      const failure = play(seed, tally);
      if (failure) failures.push(failure);
      // Lets Vitest hear from this worker during a long exploration.
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(failures).toEqual([]);
    // Every operation has to succeed now and then, or it was not tested.
    const operations = Object.keys(ops).filter(
      (name) => !["getConfirmedItems", "findDuplicateRun"].includes(name)
    );
    expect(operations.filter((name) => !tally.has(name))).toEqual([]);
  }, 1_800_000);
});

// ------------------------------------------------------ checks chosen by hand

const DAY = 86_400_000;
const daysFrom = (first: Date, count: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)
  );
const distance = (a: Date, b: Date) => Math.abs(Math.round((+a - +b) / DAY));

/** An account, two cutoffs, and one bill paid by the first of them. */
function setUp(days: number[], bill: Partial<ops.BillInput> = {}) {
  const accounts = unwrap(
    ops.addAccounts(createEmptyState(), [
      { name: "Pay", role: "payroll_source", balanceCents: 0 },
      { name: "Bills", role: "bills", balanceCents: 0 },
    ])
  );
  const cutoffs = unwrap(
    ops.addCutoffs(
      accounts.state,
      days.map((dayOfMonth) => ({ label: `Day ${dayOfMonth}`, dayOfMonth }))
    )
  );
  const added = unwrap(
    ops.addBill(cutoffs.state, {
      name: "Laptop",
      amountCents: 1_000,
      cutoffId: cutoffs.value[0].id,
      isInstallment: false,
      active: true,
      ...bill,
    })
  );
  const [pay, bills] = accounts.value.map((a) => a.id);
  return { state: added.state, bill: added.value, cutoffId: cutoffs.value[0].id, pay, bills };
}

describe("pay dates", () => {
  it("match a search through the calendar on every day of two years", () => {
    // 2027 is a common year and 2028 a leap year, with room on both sides.
    const calendar = daysFrom(new Date(2026, 10, 1), 860);
    const wrong: string[] = [];
    for (const day of [1, 14, 15, 28, 29, 30, 31]) {
      const schedule = {
        cutoffs: [{ id: "c", label: "", dayOfMonth: day }],
        delayBufferDays: 0,
      };
      const isPayDate = (d: Date) => {
        const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        return d.getDate() === Math.min(day, last);
      };
      const payDates = calendar.filter(isPayDate);
      for (const today of calendar.slice(61, 61 + 731)) {
        const nearest = payDates.reduce((best, d) =>
          distance(d, today) < distance(best, today) ? d : best
        );
        const expected = [
          payDates.find((d) => d > today)!,
          payDates.filter((d) => d <= today).at(-1)!,
          nearest,
        ];
        const actual = [
          getNextPayDate(schedule, today)!.nextDate,
          getLastPayDate(schedule, today)!,
          getNearestDate(day, today),
        ];
        if (actual.some((d, i) => +d !== +expected[i])) {
          wrong.push(`day ${day} on ${toISODate(today)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("a monthly bill", () => {
  it.each([null, 1, 28, 29, 30, 31])(
    "due on day %s is paid once for each month, through both kinds of February",
    (dueDay) => {
      for (const payday of [1, 15, 28, 29, 30, 31]) {
        const payOn = (month: number) => clampDayToMonth(2027, month, payday);
        vi.setSystemTime(+payOn(10) + DAY / 4);
        const setup = setUp([payday, payday === 1 ? 16 : 5], { dueDay });
        const { cutoffId, pay, bills } = setup;
        let { state } = setup;
        for (let month = 10; month < 27; month += 1) {
          vi.setSystemTime(+payOn(month) + DAY / 3);
          const run = unwrap(
            ops.startPaydayRun(state, {
              cutoffId,
              payoutCents: 5_000,
              payoutDate: toISODate(payOn(month)),
              sourceAccountId: pay,
              billsAccountId: bills,
            })
          );
          const keys = run.value.items.map((i) => i.key);
          state = unwrap(ops.confirmPaydayItems(run.state, run.value.id, keys)).state;
          state = unwrap(ops.closePaydayRun(state, run.value.id)).state;
        }
        const periods = state.transactions
          .flatMap((t) => (t.type === "bill_paid" ? [t.billPeriod!] : []))
          .reverse();
        const first = parseISODate(periods[0])!;
        expect(periods.length).toBeGreaterThanOrEqual(16);
        expect(periods, `payday ${payday}`).toEqual(
          periods.map((_, i) =>
            toISODate(
              clampDayToMonth(first.getFullYear(), first.getMonth() + i, dueDay ?? payday)
            )
          )
        );
        // Without a day of its own it is due on payday, and is not paid ahead.
        if (dueDay === null) expect(periods[0]).toBe(toISODate(payOn(10)));
      }
    }
  );

  it.each([
    [30, 28, 2027],
    [30, 29, 2027],
    [30, 29, 2028],
    [31, 30, 2028],
    [15, 14, 2028],
  ])("paid on day %i and due on day %i is never late in %i", (payday, dueDay, year) => {
    const payOn = (month: number) => clampDayToMonth(year, month, payday);
    vi.setSystemTime(+payOn(-1) + DAY / 3);
    const setup = setUp([payday], { dueDay });
    let { state } = setup;
    const late: string[] = [];
    for (let month = -1; month < 12; month += 1) {
      vi.setSystemTime(+payOn(month) + DAY / 3);
      const payoutDate = toISODate(payOn(month));
      const run = unwrap(
        ops.startPaydayRun(state, {
          cutoffId: setup.cutoffId,
          payoutCents: 5_000,
          payoutDate,
          sourceAccountId: setup.pay,
          billsAccountId: setup.bills,
        })
      );
      const billItem = run.value.items.find((i) => i.kind === "bill");
      if (!billItem || billItem.billPeriod! < payoutDate) {
        late.push(`${payoutDate} pays ${billItem?.billPeriod}`);
      }
      const keys = run.value.items.map((i) => i.key);
      state = unwrap(ops.confirmPaydayItems(run.state, run.value.id, keys)).state;
      state = unwrap(ops.closePaydayRun(state, run.value.id)).state;
    }
    expect(late).toEqual([]);
  });

  it("skipped on an installment is one month less, and comes back with Undo", () => {
    vi.setSystemTime(new Date(2027, 11, 31, 9));
    const { state, bill } = setUp([31, 30], { isInstallment: true, remainingMonths: 1 });
    const { state: skipped, value } = unwrap(ops.skipBillPeriod(state, bill.id));
    expect(skipped.bills[0].remainingMonths).toBe(0);
    expect(getBillStatus(value.bill, { transactions: [], cutoffs: [] }).state).toBe("finished");
    expect(printState(unwrap(ops.undoBillEdit(skipped, bill, value.bill)).state)).toBe(
      printState(state)
    );
  });

  it("on an installment ends at 0, and undoing every payment gives each month back", () => {
    vi.setSystemTime(new Date(2027, 11, 31, 9));
    const { state, bill, bills } = setUp([31, 30], {
      isInstallment: true,
      remainingMonths: 4,
    });
    let next = state;
    const paid: Transaction[] = [];
    for (let i = 0; i < 4; i += 1) {
      const result = unwrap(ops.payBill(next, { billId: bill.id, accountId: bills }));
      next = result.state;
      paid.push(result.value);
    }
    expect(paid.map((t) => t.billPeriod)).toEqual([
      "2027-12-31",
      "2028-01-31",
      "2028-02-29",
      "2028-03-31",
    ]);
    expect(next.bills[0].remainingMonths).toBe(0);
    expect(getBillStatus(next.bills[0], { transactions: [], cutoffs: [] }).state).toBe("finished");
    expect(ops.payBill(next, { billId: bill.id, accountId: bills }).ok).toBe(false);
    expect(ops.skipBillPeriod(next, bill.id).ok).toBe(false);
    // Oldest first, so not in the order they were logged.
    for (const tx of paid) next = unwrap(ops.deleteTransactions(next, [tx.id])).state;
    expect(printState(next)).toBe(printState(state));
  });
});

describe("the largest amounts", () => {
  it("stay exact through a payday, a reload, and a CSV file", () => {
    vi.setSystemTime(new Date(2028, 1, 29, 9));
    const setup = setUp([29, 30], { amountCents: MAX_AMOUNT_CENTS });
    const { cutoffId, pay, bills } = setup;
    const withRules = unwrap(
      ops.addAllocationRules(setup.state, [
        { cutoffId, targetAccountId: bills, mode: "percent_of_net", percentage: 99.99, enabled: true },
      ])
    );
    const run = unwrap(
      ops.startPaydayRun(withRules.state, {
        cutoffId,
        payoutCents: MAX_AMOUNT_CENTS,
        payoutDate: "2028-02-29",
        sourceAccountId: pay,
        billsAccountId: bills,
      })
    );
    const keys = run.value.items.map((i) => i.key);
    let { state } = unwrap(ops.confirmPaydayItems(run.state, run.value.id, keys));
    // 99.99% of 999,999,999.99 is 999,899,999.990001.
    expect(state.accounts.map((a) => a.balanceCents)).toEqual([10_000_000, -10_000_000]);
    const income = {
      type: "income" as const,
      amountCents: MAX_AMOUNT_CENTS,
      date: "2028-02-29",
      accountId: pay,
      category: "",
      note: "",
    };
    state = unwrap(ops.addTransactions(state, Array(1_000).fill(income))).state;
    expect(getActiveCash(state)).toBe(1_000 * MAX_AMOUNT_CENTS);
    expect(checkAll(state)).toEqual([]);
    expect(ops.addTransactions(state, [{ ...income, amountCents: MAX_AMOUNT_CENTS + 1 }]).ok).toBe(false);
  });
});

describe("an adjustment too large to store", () => {
  it("is refused, also from a file, so the saved data stays readable", () => {
    const { state, pay } = setUp([15]);
    const entry = { type: "adjustment" as const, date: "2027-12-01", accountId: pay, category: "", note: "" };
    const most = 2 * MAX_AMOUNT_CENTS;
    for (const amountCents of [most, -most]) {
      const added = unwrap(ops.addTransactions(state, [{ ...entry, amountCents }])).state;
      expect(validateAndMigrateState(JSON.parse(JSON.stringify(added)))).toBeTruthy();
    }
    for (const amountCents of [most + 1, -most - 1, Number.MAX_SAFE_INTEGER]) {
      expect(ops.addTransactions(state, [{ ...entry, amountCents }]).ok).toBe(false);
    }
  });
});

describe("percentages that do not divide evenly", () => {
  it("round half up exactly, never create a centavo, and never lose one", () => {
    const { state, pay, bills } = setUp([15, 30]);
    const random = seededRandom(11);
    const int = (max: number) => Math.floor(random() * max);
    for (let i = 0; i < 2_000; i += 1) {
      const payoutCents = random() < 0.5 ? MAX_AMOUNT_CENTS - int(1_000) : 1 + int(1_000);
      const mode = random() < 0.5 ? "percent_of_net" : "percent_of_remaining";
      const basisPoints = Array.from({ length: 1 + int(7) }, () => 1 + int(10_000));
      const plan = calculateCutoffAllocation({
        payoutCents,
        cutoffId: "c",
        bills: [],
        accounts: state.accounts,
        rules: [
          ...basisPoints.map((bp, n) => ({
            id: `r${n}`, cutoffId: "all", targetAccountId: bills, mode, percentage: bp / 100, enabled: true, priority: n,
          } as const)),
          { id: "rest", cutoffId: "all", targetAccountId: pay, mode: "remainder", enabled: true } as const,
        ],
      });
      // Consecutive shares have one base, so each one is worked out from the payout.
      let left = BigInt(payoutCents);
      const expected = basisPoints.map((bp) => {
        const share = (BigInt(payoutCents) * BigInt(2 * bp) + BigInt(10_000)) / BigInt(20_000);
        const taken = share < left ? share : left;
        left -= taken;
        return Number(taken);
      });
      expect(plan.lines.map((l) => l.allocatedCents)).toEqual([...expected, Number(left)]);
      expect(plan.unallocatedCents).toBe(0);
    }
  });
});

describe("a purchase check", () => {
  it("covers the price exactly, and only calls it affordable when the money is there", () => {
    const random = seededRandom(5);
    const int = (max: number) => Math.floor(random() * max);
    for (let i = 0; i < 1_000; i += 1) {
      const { state } = unwrap(
        ops.addAccounts(
          createEmptyState(),
          Array.from({ length: 1 + int(5) }, () => ({
            name: "A",
            role: ROLES[int(ROLES.length)],
            balanceCents: int(100_000) - 20_000,
            floorCents: int(2) * int(50_000),
          }))
        )
      );
      const schedule = {
        cutoffs: [{ id: "c", label: "", dayOfMonth: 1 + int(31) }],
        delayBufferDays: int(3),
      };
      const above = (role: AccountRole) =>
        Math.max(
          0,
          state.accounts
            .filter((a) => a.role === role)
            .reduce((sum, a) => sum + a.balanceCents - (a.floorCents ?? 0), 0)
        );
      const [wants, daily] = [above("discretionary"), above("daily_expense")];
      const itemAmountCents = 1 + int(150_000);
      const result = evaluatePurchase({
        itemAmountCents,
        accounts: state.accounts,
        dailyPace: calculateDailyPace(daily, schedule, new Date(2028, 1, 1 + int(29))),
        minDailyPaceCents: int(2_000),
      });
      const parts = [
        result.coveredByDiscretionaryCents,
        result.shortfallFromDailyCents,
        result.shortfallBeyondSpendableCents,
      ];
      expect(parts.every((p) => Number.isSafeInteger(p) && p >= 0)).toBe(true);
      expect(parts[0] + parts[1] + parts[2]).toBe(itemAmountCents);
      expect(parts[0]).toBeLessThanOrEqual(wants);
      expect(parts[1]).toBeLessThanOrEqual(daily);
      expect(result.verdict === "HOLD_PROTECTED_REQUIRED").toBe(itemAmountCents > wants + daily);
    }
  });
});
