const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Local-calendar YYYY-MM-DD. Never use toISOString() for this: it shifts to UTC. */
export function toISODate(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseISODate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  // Reject overflow such as 2026-02-30, which Date would roll into March.
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function isValidISODate(iso: unknown): iso is string {
  return typeof iso === "string" && parseISODate(iso) !== null;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Whole calendar days from `from` to `to`, unaffected by daylight saving. */
export function diffDays(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / MS_PER_DAY);
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** The given day in that month, pulled back to the last day in shorter months. */
export function clampDayToMonth(
  year: number,
  monthIndex: number,
  day: number
): Date {
  const clamped = Math.min(Math.max(1, day), daysInMonth(year, monthIndex));
  return new Date(year, monthIndex, clamped);
}

/** "Dec 24", with the year added when it is not this year. Bad input comes back as it is. */
export function formatDate(
  iso: string,
  locale: string,
  options: { weekday?: boolean } = {}
): string {
  const date = parseISODate(iso);
  if (!date) return iso;
  const thisYear = date.getFullYear() === new Date().getFullYear();
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      ...(thisYear ? {} : { year: "numeric" }),
      ...(options.weekday ? { weekday: "short" } : {}),
    }).format(date);
  } catch {
    return iso;
  }
}
