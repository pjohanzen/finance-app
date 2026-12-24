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

/**
 * Auto-detects the most relevant cutoff wave for a payout arriving on `referenceDate`.
 * Picks the cutoff whose dayOfMonth is closest on or before today (wrapping to previous month).
 */
export function detectCurrentCutoff(
  schedule: PaySchedule,
  referenceDate: Date = new Date()
): PayCutoff | null {
  if (!schedule.cutoffs || schedule.cutoffs.length === 0) {
    return null;
  }

  const today = startOfDay(referenceDate);
  const candidates: Array<{ date: Date; cutoff: PayCutoff; diff: number }> = [];

  for (const cutoff of schedule.cutoffs) {
    const currentMonthDate = clampDayToMonth(
      today.getFullYear(),
      today.getMonth(),
      cutoff.dayOfMonth
    );
    const prevMonthDate = clampDayToMonth(
      today.getFullYear(),
      today.getMonth() - 1,
      cutoff.dayOfMonth
    );
    const nextMonthDate = clampDayToMonth(
      today.getFullYear(),
      today.getMonth() + 1,
      cutoff.dayOfMonth
    );

    for (const d of [prevMonthDate, currentMonthDate, nextMonthDate]) {
      candidates.push({
        date: d,
        cutoff,
        diff: Math.abs(diffDays(today, d)),
      });
    }
  }

  // Prefer closest date; if tied, prefer the one on or before today
  candidates.sort((a, b) => {
    if (a.diff !== b.diff) return a.diff - b.diff;
    return a.date.getTime() - b.date.getTime();
  });

  return candidates[0]?.cutoff ?? schedule.cutoffs[0];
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
