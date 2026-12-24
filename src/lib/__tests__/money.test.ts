import { describe, expect, it } from "vitest";
import {
  centsToInputValue,
  MAX_AMOUNT_CENTS,
  parseAmountToCents,
  percentOfCents,
} from "@/lib/currency";
import { diffDays, isValidISODate, parseISODate, toISODate } from "@/lib/dates";

describe("parseAmountToCents", () => {
  it.each([
    ["25403.86", 2540386],
    ["25,403.86", 2540386],
    ["₱18,500.50", 1850050],
    ["PHP 1,000", 100000],
    ["Php.500", 50000],
    ["500 PHP", 50000],
    [".5", 50],
    ["7.", 700],
    ["0", 0],
    ["-12.34", -1234],
    ["−₱500", -50000],
    ["1.005", 101],
    ["1.004", 100],
    ["8.165", 817],
    ["0.29", 29],
    ["999,999,999.99", MAX_AMOUNT_CENTS],
  ])("reads %s as %i centavos", (input, cents) => {
    expect(parseAmountToCents(input)).toBe(cents);
  });

  it.each(["", "-", ".", "abc", "25,40", "1,2,3", "12.34.56", "12a34", "12k", "₱1.5 M", "1000000000"])(
    "rejects %j instead of guessing",
    (input) => {
      expect(parseAmountToCents(input)).toBeNull();
    }
  );

  it("round-trips every centavo value through the input format", () => {
    const wrong: number[] = [];
    for (let cents = -10_050; cents <= 10_050; cents += 1) {
      if (parseAmountToCents(centsToInputValue(cents)) !== cents) wrong.push(cents);
    }
    expect(wrong).toEqual([]);
  });
});

describe("percentOfCents", () => {
  it("rounds half up on exact integers, not on float products", () => {
    expect(percentOfCents(2540386, 15)).toBe(381058);
    expect(percentOfCents(150, 33)).toBe(50);
    expect(percentOfCents(MAX_AMOUNT_CENTS, 100)).toBe(MAX_AMOUNT_CENTS);
  });
});

describe("dates", () => {
  it("rejects dates that do not exist", () => {
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("2028-02-29")).toBe(true);
    expect(isValidISODate("2026-13-01")).toBe(false);
    expect(isValidISODate("")).toBe(false);
  });

  it("keeps the local calendar day just after midnight", () => {
    expect(toISODate(new Date(2026, 0, 1, 0, 30))).toBe("2026-01-01");
  });

  it("counts whole days across a leap day", () => {
    expect(
      diffDays(parseISODate("2028-02-28")!, parseISODate("2028-03-01")!)
    ).toBe(2);
  });
});
