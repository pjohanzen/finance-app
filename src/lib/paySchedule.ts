import { PayCutoff, PaySchedule, Transaction } from "@/types/finance";
import {
  addDays,
  clampDayToMonth,
  diffDays,
  parseISODate,
  startOfDay,
} from "@/lib/dates";

export interface DailyPaceResult {
  dailyBalanceCents: number;
  nextPayDate: Date | null;
  nextPayDateWithBuffer: Date | null;
  nextCutoff: PayCutoff | null;
  daysUntilNextPay: number;
  effectiveDays: number; // daysUntilNextPay + delayBufferDays (min 1)
  dailyPaceCents: number;
  hasSchedule: boolean;
}

/**
 * Finds the next strictly future pay cutoff date from `referenceDate`
 * (handles month boundaries, leap years, and 31st in shorter months).
 */
export function getNextPayDate(
  schedule: PaySchedule,
  referenceDate: Date = new Date()
): { nextDate: Date; cutoff: PayCutoff } | null {
  if (!schedule.cutoffs || schedule.cutoffs.length === 0) {
    return null;
  }

  const today = startOfDay(referenceDate);
  const candidates: Array<{ nextDate: Date; cutoff: PayCutoff }> = [];

  for (const cutoff of schedule.cutoffs) {
    const thisMonthDate = clampDayToMonth(
      today.getFullYear(),
      today.getMonth(),
      cutoff.dayOfMonth
    );
    if (thisMonthDate.getTime() > today.getTime()) {
      candidates.push({ nextDate: thisMonthDate, cutoff });
    } else {
      const nextMonthDate = clampDayToMonth(
        today.getFullYear(),
        today.getMonth() + 1,
        cutoff.dayOfMonth
      );
      candidates.push({ nextDate: nextMonthDate, cutoff });
    }
  }

  candidates.sort((a, b) => a.nextDate.getTime() - b.nextDate.getTime());
  return candidates[0] ?? null;
}

/** The date with this day of the month that is closest to `referenceDate`. Ties go to the earlier one. */
export function getNearestDate(dayOfMonth: number, referenceDate: Date): Date {
  const today = startOfDay(referenceDate);
  const distance = (date: Date) => Math.abs(diffDays(today, date));
  return [-1, 0, 1]
    .map((offset) =>
      clampDayToMonth(
        today.getFullYear(),
        today.getMonth() + offset,
        dayOfMonth
      )
    )
    .reduce((best, date) => (distance(date) < distance(best) ? date : best));
}

/** The cutoff whose date is closest to `referenceDate`. Ties go to the earlier date. */
export function detectCurrentCutoff(
  schedule: PaySchedule,
  referenceDate: Date = new Date()
): PayCutoff | null {
  const today = startOfDay(referenceDate);
  const nearest = schedule.cutoffs
    .map((cutoff) => {
      const date = getNearestDate(cutoff.dayOfMonth, today);
      return { cutoff, date, distance: Math.abs(diffDays(today, date)) };
    })
    .sort(
      (a, b) =>
        a.distance - b.distance || a.date.getTime() - b.date.getTime()
    );
  return nearest[0]?.cutoff ?? null;
}

/**
 * Calculates live daily spending pace:
 * (Daily Expense balance) / (days until next expected pay date + configured delay buffer)
 */
export function calculateDailyPace(
  dailyBalanceCents: number,
  schedule: PaySchedule,
  referenceDate: Date = new Date()
): DailyPaceResult {
  const next = getNextPayDate(schedule, referenceDate);
  if (!next) {
    return {
      dailyBalanceCents,
      nextPayDate: null,
      nextPayDateWithBuffer: null,
      nextCutoff: null,
      daysUntilNextPay: 0,
      effectiveDays: 0,
      dailyPaceCents: 0,
      hasSchedule: false,
    };
  }

  const today = startOfDay(referenceDate);
  const daysUntilNextPay = Math.max(1, diffDays(today, next.nextDate));
  const buffer = Math.max(0, Math.floor(schedule.delayBufferDays || 0));
  const effectiveDays = Math.max(1, daysUntilNextPay + buffer);

  const nextPayDateWithBuffer = new Date(next.nextDate);
  nextPayDateWithBuffer.setDate(nextPayDateWithBuffer.getDate() + buffer);

  const dailyPaceCents =
    dailyBalanceCents <= 0
      ? 0
      : Math.floor(dailyBalanceCents / effectiveDays);

  return {
    dailyBalanceCents,
    nextPayDate: next.nextDate,
    nextPayDateWithBuffer,
    nextCutoff: next.cutoff,
    daysUntilNextPay,
    effectiveDays,
    dailyPaceCents,
    hasSchedule: true,
  };
}

/** The most recent cutoff date on or before `referenceDate`. */
export function getLastPayDate(
  schedule: PaySchedule,
  referenceDate: Date = new Date()
): Date | null {
  const today = startOfDay(referenceDate);
  const dates = schedule.cutoffs.map((cutoff) => {
    const thisMonth = clampDayToMonth(
      today.getFullYear(),
      today.getMonth(),
      cutoff.dayOfMonth
    );
    return thisMonth <= today
      ? thisMonth
      : clampDayToMonth(
          today.getFullYear(),
          today.getMonth() - 1,
          cutoff.dayOfMonth
        );
  });
  return dates.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
}

export interface BurnRate {
  /** First day counted: the last cutoff date. */
  periodStart: Date;
  /** Days counted so far, including today. */
  daysElapsed: number;
  spentCents: number;
  averagePerDayCents: number;
  /** Day the daily pool runs out at this average. Null when nothing was spent. */
  runsOutOn: Date | null;
  /** True when the pool runs out before the next payout is expected to land. */
  runsOutBeforePay: boolean;
}

/** Actual spending from daily accounts since the last cutoff, against the pace. */
export function calculateBurnRate(params: {
  transactions: Transaction[];
  dailyAccountIds: string[];
  schedule: PaySchedule;
  pace: DailyPaceResult;
  referenceDate?: Date;
}): BurnRate | null {
  const { transactions, dailyAccountIds, schedule, pace } = params;
  const today = startOfDay(params.referenceDate ?? new Date());
  const periodStart = getLastPayDate(schedule, today);
  if (!periodStart || !pace.nextPayDateWithBuffer) return null;

  const daily = new Set(dailyAccountIds);
  const spentCents = transactions.reduce((sum, t) => {
    if (t.type !== "expense" || !daily.has(t.accountId)) return sum;
    const date = parseISODate(t.date);
    if (!date || date < periodStart || date > today) return sum;
    return sum + t.amountCents;
  }, 0);

  const daysElapsed = diffDays(periodStart, today) + 1;
  const averagePerDayCents = Math.round(spentCents / daysElapsed);
  const daysLeft =
    averagePerDayCents > 0
      ? Math.floor(Math.max(0, pace.dailyBalanceCents) / averagePerDayCents)
      : null;
  // Beyond a year the date says nothing useful.
  const runsOutOn =
    daysLeft !== null && daysLeft <= 366 ? addDays(today, daysLeft) : null;

  return {
    periodStart,
    daysElapsed,
    spentCents,
    averagePerDayCents,
    runsOutOn,
    runsOutBeforePay: runsOutOn !== null && runsOutOn < pace.nextPayDateWithBuffer,
  };
}
