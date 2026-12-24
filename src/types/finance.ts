export const SCHEMA_VERSION = 2;

export type AccountRole =
  | "payroll_source"
  | "daily_expense"
  | "bills"
  | "emergency_savings"
  | "goal_reserve"
  | "discretionary";

export const ACCOUNT_ROLE_META: Record<
  AccountRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    isProtected: boolean;
    colorClass: string;
    badgeClass: string;
  }
> = {
  payroll_source: {
    label: "Payroll Source",
    shortLabel: "Payroll",
    description: "Where income lands before routing",
    isProtected: false,
    colorClass: "bg-indigo-500",
    badgeClass:
      "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  daily_expense: {
    label: "Daily Expense",
    shortLabel: "Daily",
    description: "Used for daily spending pace calculation",
    isProtected: false,
    colorClass: "bg-sky-500",
    badgeClass:
      "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
  },
  bills: {
    label: "Bills",
    shortLabel: "Bills",
    description: "Reserved for recurring bills & installments",
    isProtected: false,
    colorClass: "bg-amber-500",
    badgeClass:
      "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  },
  emergency_savings: {
    label: "Emergency Fund / Savings",
    shortLabel: "Emergency",
    description: "Protected savings reserve",
    isProtected: true,
    colorClass: "bg-emerald-500",
    badgeClass:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  goal_reserve: {
    label: "Goal / Reserve",
    shortLabel: "Goal",
    description: "Protected sinking fund or goal reserve",
    isProtected: true,
    colorClass: "bg-teal-500",
    badgeClass:
      "bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300",
  },
  discretionary: {
    label: "Discretionary / Wants",
    shortLabel: "Wants",
    description: "Guilt-free spending pool",
    isProtected: false,
    colorClass: "bg-fuchsia-500",
    badgeClass:
      "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950/60 dark:text-fuchsia-300",
  },
};

export interface Account {
  id: string;
  name: string;
  parentId: string | null;
  role: AccountRole;
  balanceCents: number;
  /**
   * Balance before any ledger entry. Invariant:
   * balanceCents === openingBalanceCents + sum of this account's ledger effects.
   */
  openingBalanceCents?: number;
  /** A bank that only groups its stashes. Holds no money and cannot be transacted on. */
  isGroup?: boolean;
  /** Protected floor. Money at or below this line never counts as spendable. */
  floorCents?: number | null;
  temporaryHoldNote?: string;
  temporaryHoldTargetAccountId?: string | null;
  archived: boolean;
  createdAt: string;
}

export interface PayCutoff {
  id: string;
  label: string;
  dayOfMonth: number; // 1-31
}

export interface PaySchedule {
  cutoffs: PayCutoff[];
  delayBufferDays: number; // e.g., 0, 1, 2
  /** Where pay lands. Falls back to the first "payroll_source" account. */
  payrollAccountId?: string | null;
}

export type AllocationRuleMode =
  | "bills_sum"
  | "fixed"
  | "percent_of_net"
  | "percent_of_remaining"
  | "remainder";

export interface AllocationRule {
  id: string;
  cutoffId: string; // specific cutoff id or "all"
  targetAccountId: string;
  mode: AllocationRuleMode;
  amountCents?: number;
  percentage?: number; // up to 2 decimals
  enabled: boolean;
  /** Waterfall position, lowest first. "remainder" rules always run last. */
  priority?: number;
}

export type BillFrequency = "monthly" | "annual";

export interface Bill {
  id: string;
  name: string;
  amountCents: number;
  /** Cutoff wave that funds this bill. "" when unassigned or annual. */
  cutoffId: string;
  /** Missing means "monthly". Annual renewals never count toward a cutoff sum. */
  frequency?: BillFrequency;
  /** Day of month 1-31, clamped to short months. Defaults to the cutoff's day. */
  dueDay?: number | null;
  /** 1-12, annual renewals only. */
  dueMonth?: number | null;
  category?: string;
  isInstallment: boolean;
  remainingMonths?: number | null;
  active: boolean;
  notes?: string;
  /** Due dates up to this one (YYYY-MM-DD) were skipped, not paid. */
  settledThrough?: string;
  createdAt?: string;
}

export type TransactionType =
  | "expense"
  | "transfer"
  | "income"
  | "bill_paid"
  | "adjustment";

export interface Transaction {
  id: string;
  type: TransactionType;
  /**
   * Positive integer centavos, except "adjustment" (balance reconciliation),
   * where it is the signed correction applied to the account.
   */
  amountCents: number;
  date: string; // YYYY-MM-DD
  accountId: string; // Account ID, or "external" for external/credit transfer source
  toAccountId?: string | null;
  externalSourceLabel?: string;
  category: string;
  note: string;
  cutoffId?: string | null;
  billId?: string | null;
  /** Due date (YYYY-MM-DD) of the bill occurrence this payment settles. */
  billPeriod?: string | null;
  /** Set when this payment used up one installment month, so undo can restore it. */
  installmentDecremented?: boolean;
  paydayRunId?: string | null;
  paydayItemKey?: string | null;
  /** Paid from the Bills view while a payday was open. Discarding the payday keeps it. */
  paidSeparately?: boolean;
  createdAt: string;
}

/** One side of a transaction. A transfer yields a debit and a credit that sum to zero. */
export interface LedgerEntry {
  id: string;
  transactionId: string;
  type: TransactionType;
  date: string;
  /** Account id, or "external" for money outside the tracked accounts. */
  accountId: string;
  direction: "debit" | "credit";
  /** Signed effect on the account: debit is negative, credit is positive. */
  signedCents: number;
  counterAccountId: string | null;
  category: string;
  note: string;
}

export type PlannedPurchaseStatus = "PLANNED" | "WAITING" | "PURCHASED";

export interface PlannedPurchase {
  id: string;
  name: string;
  amountCents: number;
  status: PlannedPurchaseStatus;
  note?: string;
  /** Expenses logged when the item was bought. */
  transactionIds?: string[];
  /** What Undo returns a bought item to. */
  previousStatus?: "PLANNED" | "WAITING";
  createdAt: string;
}

/** Nothing except COMPLETED has reached an account, so nothing else counts as cash. */
export type PendingInflowStatus =
  | "PLANNED"
  | "WAITING ON EXTERNAL PARTY"
  | "COMPLETED";

export interface PendingInflow {
  id: string;
  source: string;
  amountCents: number;
  expectedDate?: string;
  note?: string;
  status: PendingInflowStatus;
  receivedAt?: string;
  /** What actually arrived, which can differ from the expected amount. */
  receivedCents?: number;
  transactionIds?: string[];
  /** What Undo returns a received inflow to. */
  previousStatus?: "PLANNED" | "WAITING ON EXTERNAL PARTY";
  createdAt: string;
}

export type PaydayItemKind = "income" | "transfer" | "bill";

/**
 * One line of a payday checklist. It is confirmed when the ledger holds a
 * transaction with the same paydayRunId and paydayItemKey.
 */
export interface PaydayRunItem {
  key: string; // "income" | "transfer:<ruleId>" | "bill:<billId>"
  kind: PaydayItemKind;
  label: string;
  detail: string;
  amountCents: number;
  /** income: credited account. transfer: source. bill: paying account. */
  accountId: string;
  toAccountId?: string | null;
  billId?: string | null;
  billPeriod?: string | null;
}

/** A payout split, frozen when it was started so later edits to rules cannot shift it. */
export interface PaydayRun {
  id: string;
  cutoffId: string;
  cutoffLabel: string;
  payoutCents: number;
  payoutDate: string;
  sourceAccountId: string;
  items: PaydayRunItem[];
  /** Left in the source account: surplus plus any split that targets the source itself. */
  stayingCents: number;
  status: "open" | "closed";
  createdAt: string;
}

/** Names used in the V2 brief, mapped to this codebase's types. */
export type AccountStash = Account;
export type RecurringBill = Bill;
export type PlannedItem = PlannedPurchase;
export type PaydayRule = AllocationRule;

export type OpResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface AppSettings {
  currencySymbol: string;
  locale: string;
  minDailyPaceCents: number;
  emailRegexPattern: string;
  theme: "light" | "dark";
  gasEmailKeywords: string;
  gasRecipientEmail: string;
}

export interface FinanceState {
  schemaVersion: number;
  accounts: Account[];
  paySchedule: PaySchedule;
  allocationRules: AllocationRule[];
  bills: Bill[];
  transactions: Transaction[];
  plannedPurchases: PlannedPurchase[];
  pendingInflows: PendingInflow[];
  paydayRuns: PaydayRun[];
  settings: AppSettings;
}

export const DEFAULT_EMAIL_REGEX =
  "(?:you received|amount received|credited|deposit(?:ed)?|payout(?: of)?|paid(?: you)?)[^0-9]{0,24}([0-9]{1,3}(?:,[0-9]{3})+(?:\\.[0-9]{1,2})?|[0-9]+(?:\\.[0-9]{1,2})?)";

export function createEmptyState(): FinanceState {
  return {
    schemaVersion: SCHEMA_VERSION,
    accounts: [],
    paySchedule: {
      cutoffs: [],
      delayBufferDays: 1,
      payrollAccountId: null,
    },
    allocationRules: [],
    bills: [],
    transactions: [],
    plannedPurchases: [],
    pendingInflows: [],
    paydayRuns: [],
    settings: {
      currencySymbol: "₱",
      locale: "en-PH",
      minDailyPaceCents: 0,
      emailRegexPattern: DEFAULT_EMAIL_REGEX,
      theme: "dark",
      gasEmailKeywords: "",
      gasRecipientEmail: "",
    },
  };
}
