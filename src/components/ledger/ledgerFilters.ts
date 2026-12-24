import { getAccountLabel } from "@/lib/accounts";
import { getTransactionEffects } from "@/lib/ledger";
import { FinanceState, Transaction, TransactionType } from "@/types/finance";

/** Filter value for entries that belong to no cutoff. */
export const NO_CUTOFF = "none";

/** An empty string means the filter is off. */
export interface LedgerFilters {
  query: string;
  type: TransactionType | "";
  accountId: string;
  category: string;
  /** A cutoff id, or NO_CUTOFF. */
  cutoffId: string;
  from: string;
  to: string;
}

export const NO_FILTERS: LedgerFilters = {
  query: "",
  type: "",
  accountId: "",
  category: "",
  cutoffId: "",
  from: "",
  to: "",
};

export function countFilters(filters: LedgerFilters): number {
  return Object.values(filters).filter((value) => value.trim()).length;
}

/** Everything about an entry that search looks at, in lower case, by entry id. */
export function buildSearchIndex({
  transactions,
  accounts,
  bills,
}: Pick<FinanceState, "transactions" | "accounts" | "bills">): Map<
  string,
  string
> {
  const labels = new Map(
    accounts.map((a) => [a.id, getAccountLabel(a, accounts)])
  );
  const billNames = new Map(bills.map((b) => [b.id, b.name]));
  return new Map(
    transactions.map((tx) => [
      tx.id,
      [
        tx.note,
        tx.category,
        tx.externalSourceLabel,
        labels.get(tx.accountId),
        tx.toAccountId && labels.get(tx.toAccountId),
        tx.billId && billNames.get(tx.billId),
      ]
        .filter(Boolean)
        .join("\n")
        .toLowerCase(),
    ])
  );
}

/** Keeps the order it is given. Every word of the search must appear somewhere. */
export function filterTransactions(
  transactions: Transaction[],
  filters: LedgerFilters,
  searchIndex: Map<string, string>
): Transaction[] {
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  return transactions.filter((tx) => {
    if (filters.type && tx.type !== filters.type) return false;
    if (
      filters.accountId &&
      tx.accountId !== filters.accountId &&
      tx.toAccountId !== filters.accountId
    ) {
      return false;
    }
    if (filters.category && tx.category !== filters.category) return false;
    if (filters.cutoffId && (tx.cutoffId || NO_CUTOFF) !== filters.cutoffId) {
      return false;
    }
    if (filters.from && tx.date < filters.from) return false;
    if (filters.to && tx.date > filters.to) return false;
    const text = searchIndex.get(tx.id) ?? "";
    return words.every((word) => text.includes(word));
  });
}

/** What the entry did to one account. */
export function getEffectOn(tx: Transaction, accountId: string): number {
  return getTransactionEffects(tx)
    .filter((effect) => effect.accountId === accountId)
    .reduce((sum, effect) => sum + effect.signedCents, 0);
}

/** Splits a list sorted by date into one group per day. */
export function groupByDate(
  transactions: Transaction[]
): Array<{ date: string; entries: Transaction[] }> {
  const groups: Array<{ date: string; entries: Transaction[] }> = [];
  for (const tx of transactions) {
    const last = groups.at(-1);
    if (last?.date === tx.date) last.entries.push(tx);
    else groups.push({ date: tx.date, entries: [tx] });
  }
  return groups;
}
