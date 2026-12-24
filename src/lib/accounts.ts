import { Account, AccountRole, ACCOUNT_ROLE_META, FinanceState } from "@/types/finance";

export const EXTERNAL_ACCOUNT_ID = "external";

/** Accounts that hold money and can appear in a picker. */
export function getUsableAccounts(accounts: Account[]): Account[] {
  return accounts.filter((a) => !a.archived && !a.isGroup);
}

/** "Bank · Stash" for a stash, otherwise the plain account name. */
export function getAccountLabel(account: Account, accounts: Account[]): string {
  const parent = account.parentId
    ? accounts.find((a) => a.id === account.parentId)
    : undefined;
  return parent ? `${parent.name} · ${account.name}` : account.name;
}

export function getFloorCents(account: Account): number {
  return Math.max(0, account.floorCents ?? 0);
}

export type FloorState = "none" | "ok" | "low" | "breached";

export interface FloorStatus {
  state: FloorState;
  floorCents: number;
  /** Balance above the floor. Negative when the floor is breached. */
  headroomCents: number;
}

/** "low" means less than 10% of the floor is left above it. */
export function getFloorStatus(
  account: Account,
  balanceCents: number = account.balanceCents
): FloorStatus {
  const floorCents = getFloorCents(account);
  const headroomCents = balanceCents - floorCents;
  if (floorCents === 0) return { state: "none", floorCents, headroomCents };
  if (headroomCents < 0) return { state: "breached", floorCents, headroomCents };
  if (headroomCents * 10 < floorCents) {
    return { state: "low", floorCents, headroomCents };
  }
  return { state: "ok", floorCents, headroomCents };
}

export type OutflowRisk = "none" | "breaches_floor" | "goes_negative";

/** What taking `outflowCents` out of the account would do to it. */
export function getOutflowRisk(
  account: Account,
  outflowCents: number
): OutflowRisk {
  const after = account.balanceCents - outflowCents;
  if (after < 0) return "goes_negative";
  if (after < getFloorCents(account)) return "breaches_floor";
  return "none";
}

/** Money above the floors in accounts of one role. An overdrawn account lowers the pool. */
export function getSpendableCents(
  accounts: Account[],
  role: AccountRole
): number {
  return Math.max(
    0,
    accounts
      .filter((a) => !a.archived && a.role === role)
      .reduce((sum, a) => sum + a.balanceCents - getFloorCents(a), 0)
  );
}

export interface CashSummary {
  /** Everything in non-archived accounts. Pending inflows are never part of it. */
  activeCents: number;
  /**
   * Emergency and goal accounts, floors elsewhere, and spending money that is only
   * there to make up for a floor another account has fallen below.
   */
  protectedCents: number;
  /** Daily and wants money above any floor: what a purchase may use. */
  unlockedCents: number;
  /** Money above any floor in the other accounts, such as bills and payroll. */
  heldCents: number;
  /** What overdrawn accounts take off the total. The four parts add up to it. */
  overdrawnCents: number;
}

const isSpending = (role: AccountRole) =>
  role === "daily_expense" || role === "discretionary";

export function getCashSummary(accounts: Account[]): CashSummary {
  let activeCents = 0;
  let protectedCents = 0;
  let heldCents = 0;
  for (const account of accounts) {
    if (account.archived) continue;
    activeCents += account.balanceCents;
    const positive = Math.max(0, account.balanceCents);
    protectedCents += ACCOUNT_ROLE_META[account.role].isProtected
      ? positive
      : Math.min(positive, getFloorCents(account));
    if (!isSpending(account.role) && !ACCOUNT_ROLE_META[account.role].isProtected) {
      heldCents += Math.max(0, positive - getFloorCents(account));
    }
  }
  const unlockedCents =
    getSpendableCents(accounts, "daily_expense") +
    getSpendableCents(accounts, "discretionary");
  const rest = activeCents - unlockedCents - protectedCents - heldCents;
  return {
    activeCents,
    protectedCents: protectedCents + Math.max(0, rest),
    unlockedCents,
    heldCents,
    overdrawnCents: Math.max(0, -rest),
  };
}

/** Where pay lands: the chosen account, else the first payroll source, else null. */
export function getPayrollAccount(
  state: Pick<FinanceState, "accounts" | "paySchedule">
): Account | null {
  const usable = getUsableAccounts(state.accounts);
  return (
    usable.find((a) => a.id === state.paySchedule.payrollAccountId) ??
    usable.find((a) => a.role === "payroll_source") ??
    null
  );
}
