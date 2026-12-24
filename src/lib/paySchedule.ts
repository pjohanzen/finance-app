import { PayCutoff, PaySchedule } from "@/types/finance";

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

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function clampDayToMonth(year: number, monthIndex: number, day: number): Date {
  const maxDay = daysInMonth(year, monthIndex);
  const clamped = Math.min(Math.max(1, day), maxDay);
  return new Date(year, monthIndex, clamped, 0, 0, 0, 0);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function diffDays(from: Date, to: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  const utcFrom = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const utcTo = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((utcTo - utcFrom) / msPerDay);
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
