import { DEFAULT_EMAIL_REGEX } from "@/types/finance";
import { parseAmountToCents } from "@/lib/currency";

export interface EmailParseResult {
  success: boolean;
  amountCents: number | null;
  matchedText: string | null;
  error?: string;
}

const NUMBER = "([0-9]{1,3}(?:,[0-9]{3})+(?:\\.[0-9]{1,2})?|[0-9]+(?:\\.[0-9]{1,2})?)";
const CURRENCY = "(?:PHP|USD|EUR|GBP|SGD|AUD|CAD|JPY|₱|\\$|€|£)";

/**
 * "Your payout for Dec 24, 2026: PHP 21,250.00". Steps over a day or a year between the
 * words and the currency, but not over another amount or into the next sentence.
 */
const DATED_PATTERN =
  "(?:you received|amount received|credited|deposit(?:ed)?|payout|paid(?: you)?)" +
  `(?:[^0-9.\\n]|\\.(?=\\s?[0-9])|[0-9]{1,4}(?![0-9]|[.,][0-9]|\\s*${CURRENCY})){0,40}?` +
  `${CURRENCY}\\s*${NUMBER}`;

/** Tried in order when the configured pattern finds nothing. */
const FALLBACK_CURRENCY_PATTERNS = [
  /(?:PHP|USD|EUR|GBP|SGD|AUD|CAD|JPY|₱|\$|€|£)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i,
  /([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})\s*(?:PHP|USD|EUR|GBP|SGD|AUD|CAD|JPY)/i,
];

/** Every pattern to try, in order. The generated script uses the same list. */
export function getAmountPatterns(configured?: string): string[] {
  const own = configured?.trim() || DEFAULT_EMAIL_REGEX;
  return [
    // A pattern the user wrote always goes first.
    ...(own === DEFAULT_EMAIL_REGEX ? [DATED_PATTERN] : []),
    own,
    ...FALLBACK_CURRENCY_PATTERNS.map((pattern) => pattern.source),
  ];
}

/** Extracts a payout amount in integer cents from pasted email text. */
export function parsePayoutFromEmail(
  rawText: string,
  customRegexPattern?: string
): EmailParseResult {
  const fail = (error: string): EmailParseResult => ({
    success: false,
    amountCents: null,
    matchedText: null,
    error,
  });
  const text = rawText.trim();
  if (!text) return fail("Email text is empty.");

  for (const pattern of getAmountPatterns(customRegexPattern)) {
    let match: RegExpMatchArray | null;
    try {
      match = text.match(new RegExp(pattern, "i"));
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Syntax error";
      return fail(`Invalid regex pattern: ${reason}`);
    }
    const amountCents = match && parseAmountToCents(match[1] ?? match[0]);
    if (match && amountCents && amountCents > 0) {
      return { success: true, amountCents, matchedText: match[0].trim() };
    }
  }
  return fail("No valid payout amount detected in the pasted text.");
}
