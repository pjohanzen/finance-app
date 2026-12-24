import { DEFAULT_EMAIL_REGEX } from "@/types/finance";
import { parseAmountToCents } from "@/lib/currency";

export interface EmailParseResult {
  success: boolean;
  amountCents: number | null;
  matchedText: string | null;
  error?: string;
}

/** Tried in order when the configured pattern finds nothing. The script uses them too. */
export const FALLBACK_CURRENCY_PATTERNS = [
  /(?:PHP|USD|EUR|GBP|SGD|AUD|CAD|JPY|₱|\$|€|£)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i,
  /([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})\s*(?:PHP|USD|EUR|GBP|SGD|AUD|CAD|JPY)/i,
];

/**
 * Extracts a payout amount in integer cents from raw pasted email text.
 * Uses the user's configured regex first, then falls back to common currency patterns.
 * Gracefully rejects invalid or non-monetary text.
 */
export function parsePayoutFromEmail(
  rawText: string,
  customRegexPattern?: string
): EmailParseResult {
  const text = rawText.trim();
  if (!text) {
    return {
      success: false,
      amountCents: null,
      matchedText: null,
      error: "Email text is empty.",
    };
  }

  const patternStr =
    customRegexPattern && customRegexPattern.trim().length > 0
      ? customRegexPattern.trim()
      : DEFAULT_EMAIL_REGEX;

  try {
    const regex = new RegExp(patternStr, "i");
    const match = text.match(regex);
    if (match) {
      const captured = match[1] ?? match[0];
      const cents = parseAmountToCents(captured);
      if (cents !== null && cents > 0) {
        return {
          success: true,
          amountCents: cents,
          matchedText: match[0].trim(),
        };
      }
    }
  } catch (err) {
    return {
      success: false,
      amountCents: null,
      matchedText: null,
      error: `Invalid regex pattern: ${err instanceof Error ? err.message : "Syntax error"}`,
    };
  }

  // Fallback currency-prefixed/suffixed patterns (only when using default or if custom didn't match)
  for (const fallback of FALLBACK_CURRENCY_PATTERNS) {
    const match = text.match(fallback);
    if (match && match[1]) {
      const cents = parseAmountToCents(match[1]);
      if (cents !== null && cents > 0) {
        return {
          success: true,
          amountCents: cents,
          matchedText: match[0].trim(),
        };
      }
    }
  }

  return {
    success: false,
    amountCents: null,
    matchedText: null,
    error: "No valid payout amount detected in the pasted text.",
  };
}
