import { toISODate } from "@/lib/dates";

/** 999,999,999.99. Keeps every percentage product inside exact integer range. */
export const MAX_AMOUNT_CENTS = 99_999_999_999;

export function formatMoney(
  cents: number,
  currencySymbol = "₱",
  locale = "en-PH"
): string {
  const isNegative = cents < 0;
  const absAmount = Math.abs(cents) / 100;
  let formattedNumber: string;
  try {
    formattedNumber = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(absAmount);
  } catch {
    formattedNumber = absAmount.toFixed(2);
  }
  return `${isNegative ? "-" : ""}${currencySymbol}${formattedNumber}`;
}

/**
 * Reads an amount into integer centavos from its digits, never through a float,
 * so 1.005 becomes 1.01 rather than 1.00. Returns null for anything ambiguous:
 * misplaced commas ("25,40"), two decimal points, text inside the number, or a
 * shorthand such as "12k".
 */
export function parseAmountToCents(input: string | number): number | null {
  let text: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    text = String(input);
    if (/e/i.test(text)) return null;
  } else {
    text = input;
  }

  const normalized = text
    .trim()
    .replace(/[−–]/g, "-")
    // "Php.500" uses the dot as an abbreviation, not a decimal point.
    .replace(/([A-Za-z])\./g, "$1 ");
  const firstDigit = normalized.search(/\.?\d/);
  if (firstDigit < 0) return null;

  if (/\d\s*[km]\b/i.test(normalized)) return null;

  const negative = normalized.slice(0, firstDigit).includes("-");
  const core = normalized
    .slice(firstDigit)
    .replace(/[^\d.]+$/, "")
    .replace(/\.$/, "");

  const hasGrouping = core.includes(",");
  const shape = hasGrouping
    ? /^(\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/
    : /^(\d*)(?:\.(\d+))?$/;
  const match = shape.exec(core);
  if (!match) return null;

  const whole = match[1].replace(/,/g, "") || "0";
  const fraction = (match[2] ?? "").padEnd(3, "0");
  if (whole.replace(/^0+/, "").length > 10) return null;

  const cents =
    Number(whole) * 100 +
    Number(fraction.slice(0, 2)) +
    (Number(fraction[2]) >= 5 ? 1 : 0);
  if (cents > MAX_AMOUNT_CENTS) return null;
  return negative && cents !== 0 ? -cents : cents;
}

/** Percentage of an amount, rounded half up to the centavo. Percent has 2 decimals. */
export function percentOfCents(cents: number, percentage: number): number {
  const basisPoints = Math.round(percentage * 100);
  return Math.round((cents * basisPoints) / 10_000);
}

export function centsToInputValue(cents: number): string {
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}${whole}.${fraction}`;
}

export function generateId(prefix = "id"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  // crypto.randomUUID needs HTTPS or localhost, so LAN testing over http lands here.
  const random = () => Math.random().toString(36).slice(2, 10);
  return `${prefix}_${random()}${random()}`;
}

export function todayISODate(): string {
  return toISODate(new Date());
}
