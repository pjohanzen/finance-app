import { Account, ACCOUNT_ROLE_META } from "@/types/finance";
import { getFloorCents, getFloorStatus, getOutflowRisk } from "@/lib/accounts";
import { centsToInputValue, generateId, parseAmountToCents } from "@/lib/currency";
import { AccountSplit } from "@/lib/stateOps";

/** One line of the split editor. The amount stays as typed until submit. */
export interface SplitRow {
  key: string;
  accountId: string;
  amount: string;
}

export const accountErrorKey = (row: SplitRow) => `${row.key}.account`;
export const amountErrorKey = (row: SplitRow) => `${row.key}.amount`;

export function createRow(accountId: string, cents = 0): SplitRow {
  return {
    key: generateId("row"),
    accountId,
    amount: cents > 0 ? centsToInputValue(cents) : "",
  };
}

/** What a row adds to the split. Text that is not a positive amount adds nothing. */
export function getRowCents(row: SplitRow): number {
  return Math.max(0, parseAmountToCents(row.amount) ?? 0);
}

/** Positive while money is unassigned, negative when too much is. */
export function getRemainingCents(rows: SplitRow[], totalCents: number): number {
  return totalCents - rows.reduce((sum, row) => sum + getRowCents(row), 0);
}

/** What this row must hold for the split to add up, or 0 when the others cover it. */
export function getRestForRow(
  rows: SplitRow[],
  key: string,
  totalCents: number
): number {
  const others = rows.filter((row) => row.key !== key);
  return Math.max(0, getRemainingCents(others, totalCents));
}

/**
 * Where to take a price from: wants accounts first, then daily, and only the money
 * above each floor. The fullest account of each kind goes first, which keeps the
 * split short. Adds up to less than the price when that money does not cover it.
 */
export function suggestPayment(
  accounts: Account[],
  priceCents: number
): AccountSplit[] {
  const splits: AccountSplit[] = [];
  let leftCents = priceCents;
  for (const role of ["discretionary", "daily_expense"] as const) {
    const pool = accounts
      .filter((a) => a.role === role)
      .map((a) => ({ id: a.id, freeCents: getFloorStatus(a).headroomCents }))
      .sort((a, b) => b.freeCents - a.freeCents);
    for (const { id, freeCents } of pool) {
      const amountCents = Math.min(leftCents, freeCents);
      if (amountCents <= 0) continue;
      splits.push({ accountId: id, amountCents });
      leftCents -= amountCents;
    }
  }
  return splits;
}

/** Reads the rows for submitting. `errors` is empty when each row and the total are right. */
export function checkSplits(
  rows: SplitRow[],
  totalCents: number
): { splits: AccountSplit[]; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const used = new Set<string>();
  for (const row of rows) {
    if (!row.accountId) errors[accountErrorKey(row)] = "Choose an account.";
    else if (used.has(row.accountId)) {
      errors[accountErrorKey(row)] = "This account is already listed.";
    }
    used.add(row.accountId);
    if (getRowCents(row) === 0) {
      errors[amountErrorKey(row)] = "Enter an amount greater than 0.";
    }
  }
  if (getRemainingCents(rows, totalCents) !== 0) {
    errors.splits = "The amounts must add up exactly.";
  }
  return {
    splits: rows.map((row) => ({
      accountId: row.accountId,
      amountCents: getRowCents(row),
    })),
    errors,
  };
}

/**
 * A warning when money leaving the account takes it too low, or null. Money that
 * arrives in the same step counts first.
 */
export function describeOutflow(
  account: Account,
  amounts: { outCents: number; inCents?: number },
  money: (cents: number) => string
): string | null {
  const { outCents, inCents = 0 } = amounts;
  if (outCents <= 0) return null;
  const risk = getOutflowRisk(account, outCents - inCents);
  if (risk === "goes_negative") {
    return `${account.name} does not hold enough, so this overdraws it.`;
  }
  if (risk === "breaches_floor") {
    return `This leaves ${account.name} below its ${money(getFloorCents(account))} floor.`;
  }
  if (ACCOUNT_ROLE_META[account.role].isProtected && outCents > inCents) {
    return `${account.name} is money you set aside.`;
  }
  return null;
}
