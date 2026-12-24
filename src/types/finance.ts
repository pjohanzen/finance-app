export const SCHEMA_VERSION = 1;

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
  percentage?: number;
  enabled: boolean;
}

export interface Bill {
  id: string;
  name: string;
  amountCents: number;
  cutoffId: string;
  dueDay?: number | null;
  category?: string;
  isInstallment: boolean;
  remainingMonths?: number | null;
  active: boolean;
  notes?: string;
}

export type TransactionType = "expense" | "transfer" | "income" | "bill_paid";

export interface Transaction {
  id: string;
  type: TransactionType;
  amountCents: number;
  date: string; // YYYY-MM-DD
  accountId: string; // Account ID, or "external" for external/credit transfer source
  toAccountId?: string | null;
  externalSourceLabel?: string;
  category: string;
  note: string;
  cutoffId?: string | null;
  billId?: string | null;
  createdAt: string;
}

export type PlannedPurchaseStatus = "PLANNED" | "WAITING" | "PURCHASED";

export interface PlannedPurchase {
  id: string;
  name: string;
  amountCents: number;
  status: PlannedPurchaseStatus;
  note?: string;
  createdAt: string;
}

export type PendingInflowStatus = "WAITING ON EXTERNAL PARTY" | "RECEIVED";

export interface PendingInflow {
  id: string;
  source: string;
  amountCents: number;
  expectedDate?: string;
  note?: string;
  status: PendingInflowStatus;
  receivedAt?: string;
  createdAt: string;
}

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
  settings: AppSettings;
}

export const DEFAULT_EMAIL_REGEX =
  "(?:you received|amount received|credited|deposit(?:ed)?|payout(?: of)?|paid(?: you)?)[^0-9]{0,24}([0-9]{1,3}(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?|[0-9]+(?:\\.[0-9]{1,2})?)";

export function createEmptyState(): FinanceState {
  return {
    schemaVersion: SCHEMA_VERSION,
    accounts: [],
    paySchedule: {
      cutoffs: [],
      delayBufferDays: 1,
    },
    allocationRules: [],
    bills: [],
    transactions: [],
    plannedPurchases: [],
    pendingInflows: [],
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
