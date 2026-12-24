import { Bill, PayCutoff, Transaction } from "@/types/finance";
import {
  clampDayToMonth,
  diffDays,
  startOfDay,
  toISODate,
} from "@/lib/dates";

export function isAnnualBill(bill: Bill): boolean {
  return bill.frequency === "annual";
}

export function isFinishedInstallment(bill: Bill): boolean {
  return (
    bill.isInstallment &&
    typeof bill.remainingMonths === "number" &&
    bill.remainingMonths <= 0
  );
}

/** Active, and still owes something. */
export function isBillPayable(bill: Bill): boolean {
  return bill.active && bill.amountCents > 0 && !isFinishedInstallment(bill);
}

/** Monthly bills one cutoff has to fund. Annual renewals are never included. */
export function getDueBillsForCutoff(bills: Bill[], cutoffId: string): Bill[] {
  return bills.filter(
    (b) => isBillPayable(b) && !isAnnualBill(b) && b.cutoffId === cutoffId
  );
}

export function getCutoffBillsTotal(bills: Bill[], cutoffId: string): number {
  return getDueBillsForCutoff(bills, cutoffId).reduce(
    (sum, b) => sum + b.amountCents,
    0
  );
}

export function getAnnualBillsTotal(bills: Bill[]): number {
  return bills
    .filter((b) => isAnnualBill(b) && isBillPayable(b))
    .reduce((sum, b) => sum + b.amountCents, 0);
}

export type BillDueState =
  | "paused"
  | "finished"
  | "unscheduled"
  | "overdue"
  | "due_soon"
  | "upcoming";

export interface BillStatus {
  state: BillDueState;
  /** Earliest unpaid due date. Pass it as billPeriod when logging the payment. */
  nextDueDate: string | null;
  /** Negative when overdue. */
  daysUntilDue: number | null;
  /** The due date most recently settled, if the last payment recorded one. */
  lastPaidPeriod: string | null;
}

const DUE_SOON_DAYS = { monthly: 3, annual: 30 } as const;

/**
 * Finds the earliest due date that was neither paid nor skipped, back to when the
 * bill was added, so a missed month never drops out of sight.
 */
export function getBillStatus(
  bill: Bill,
  params: {
    transactions: Transaction[];
    cutoffs: PayCutoff[];
    today?: Date;
  }
): BillStatus {
  const payments = params.transactions.filter(
    (t) => t.type === "bill_paid" && t.billId === bill.id
  );
  const lastPaidPeriod =
    payments
      .flatMap((t) => (t.billPeriod ? [t.billPeriod] : []))
      .sort()
      .at(-1) ?? null;

  const none = (state: BillDueState): BillStatus => ({
    state,
    nextDueDate: null,
    daysUntilDue: null,
    lastPaidPeriod,
  });
  if (isFinishedInstallment(bill)) return none("finished");
  if (!bill.active) return none("paused");

  const annual = isAnnualBill(bill);
  const cutoff = params.cutoffs.find((c) => c.id === bill.cutoffId);
  const dueDay = bill.dueDay ?? (annual ? null : cutoff?.dayOfMonth ?? null);
  if (!dueDay || (annual && !bill.dueMonth)) return none("unscheduled");

  const today = startOfDay(params.today ?? new Date());
  const occurrence = (offset: number): Date =>
    annual
      ? clampDayToMonth(today.getFullYear() + offset, bill.dueMonth! - 1, dueDay)
      : clampDayToMonth(today.getFullYear(), today.getMonth() + offset, dueDay);

  // Match on month (or year), so moving a due day does not reopen a paid bill.
  // Payments from before periods were recorded count for the month they were made.
  const cycleOf = (iso: string) => iso.slice(0, annual ? 4 : 7);
  const paidCycles = new Set(payments.map((t) => cycleOf(t.billPeriod ?? t.date)));
  const isPaid = (due: Date) => paidCycles.has(cycleOf(toISODate(due)));

  const createdAt = bill.createdAt ? new Date(bill.createdAt) : null;
  const trackedFrom =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? startOfDay(createdAt)
      : today;

  const isSkipped = (due: Date) =>
    Boolean(bill.settledThrough) &&
    cycleOf(toISODate(due)) <= cycleOf(bill.settledThrough!);

  const yearsTracked = today.getFullYear() - trackedFrom.getFullYear();
  const cyclesTracked = annual
    ? yearsTracked
    : yearsTracked * 12 + today.getMonth() - trackedFrom.getMonth();
  for (let offset = -Math.max(0, cyclesTracked); offset <= 24; offset += 1) {
    const due = occurrence(offset);
    if (due < trackedFrom || isPaid(due) || isSkipped(due)) continue;
    const daysUntilDue = diffDays(today, due);
    const soon = annual ? DUE_SOON_DAYS.annual : DUE_SOON_DAYS.monthly;
    return {
      state:
        daysUntilDue < 0
          ? "overdue"
          : daysUntilDue <= soon
            ? "due_soon"
            : "upcoming",
      nextDueDate: toISODate(due),
      daysUntilDue,
      lastPaidPeriod,
    };
  }
  return none("unscheduled");
}
