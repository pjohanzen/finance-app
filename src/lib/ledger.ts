import { Account, Bill, LedgerEntry, Transaction } from "@/types/finance";
import { EXTERNAL_ACCOUNT_ID } from "@/lib/accounts";

/** Signed effect of a transaction on each account it touches. */
export function getTransactionEffects(
  tx: Transaction
): Array<{ accountId: string; signedCents: number }> {
  switch (tx.type) {
    case "expense":
    case "bill_paid":
      return [{ accountId: tx.accountId, signedCents: -tx.amountCents }];
    case "income":
    case "adjustment":
      return [{ accountId: tx.accountId, signedCents: tx.amountCents }];
    case "transfer":
      return [
        { accountId: tx.accountId, signedCents: -tx.amountCents },
        ...(tx.toAccountId
          ? [{ accountId: tx.toAccountId, signedCents: tx.amountCents }]
          : []),
      ];
  }
}

/** Applies (+1) or reverses (-1) a transaction's effect on account balances. */
export function applyTransactionToAccounts(
  accounts: Account[],
  tx: Transaction,
  direction: 1 | -1
): Account[] {
  const deltas = new Map<string, number>();
  for (const { accountId, signedCents } of getTransactionEffects(tx)) {
    deltas.set(
      accountId,
      (deltas.get(accountId) ?? 0) + signedCents * direction
    );
  }
  return accounts.map((acc) => {
    const delta = deltas.get(acc.id);
    return delta ? { ...acc, balanceCents: acc.balanceCents + delta } : acc;
  });
}

/** Applies (+1) or reverses (-1) the installment month a bill payment used up. */
export function applyTransactionToBills(
  bills: Bill[],
  tx: Transaction,
  direction: 1 | -1
): Bill[] {
  if (!tx.installmentDecremented || !tx.billId) return bills;
  return bills.map((b) =>
    b.id === tx.billId && typeof b.remainingMonths === "number"
      ? { ...b, remainingMonths: Math.max(0, b.remainingMonths - direction) }
      : b
  );
}

/**
 * The double-entry view of the ledger: one row per account touched. A transfer
 * gives a debit row and a credit row whose signedCents cancel out.
 */
export function toLedgerEntries(transactions: Transaction[]): LedgerEntry[] {
  return transactions.flatMap((tx) => {
    const effects = getTransactionEffects(tx);
    return effects.map(({ accountId, signedCents }, index) => {
      const direction = signedCents < 0 ? "debit" : "credit";
      return {
        id: `${tx.id}:${direction}`,
        transactionId: tx.id,
        type: tx.type,
        date: tx.date,
        accountId,
        direction,
        signedCents,
        counterAccountId:
          effects.length === 2 ? effects[1 - index].accountId : null,
        category: tx.category,
        note: tx.note,
      } satisfies LedgerEntry;
    });
  });
}

/** Newest first by date, then by when the entry was logged. */
export function sortTransactions(transactions: Transaction[]): Transaction[] {
  return transactions
    .map((tx, index) => ({ tx, index }))
    .sort(
      (a, b) =>
        b.tx.date.localeCompare(a.tx.date) ||
        b.tx.createdAt.localeCompare(a.tx.createdAt) ||
        a.index - b.index
    )
    .map(({ tx }) => tx);
}

export interface FlowTotals {
  inCents: number;
  outCents: number;
  /** Moved between tracked accounts. Counted in neither in nor out. */
  transferredCents: number;
  adjustedCents: number;
}

/** Money entering and leaving the tracked accounts, so transfers never inflate totals. */
export function getFlowTotals(transactions: Transaction[]): FlowTotals {
  const totals: FlowTotals = {
    inCents: 0,
    outCents: 0,
    transferredCents: 0,
    adjustedCents: 0,
  };
  for (const tx of transactions) {
    if (tx.type === "income") totals.inCents += tx.amountCents;
    else if (tx.type === "expense" || tx.type === "bill_paid") {
      totals.outCents += tx.amountCents;
    } else if (tx.type === "adjustment") {
      totals.adjustedCents += tx.amountCents;
    } else if (tx.accountId === EXTERNAL_ACCOUNT_ID) {
      totals.inCents += tx.amountCents;
    } else {
      totals.transferredCents += tx.amountCents;
    }
  }
  return totals;
}

/** Accounts whose balance is not opening balance plus ledger effects. Empty when sound. */
export function findBalanceDrift(
  accounts: Account[],
  transactions: Transaction[]
): Array<{ accountId: string; driftCents: number }> {
  const sums = new Map<string, number>();
  for (const tx of transactions) {
    for (const { accountId, signedCents } of getTransactionEffects(tx)) {
      sums.set(accountId, (sums.get(accountId) ?? 0) + signedCents);
    }
  }
  return accounts.flatMap((a) => {
    if (a.openingBalanceCents === undefined) return [];
    const driftCents =
      a.balanceCents - a.openingBalanceCents - (sums.get(a.id) ?? 0);
    return driftCents === 0 ? [] : [{ accountId: a.id, driftCents }];
  });
}
