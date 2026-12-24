import {
  Account,
  createEmptyState,
  FinanceState,
  SCHEMA_VERSION,
  Transaction,
} from "@/types/finance";

export const STORAGE_KEY = "payday_finance_router_state_v1";

/**
 * Applies (+1) or reverses (-1) a transaction's balance impact on accounts.
 */
export function applyTransactionToAccounts(
  accounts: Account[],
  tx: Transaction,
  direction: 1 | -1
): Account[] {
  const delta = tx.amountCents * direction;
  return accounts.map((acc) => {
    if (tx.type === "expense" || tx.type === "bill_paid") {
      if (acc.id === tx.accountId) {
        return { ...acc, balanceCents: acc.balanceCents - delta };
      }
      return acc;
    }

    if (tx.type === "income") {
      if (acc.id === tx.accountId) {
        return { ...acc, balanceCents: acc.balanceCents + delta };
      }
      return acc;
    }

    if (tx.type === "transfer") {
      let nextBalance = acc.balanceCents;
      if (tx.accountId !== "external" && acc.id === tx.accountId) {
        nextBalance -= delta;
      }
      if (tx.toAccountId && acc.id === tx.toAccountId) {
        nextBalance += delta;
      }
      if (nextBalance !== acc.balanceCents) {
        return { ...acc, balanceCents: nextBalance };
      }
    }

    return acc;
  });
}

export function loadStateFromStorage(): FinanceState {
  if (typeof window === "undefined") {
    return createEmptyState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    return validateAndMigrateState(parsed);
  } catch {
    return createEmptyState();
  }
}

export function saveStateToStorage(state: FinanceState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearStateStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function validateAndMigrateState(raw: unknown): FinanceState {
  const base = createEmptyState();
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid backup file: expected a JSON object.");
  }
  const obj = raw as Partial<FinanceState>;
  if (typeof obj.schemaVersion !== "number") {
    throw new Error("Invalid backup file: missing schemaVersion.");
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    accounts: Array.isArray(obj.accounts) ? obj.accounts : [],
    paySchedule:
      obj.paySchedule && Array.isArray(obj.paySchedule.cutoffs)
        ? {
            cutoffs: obj.paySchedule.cutoffs,
            delayBufferDays:
              typeof obj.paySchedule.delayBufferDays === "number"
                ? obj.paySchedule.delayBufferDays
                : base.paySchedule.delayBufferDays,
          }
        : base.paySchedule,
    allocationRules: Array.isArray(obj.allocationRules)
      ? obj.allocationRules
      : [],
    bills: Array.isArray(obj.bills) ? obj.bills : [],
    transactions: Array.isArray(obj.transactions) ? obj.transactions : [],
    plannedPurchases: Array.isArray(obj.plannedPurchases)
      ? obj.plannedPurchases
      : [],
    pendingInflows: Array.isArray(obj.pendingInflows) ? obj.pendingInflows : [],
    settings: {
      ...base.settings,
      ...(obj.settings && typeof obj.settings === "object" ? obj.settings : {}),
    },
  };
}
