import { describe, expect, it } from "vitest";
import {
  checkSplits,
  createRow,
  describeOutflow,
  getRemainingCents,
  getRestForRow,
  suggestPayment,
} from "@/components/planned/splits";
import { getOutflowRisk } from "@/lib/accounts";
import { seededRandom } from "@/lib/__tests__/helpers";
import { Account, AccountRole } from "@/types/finance";

function account(
  id: string,
  role: AccountRole,
  balanceCents: number,
  floorCents = 0
): Account {
  return {
    id,
    name: id,
    parentId: null,
    role,
    balanceCents,
    floorCents,
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}
const money = (cents: number) => `P${cents}`;
const sum = (splits: Array<{ amountCents: number }>) =>
  splits.reduce((total, s) => total + s.amountCents, 0);

describe("suggestPayment", () => {
  it("empties wants money before it touches daily money", () => {
    const accounts = [
      account("daily", "daily_expense", 100_000),
      account("wants", "discretionary", 30_000),
    ];
    expect(suggestPayment(accounts, 30_000)).toEqual([
      { accountId: "wants", amountCents: 30_000 },
    ]);
    expect(suggestPayment(accounts, 45_001)).toEqual([
      { accountId: "wants", amountCents: 30_000 },
      { accountId: "daily", amountCents: 15_001 },
    ]);
  });

  it("uses one account when one is enough", () => {
    const accounts = [
      account("small", "discretionary", 5_000),
      account("large", "discretionary", 90_000),
    ];
    expect(suggestPayment(accounts, 60_000)).toEqual([
      { accountId: "large", amountCents: 60_000 },
    ]);
  });

  it("leaves floors, savings, bills and overdrawn accounts alone", () => {
    const accounts = [
      account("wants", "discretionary", 20_000, 15_000),
      account("breached", "discretionary", 4_000, 10_000),
      account("overdrawn", "daily_expense", -3_000),
      account("savings", "emergency_savings", 900_000),
      account("goal", "goal_reserve", 900_000),
      account("bills", "bills", 900_000),
      account("payroll", "payroll_source", 900_000),
    ];
    expect(suggestPayment(accounts, 50_000)).toEqual([
      { accountId: "wants", amountCents: 5_000 },
    ]);
    expect(suggestPayment([], 50_000)).toEqual([]);
  });

  it("never exceeds the price or crosses a floor, whatever the balances", () => {
    const random = seededRandom(7);
    const roles: AccountRole[] = ["discretionary", "daily_expense", "bills"];
    for (let round = 0; round < 300; round++) {
      const accounts = Array.from({ length: 5 }, (_, i) =>
        account(
          `a${i}`,
          roles[Math.floor(random() * roles.length)],
          Math.floor(random() * 200_000) - 40_000,
          Math.floor(random() * 50_000)
        )
      );
      const price = 1 + Math.floor(random() * 400_000);
      const splits = suggestPayment(accounts, price);
      const free = accounts
        .filter((a) => a.role !== "bills")
        .reduce(
          (total, a) =>
            total + Math.max(0, a.balanceCents - (a.floorCents ?? 0)),
          0
        );
      expect(sum(splits)).toBe(Math.min(price, free));
      for (const { accountId, amountCents } of splits) {
        const source = accounts.find((a) => a.id === accountId)!;
        expect(amountCents).toBeGreaterThan(0);
        expect(getOutflowRisk(source, amountCents)).toBe("none");
      }
    }
  });
});

describe("split rows", () => {
  it("tracks what is left and what one row needs to finish the split", () => {
    const rows = [createRow("a", 33_333), createRow("b", 10_000)];
    expect(getRemainingCents(rows, 100_000)).toBe(56_667);
    expect(getRestForRow(rows, rows[1].key, 100_000)).toBe(66_667);
    expect(getRemainingCents(rows, 40_000)).toBe(-3_333);
    expect(getRestForRow(rows, rows[1].key, 30_000)).toBe(0);
  });

  it("accepts a split only when it adds up to the centavo", () => {
    const rows = [
      { key: "1", accountId: "a", amount: "1,000.10" },
      { key: "2", accountId: "b", amount: "0.23" },
    ];
    expect(checkSplits(rows, 100_033)).toEqual({
      splits: [
        { accountId: "a", amountCents: 100_010 },
        { accountId: "b", amountCents: 23 },
      ],
      errors: {},
    });
    expect(checkSplits(rows, 100_034).errors).toHaveProperty("splits");
  });

  it("points at the row that is wrong", () => {
    const { errors } = checkSplits(
      [
        { key: "1", accountId: "a", amount: "500" },
        { key: "2", accountId: "a", amount: "500" },
        { key: "3", accountId: "", amount: "-5" },
        { key: "4", accountId: "b", amount: "abc" },
      ],
      100_000
    );
    expect(Object.keys(errors).sort()).toEqual([
      "2.account",
      "3.account",
      "3.amount",
      "4.amount",
    ]);
  });
});

describe("describeOutflow", () => {
  const wants = account("Wants", "discretionary", 10_000, 4_000);

  it("warns about overdrawing, floors and savings", () => {
    expect(describeOutflow(wants, { outCents: 6_000 }, money)).toBeNull();
    expect(describeOutflow(wants, { outCents: 6_001 }, money)).toContain(
      "below its P4000 floor"
    );
    expect(describeOutflow(wants, { outCents: 10_001 }, money)).toContain(
      "overdraws"
    );
    const savings = account("Savings", "emergency_savings", 90_000);
    expect(describeOutflow(savings, { outCents: 1 }, money)).toContain(
      "set aside"
    );
  });

  it("counts money that arrives in the same step", () => {
    expect(
      describeOutflow(wants, { outCents: 16_000, inCents: 10_000 }, money)
    ).toBeNull();
    expect(
      describeOutflow(wants, { outCents: 16_001, inCents: 10_000 }, money)
    ).toContain("floor");
    expect(
      describeOutflow(wants, { outCents: 0, inCents: 1 }, money)
    ).toBeNull();
  });
});
