import {
  Account,
  AccountRole,
  ACCOUNT_ROLE_META,
  AllocationRule,
  AllocationRuleMode,
  AppSettings,
  Bill,
  createEmptyState,
  FinanceState,
  PayCutoff,
  PaydayRun,
  PaydayRunItem,
  PendingInflow,
  PlannedPurchase,
  SCHEMA_VERSION,
  Transaction,
  TransactionType,
} from "@/types/finance";
import { LEGACY_MODE_PRIORITY } from "@/lib/allocationEngine";
import { isValidISODate, toISODate } from "@/lib/dates";
import { getTransactionEffects } from "@/lib/ledger";

export { applyTransactionToAccounts } from "@/lib/ledger";

/** The key predates schema v2. The version lives inside the saved object. */
export const STORAGE_KEY = "payday_finance_router_state_v1";
/** Untouched copy of the data as it was before the last schema upgrade. */
export const PRE_MIGRATION_KEY = "payday_finance_router_pre_migration";
/** Raw text that could not be read, kept so nothing is lost. */
export const UNREADABLE_KEY = "payday_finance_router_unreadable";

export interface LoadResult {
  state: FinanceState;
  /** Set when saved data existed but could not be read. */
  recovery: { rawText: string; reason: string } | null;
}

export function loadStateFromStorage(): LoadResult {
  if (typeof window === "undefined") {
    return { state: createEmptyState(), recovery: null };
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { state: createEmptyState(), recovery: null };
    const parsed: unknown = JSON.parse(raw);
    const state = validateAndMigrateState(parsed);
    if ((parsed as { schemaVersion?: number }).schemaVersion !== SCHEMA_VERSION) {
      window.localStorage.setItem(PRE_MIGRATION_KEY, raw);
    }
    return { state, recovery: null };
  } catch (err) {
    // The next save would overwrite the original, so set it aside first.
    if (raw) {
      try {
        window.localStorage.setItem(UNREADABLE_KEY, raw);
      } catch {
        // Storage is blocked or full. The raw text is still returned below.
      }
    }
    return {
      state: createEmptyState(),
      recovery: raw
        ? {
            rawText: raw,
            reason: err instanceof Error ? err.message : "Unreadable data.",
          }
        : null,
    };
  }
}

/** Returns false when the browser refused the write (quota or blocked storage). */
export function saveStateToStorage(state: FinanceState): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearStateStorage(): void {
  if (typeof window === "undefined") return;
  for (const key of [STORAGE_KEY, PRE_MIGRATION_KEY, UNREADABLE_KEY]) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Storage is blocked, so there is nothing to clear.
    }
  }
}

type Raw = Record<string, unknown>;

class BackupError extends Error {}

function fail(where: string, problem: string): never {
  throw new BackupError(`Invalid backup file: ${where} ${problem}.`);
}

function list(value: unknown, where: string): Raw[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(where, "is not a list");
  return value.map((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      fail(`${where}[${i}]`, "is not an object");
    }
    return item as Raw;
  });
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string" || !value) fail(where, "is missing");
  return value;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function cents(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(Math.round(value))) {
    fail(where, "is not a valid amount");
  }
  return Math.round(value);
}

function positiveCents(value: unknown, where: string): number {
  const amount = cents(value, where);
  if (amount <= 0) fail(where, "must be more than zero");
  return amount;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  where: string
): T {
  if (!allowed.includes(value as T)) fail(where, "has an unknown value");
  return value as T;
}

function intInRange(
  value: unknown,
  min: number,
  max: number
): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((v): v is string => typeof v === "string");
}

function uniqueIds(items: Array<{ id: string }>, where: string): void {
  const seen = new Set<string>();
  for (const { id } of items) {
    if (seen.has(id)) fail(where, `has a duplicate id "${id}"`);
    seen.add(id);
  }
}

const ROLES = Object.keys(ACCOUNT_ROLE_META) as AccountRole[];
const MODES = Object.keys(LEGACY_MODE_PRIORITY) as AllocationRuleMode[];
const TYPES: TransactionType[] = [
  "expense",
  "transfer",
  "income",
  "bill_paid",
  "adjustment",
];

function readTransaction(raw: Raw, where: string, now: string): Transaction {
  const type = oneOf(raw.type, TYPES, `${where}.type`);
  const amountCents =
    type === "adjustment"
      ? cents(raw.amountCents, `${where}.amountCents`)
      : positiveCents(raw.amountCents, `${where}.amountCents`);
  // Schema v1 let an edit blank out the date. The logging time still has it.
  const loggedAt = new Date(optionalText(raw.createdAt) ?? "");
  const date = isValidISODate(raw.date)
    ? raw.date
    : !raw.date && !Number.isNaN(loggedAt.getTime())
      ? toISODate(loggedAt)
      : fail(`${where}.date`, "is not a valid date");
  const toAccountId = optionalText(raw.toAccountId);
  if (type === "transfer" && !toAccountId) {
    fail(`${where}.toAccountId`, "is missing");
  }
  return {
    id: text(raw.id, `${where}.id`),
    type,
    amountCents,
    date,
    accountId: text(raw.accountId, `${where}.accountId`),
    ...(type === "transfer" ? { toAccountId } : {}),
    ...(raw.externalSourceLabel
      ? { externalSourceLabel: String(raw.externalSourceLabel) }
      : {}),
    category: typeof raw.category === "string" ? raw.category : "",
    note: typeof raw.note === "string" ? raw.note : "",
    cutoffId: optionalText(raw.cutoffId) ?? null,
    ...(raw.billId ? { billId: String(raw.billId) } : {}),
    ...(isValidISODate(raw.billPeriod) ? { billPeriod: raw.billPeriod } : {}),
    ...(raw.installmentDecremented === true
      ? { installmentDecremented: true }
      : {}),
    ...(raw.paydayRunId && raw.paydayItemKey
      ? {
          paydayRunId: String(raw.paydayRunId),
          paydayItemKey: String(raw.paydayItemKey),
        }
      : {}),
    createdAt: optionalText(raw.createdAt) ?? now,
  };
}

function readPaydayRun(raw: Raw, where: string, now: string): PaydayRun {
  if (!isValidISODate(raw.payoutDate)) {
    fail(`${where}.payoutDate`, "is not a valid date");
  }
  return {
    id: text(raw.id, `${where}.id`),
    cutoffId: optionalText(raw.cutoffId) ?? "",
    cutoffLabel: optionalText(raw.cutoffLabel) ?? "Payday",
    payoutCents: positiveCents(raw.payoutCents, `${where}.payoutCents`),
    payoutDate: raw.payoutDate,
    sourceAccountId: text(raw.sourceAccountId, `${where}.sourceAccountId`),
    items: list(raw.items, `${where}.items`).map((item, i): PaydayRunItem => {
      const at = `${where}.items[${i}]`;
      return {
        key: text(item.key, `${at}.key`),
        kind: oneOf(item.kind, ["income", "transfer", "bill"], `${at}.kind`),
        label: optionalText(item.label) ?? "",
        detail: optionalText(item.detail) ?? "",
        amountCents: positiveCents(item.amountCents, `${at}.amountCents`),
        accountId: text(item.accountId, `${at}.accountId`),
        toAccountId: optionalText(item.toAccountId) ?? null,
        billId: optionalText(item.billId) ?? null,
        billPeriod: isValidISODate(item.billPeriod) ? item.billPeriod : null,
      };
    }),
    stayingCents: Math.max(0, cents(raw.stayingCents, `${where}.stayingCents`)),
    status: oneOf(raw.status, ["open", "closed"], `${where}.status`),
    createdAt: optionalText(raw.createdAt) ?? now,
  };
}

/**
 * Checks a saved or imported state field by field and upgrades it to the current
 * schema. Throws with the exact location of the first problem instead of dropping
 * records, because a silently missing row would change balances.
 */
export function validateAndMigrateState(raw: unknown): FinanceState {
  const base = createEmptyState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new BackupError("Invalid backup file: expected a JSON object.");
  }
  const obj = raw as Raw;
  if (typeof obj.schemaVersion !== "number") {
    throw new BackupError("Invalid backup file: missing schemaVersion.");
  }
  if (obj.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError(
      `This backup was made by a newer version of the app (schema ${obj.schemaVersion}). Update the app, then import it again.`
    );
  }
  const now = new Date().toISOString();

  const transactions = list(obj.transactions, "transactions").map((t, i) =>
    readTransaction(t, `transactions[${i}]`, now)
  );
  uniqueIds(transactions, "transactions");

  const effects = new Map<string, number>();
  for (const tx of transactions) {
    for (const { accountId, signedCents } of getTransactionEffects(tx)) {
      effects.set(accountId, (effects.get(accountId) ?? 0) + signedCents);
    }
  }

  const accounts = list(obj.accounts, "accounts").map((a, i): Account => {
    const where = `accounts[${i}]`;
    const id = text(a.id, `${where}.id`);
    const balanceCents = cents(a.balanceCents, `${where}.balanceCents`);
    const floor =
      typeof a.floorCents === "number"
        ? Math.max(0, cents(a.floorCents, `${where}.floorCents`))
        : 0;
    return {
      id,
      name: text(a.name, `${where}.name`),
      parentId: optionalText(a.parentId) ?? null,
      role: oneOf(a.role, ROLES, `${where}.role`),
      balanceCents,
      // Always derived, so an imported balance and its ledger agree by construction.
      openingBalanceCents: balanceCents - (effects.get(id) ?? 0),
      ...(a.isGroup === true ? { isGroup: true } : {}),
      ...(floor > 0 ? { floorCents: floor } : {}),
      ...(a.temporaryHoldNote
        ? { temporaryHoldNote: String(a.temporaryHoldNote) }
        : {}),
      ...(a.temporaryHoldTargetAccountId
        ? { temporaryHoldTargetAccountId: String(a.temporaryHoldTargetAccountId) }
        : {}),
      archived: a.archived === true,
      createdAt: optionalText(a.createdAt) ?? now,
    };
  });
  uniqueIds(accounts, "accounts");
  const accountIds = new Set(accounts.map((a) => a.id));
  for (const account of accounts) {
    if (account.parentId && !accountIds.has(account.parentId)) {
      account.parentId = null;
    }
  }

  const rawSchedule = (obj.paySchedule ?? {}) as Raw;
  const cutoffs = list(rawSchedule.cutoffs, "paySchedule.cutoffs").map(
    (c, i): PayCutoff => {
      const where = `paySchedule.cutoffs[${i}]`;
      const day = intInRange(c.dayOfMonth, 1, 31);
      if (day === null) fail(`${where}.dayOfMonth`, "must be 1 to 31");
      return {
        id: text(c.id, `${where}.id`),
        label: text(c.label, `${where}.label`),
        dayOfMonth: day,
      };
    }
  );
  uniqueIds(cutoffs, "paySchedule.cutoffs");
  const cutoffIds = new Set(cutoffs.map((c) => c.id));

  const allocationRules = list(obj.allocationRules, "allocationRules")
    .map((r, i): AllocationRule => {
      const where = `allocationRules[${i}]`;
      const mode = oneOf(r.mode, MODES, `${where}.mode`);
      return {
        id: text(r.id, `${where}.id`),
        cutoffId: text(r.cutoffId, `${where}.cutoffId`),
        targetAccountId: text(r.targetAccountId, `${where}.targetAccountId`),
        mode,
        ...(typeof r.amountCents === "number"
          ? {
              amountCents: Math.max(
                0,
                cents(r.amountCents, `${where}.amountCents`)
              ),
            }
          : {}),
        ...(typeof r.percentage === "number"
          ? { percentage: Math.min(100, Math.max(0, r.percentage)) }
          : {}),
        enabled: r.enabled !== false,
        // Rules saved before priorities existed keep the order they ran in.
        priority:
          typeof r.priority === "number" && Number.isFinite(r.priority)
            ? r.priority
            : LEGACY_MODE_PRIORITY[mode],
      };
    })
    .filter((r) => accountIds.has(r.targetAccountId))
    .filter((r) => r.cutoffId === "all" || cutoffIds.has(r.cutoffId));
  uniqueIds(allocationRules, "allocationRules");

  const bills = list(obj.bills, "bills").map((b, i): Bill => {
    const where = `bills[${i}]`;
    const cutoffId = optionalText(b.cutoffId) ?? "";
    const isInstallment = b.isInstallment === true;
    return {
      id: text(b.id, `${where}.id`),
      name: text(b.name, `${where}.name`),
      amountCents: positiveCents(b.amountCents, `${where}.amountCents`),
      cutoffId: cutoffIds.has(cutoffId) ? cutoffId : "",
      frequency: b.frequency === "annual" ? "annual" : "monthly",
      dueDay: intInRange(b.dueDay, 1, 31),
      dueMonth: intInRange(b.dueMonth, 1, 12),
      ...(b.category ? { category: String(b.category) } : {}),
      isInstallment,
      remainingMonths: isInstallment
        ? intInRange(b.remainingMonths, 0, 600)
        : null,
      active: b.active !== false,
      ...(b.notes ? { notes: String(b.notes) } : {}),
      createdAt: optionalText(b.createdAt) ?? now,
    };
  });
  uniqueIds(bills, "bills");

  const plannedPurchases = list(obj.plannedPurchases, "plannedPurchases").map(
    (p, i): PlannedPurchase => {
      const where = `plannedPurchases[${i}]`;
      const transactionIds = stringList(p.transactionIds);
      return {
        id: text(p.id, `${where}.id`),
        name: text(p.name, `${where}.name`),
        amountCents: positiveCents(p.amountCents, `${where}.amountCents`),
        status: oneOf(
          p.status,
          ["PLANNED", "WAITING", "PURCHASED"],
          `${where}.status`
        ),
        ...(p.note ? { note: String(p.note) } : {}),
        ...(transactionIds ? { transactionIds } : {}),
        createdAt: optionalText(p.createdAt) ?? now,
      };
    }
  );
  uniqueIds(plannedPurchases, "plannedPurchases");

  const pendingInflows = list(obj.pendingInflows, "pendingInflows").map(
    (p, i): PendingInflow => {
      const where = `pendingInflows[${i}]`;
      const transactionIds = stringList(p.transactionIds);
      return {
        id: text(p.id, `${where}.id`),
        source: text(p.source, `${where}.source`),
        amountCents: positiveCents(p.amountCents, `${where}.amountCents`),
        ...(isValidISODate(p.expectedDate)
          ? { expectedDate: p.expectedDate }
          : {}),
        ...(p.note ? { note: String(p.note) } : {}),
        // Schema v1 called a completed inflow RECEIVED.
        status:
          p.status === "RECEIVED"
            ? "COMPLETED"
            : oneOf(
                p.status,
                ["PLANNED", "WAITING ON EXTERNAL PARTY", "COMPLETED"],
                `${where}.status`
              ),
        ...(p.receivedAt ? { receivedAt: String(p.receivedAt) } : {}),
        ...(typeof p.receivedCents === "number"
          ? {
              receivedCents: positiveCents(
                p.receivedCents,
                `${where}.receivedCents`
              ),
            }
          : {}),
        ...(transactionIds ? { transactionIds } : {}),
        createdAt: optionalText(p.createdAt) ?? now,
      };
    }
  );
  uniqueIds(pendingInflows, "pendingInflows");

  const paydayRuns = list(obj.paydayRuns, "paydayRuns").map((r, i) =>
    readPaydayRun(r, `paydayRuns[${i}]`, now)
  );
  uniqueIds(paydayRuns, "paydayRuns");

  const s = (obj.settings ?? {}) as Raw;
  const str = (key: keyof AppSettings, allowEmpty = false): string =>
    typeof s[key] === "string" && (allowEmpty || (s[key] as string).trim())
      ? (s[key] as string)
      : (base.settings[key] as string);
  const payrollAccountId = optionalText(rawSchedule.payrollAccountId) ?? null;

  return {
    schemaVersion: SCHEMA_VERSION,
    accounts,
    paySchedule: {
      cutoffs,
      delayBufferDays:
        intInRange(rawSchedule.delayBufferDays, 0, 7) ??
        base.paySchedule.delayBufferDays,
      payrollAccountId:
        payrollAccountId && accountIds.has(payrollAccountId)
          ? payrollAccountId
          : null,
    },
    allocationRules,
    bills,
    transactions,
    plannedPurchases,
    pendingInflows,
    paydayRuns,
    settings: {
      currencySymbol: str("currencySymbol"),
      locale: str("locale"),
      minDailyPaceCents: Math.max(
        0,
        typeof s.minDailyPaceCents === "number"
          ? cents(s.minDailyPaceCents, "settings.minDailyPaceCents")
          : 0
      ),
      emailRegexPattern: str("emailRegexPattern"),
      theme: s.theme === "light" ? "light" : "dark",
      gasEmailKeywords: str("gasEmailKeywords", true),
      gasRecipientEmail: str("gasRecipientEmail", true),
    },
  };
}
