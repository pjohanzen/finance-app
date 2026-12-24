import { diffDays, parseISODate } from "@/lib/dates";
import { PendingInflow } from "@/types/finance";

export interface ExpectedDate {
  text: string;
  isLate: boolean;
}

export function describeExpectedDate(
  expectedDate: string | undefined,
  today: string,
  date: (iso: string) => string
): ExpectedDate {
  const from = parseISODate(today);
  const to = expectedDate ? parseISODate(expectedDate) : null;
  if (!expectedDate || !from || !to) {
    return { text: "No expected date", isLate: false };
  }
  const days = diffDays(from, to);
  if (days < 0) {
    const late = days === -1 ? "1 day" : `${-days} days`;
    return { text: `Late by ${late}, expected ${date(expectedDate)}`, isLate: true };
  }
  if (days === 0) return { text: "Expected today", isLate: false };
  if (days === 1) return { text: "Expected tomorrow", isLate: false };
  return { text: `Expected ${date(expectedDate)}, in ${days} days`, isLate: false };
}

/** Soonest first, so late ones lead. Undated ones go last. */
export function sortByExpectedDate(inflows: PendingInflow[]): PendingInflow[] {
  return [...inflows].sort((a, b) =>
    (a.expectedDate || "9999-12-31").localeCompare(b.expectedDate || "9999-12-31")
  );
}
