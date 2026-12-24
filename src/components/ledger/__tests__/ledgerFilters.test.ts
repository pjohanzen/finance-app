import { describe, expect, it } from "vitest";
import {
  buildSearchIndex,
  countFilters,
  filterTransactions,
  getEffectOn,
  groupByDate,
  LedgerFilters,
  NO_CUTOFF,
  NO_FILTERS,
} from "@/components/ledger/ledgerFilters";
import { Bill, Transaction } from "@/types/finance";
import { twoAccountState } from "@/lib/__tests__/helpers";

const { state, alpha, beta } = twoAccountState();

const entry = (id: string, patch: Partial<Transaction> = {}): Transaction => ({
  id,
  type: "expense",
  amountCents: 100,
  date: "2026-12-10",
  accountId: alpha,
  category: "Food",
  note: "",
  cutoffId: null,
  createdAt: "2026-12-10T00:00:00.000Z",
  ...patch,
});

const transactions = [
  entry("move", {
    type: "transfer",
    toAccountId: beta,
    date: "2026-12-12",
    category: "Transfer",
  }),
  entry("borrowed", {
    type: "transfer",
    accountId: "external",
    toAccountId: beta,
    externalSourceLabel: "Credit Card",
    category: "Transfer",
  }),
  entry("bill", { type: "bill_paid", billId: "b1", cutoffId: "c1" }),
  entry("lunch", { note: "Lunch with Niño", date: "2026-12-09" }),
];
const bills: Bill[] = [
  {
    id: "b1",
    name: "Meralco",
    amountCents: 100,
    cutoffId: "c1",
    isInstallment: false,
    active: true,
  },
];
const index = buildSearchIndex({ ...state, transactions, bills });
const find = (patch: Partial<LedgerFilters>) =>
  filterTransactions(transactions, { ...NO_FILTERS, ...patch }, index).map(
    (tx) => tx.id
  );

describe("ledger filters", () => {
  it("search covers note, category, account, outside source, and bill name", () => {
    expect(find({ query: "NIÑO" })).toEqual(["lunch"]);
    expect(find({ query: "food" })).toEqual(["bill", "lunch"]);
    expect(find({ query: "beta" })).toEqual(["move", "borrowed"]);
    expect(find({ query: "credit card" })).toEqual(["borrowed"]);
    expect(find({ query: " meralco " })).toEqual(["bill"]);
    expect(find({ query: "alpha lunch" })).toEqual(["lunch"]);
    expect(find({ query: "alpha nothing" })).toEqual([]);
  });

  it("an account matches either side of a transfer", () => {
    expect(find({ accountId: beta })).toEqual(["move", "borrowed"]);
    expect(find({ accountId: alpha })).toEqual(["move", "bill", "lunch"]);
  });

  it("dates include both ends, and filters combine", () => {
    expect(find({ from: "2026-12-10", to: "2026-12-10" })).toEqual([
      "borrowed",
      "bill",
    ]);
    expect(find({ cutoffId: "c1" })).toEqual(["bill"]);
    expect(find({ cutoffId: NO_CUTOFF, type: "expense" })).toEqual(["lunch"]);
    expect(find({ category: "Transfer", to: "2026-12-11" })).toEqual([
      "borrowed",
    ]);
  });

  it("counts filters that are on, and ignores a blank search", () => {
    expect(countFilters(NO_FILTERS)).toBe(0);
    expect(countFilters({ ...NO_FILTERS, query: "  " })).toBe(0);
    expect(countFilters({ ...NO_FILTERS, query: "a", type: "income" })).toBe(2);
  });

  it("reads a transfer from the chosen account's side", () => {
    expect(getEffectOn(transactions[0], alpha)).toBe(-100);
    expect(getEffectOn(transactions[0], beta)).toBe(100);
  });

  it("makes one group per day, in order", () => {
    expect(
      groupByDate(transactions).map((g) => [g.date, g.entries.length])
    ).toEqual([
      ["2026-12-12", 1],
      ["2026-12-10", 2],
      ["2026-12-09", 1],
    ]);
  });
});
