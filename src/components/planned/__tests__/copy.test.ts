import { describe, expect, it } from "vitest";
import {
  describeExpectedDate,
  sortByExpectedDate,
} from "@/components/planned/expectedDate";
import { describeVerdict } from "@/components/planned/verdict";
import { calculateDailyPace } from "@/lib/paySchedule";
import { evaluatePurchase } from "@/lib/purchaseEvaluator";
import { twoAccountState } from "@/lib/__tests__/helpers";
import { createEmptyState, PendingInflow } from "@/types/finance";

const money = (cents: number) => `P${cents / 100}`;

/** Alpha holds 1,000.00 of daily money, Beta 500.00 of wants money. */
function judge(itemAmountCents: number, options: { min?: number; dated?: boolean; empty?: boolean } = {}) {
  const { min = 0, dated = true, empty = false } = options;
  const { accounts } = empty ? createEmptyState() : twoAccountState().state;
  const dailyPace = calculateDailyPace(
    empty ? 0 : 100_000,
    {
      cutoffs: dated ? [{ id: "c", label: "End", dayOfMonth: 30 }] : [],
      delayBufferDays: 0,
    },
    new Date(2026, 11, 20)
  );
  const evaluation = evaluatePurchase({
    itemAmountCents,
    accounts,
    dailyPace,
    minDailyPaceCents: min,
  });
  return describeVerdict(evaluation, dailyPace.hasSchedule, money);
}

describe("describeVerdict", () => {
  it("says which money pays and what stays per day", () => {
    expect(judge(50_000)).toMatchObject({ label: "Affordable", isHold: false });
    expect(judge(70_000)).toMatchObject({
      label: "Uses daily money",
      reason: "Takes P200 from daily money, leaving P80 a day.",
      isHold: false,
    });
  });

  it("explains each hold with its numbers", () => {
    expect(judge(70_000, { min: 9_000 })).toMatchObject({
      label: "Hold",
      reason: "Leaves P80 a day, below your P90 minimum.",
      isHold: true,
    });
    expect(judge(160_000)).toMatchObject({
      label: "Not enough",
      reason: "Costs P100 more than your wants and daily money.",
      isHold: true,
    });
  });

  it("makes sense without pay dates or accounts", () => {
    expect(judge(70_000, { dated: false }).reason).toBe(
      "Takes P200 from your daily money."
    );
    expect(judge(70_000, { empty: true }).reason).toBe(
      "You have no wants or daily money to spend now."
    );
  });
});

describe("expected dates", () => {
  const describeOn = (expected?: string) =>
    describeExpectedDate(expected, "2026-12-24", (iso) => iso);

  it("says late in words only once the day has passed", () => {
    expect(describeOn("2026-12-21")).toEqual({
      text: "Late by 3 days, expected 2026-12-21",
      isLate: true,
    });
    expect(describeOn("2026-12-23").text).toMatch(/^Late by 1 day,/);
    expect(describeOn("2026-12-24")).toEqual({
      text: "Expected today",
      isLate: false,
    });
    expect(describeOn("2026-12-25").text).toBe("Expected tomorrow");
    expect(describeOn("2027-01-02").text).toBe("Expected 2027-01-02, in 9 days");
    expect(describeOn().text).toBe("No expected date");
  });

  it("lists the soonest first and undated ones last", () => {
    const inflow = (id: string, expectedDate?: string): PendingInflow => ({
      id,
      source: id,
      amountCents: 1,
      status: "PLANNED",
      expectedDate,
      createdAt: "",
    });
    const sorted = sortByExpectedDate([
      inflow("none"),
      inflow("later", "2027-01-05"),
      inflow("late", "2026-12-01"),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(["late", "later", "none"]);
  });
});
