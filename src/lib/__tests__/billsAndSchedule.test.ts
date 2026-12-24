import { describe, expect, it } from "vitest";
import {
  getAnnualBillsTotal,
  getBillStatus,
  getCutoffBillsTotal,
} from "@/lib/bills";
import {
  calculateBurnRate,
  calculateDailyPace,
  getLastPayDate,
} from "@/lib/paySchedule";
import { Bill, PaySchedule, Transaction } from "@/types/finance";

const schedule: PaySchedule = {
  cutoffs: [
    { id: "c1", label: "1st", dayOfMonth: 1 },
    { id: "c16", label: "16th", dayOfMonth: 16 },
  ],
  delayBufferDays: 1,
};

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: "b",
  name: "Bill",
  amountCents: 10_000,
  cutoffId: "c1",
  isInstallment: false,
  active: true,
  createdAt: "2026-01-01T00:00:00",
  ...over,
});

const payment = (billPeriod: string | null, date = "2026-03-01"): Transaction => ({
  id: `t${billPeriod}`,
  type: "bill_paid",
  amountCents: 10_000,
  date,
  accountId: "a",
  billId: "b",
  billPeriod,
  category: "",
  note: "",
  createdAt: date,
});

const status = (b: Bill, today: Date, transactions: Transaction[] = []) =>
  getBillStatus(b, { transactions, cutoffs: schedule.cutoffs, today });

describe("bill totals", () => {
  const bills = [
    bill({ id: "1", amountCents: 100 }),
    bill({ id: "2", amountCents: 200, cutoffId: "c16" }),
    bill({ id: "3", amountCents: 400, active: false }),
    bill({ id: "4", amountCents: 800, isInstallment: true, remainingMonths: 0 }),
    bill({ id: "5", amountCents: 1600, frequency: "annual", dueMonth: 5, dueDay: 2 }),
  ];
  it("splits by cutoff and leaves out paused, finished, and annual bills", () => {
    expect(getCutoffBillsTotal(bills, "c1")).toBe(100);
    expect(getCutoffBillsTotal(bills, "c16")).toBe(200);
    expect(getAnnualBillsTotal(bills)).toBe(1600);
  });
});

describe("bill due status", () => {
  it("clamps a day-31 bill to the end of February, leap years included", () => {
    const b = bill({ dueDay: 31 });
    const paidJan = [payment("2026-01-31")];
    expect(status(b, new Date(2026, 1, 10), paidJan).nextDueDate).toBe("2026-02-28");
    expect(
      status(
        bill({ dueDay: 31, createdAt: "2028-01-01T00:00:00" }),
        new Date(2028, 1, 10),
        [payment("2028-01-31")]
      ).nextDueDate
    ).toBe("2028-02-29");
  });

  it("moves from upcoming to due soon to overdue, then to next month once paid", () => {
    const b = bill({ dueDay: 15 });
    const paidFeb = [payment("2026-01-15"), payment("2026-02-15")];
    expect(status(b, new Date(2026, 2, 1), paidFeb).state).toBe("upcoming");
    expect(status(b, new Date(2026, 2, 12), paidFeb).state).toBe("due_soon");
    expect(status(b, new Date(2026, 2, 16), paidFeb)).toMatchObject({
      state: "overdue",
      daysUntilDue: -1,
    });
    expect(
      status(b, new Date(2026, 2, 16), [...paidFeb, payment("2026-03-15")])
        .nextDueDate
    ).toBe("2026-04-15");
  });

  it("counts a payment made in December toward the January bill it was for", () => {
    const b = bill({ dueDay: 1, createdAt: "2026-12-20T00:00:00" });
    expect(
      status(b, new Date(2026, 11, 31), [payment("2027-01-01", "2026-12-31")])
        .nextDueDate
    ).toBe("2027-02-01");
  });

  it("does not call a bill overdue for dates before it was added", () => {
    const b = bill({ dueDay: 5, createdAt: "2026-12-24T10:00:00" });
    expect(status(b, new Date(2026, 11, 24))).toMatchObject({
      state: "upcoming",
      nextDueDate: "2027-01-05",
    });
  });

  it("stays paid when the due day is edited afterwards", () => {
    const b = bill({ dueDay: 20, createdAt: "2026-02-01T00:00:00" });
    expect(
      status(b, new Date(2026, 2, 10), [
        payment("2026-02-15"),
        payment("2026-03-15"),
      ]).nextDueDate
    ).toBe("2026-04-20");
  });

  it("gives annual renewals a 30-day notice", () => {
    const b = bill({
      frequency: "annual",
      cutoffId: "",
      dueMonth: 1,
      dueDay: 20,
      createdAt: "2026-06-01T00:00:00",
    });
    expect(status(b, new Date(2026, 11, 24))).toMatchObject({
      state: "due_soon",
      nextDueDate: "2027-01-20",
      daysUntilDue: 27,
    });
  });
});

describe("burn rate", () => {
  it("averages daily spending since the last cutoff and predicts the run-out day", () => {
    const today = new Date(2026, 11, 20);
    expect(getLastPayDate(schedule, today)).toEqual(new Date(2026, 11, 16));
    const spend = (date: string, amountCents: number, accountId = "daily") =>
      ({
        ...payment(null, date),
        id: date + accountId,
        type: "expense",
        billId: null,
        accountId,
        amountCents,
      }) as Transaction;
    const rate = calculateBurnRate({
      transactions: [
        spend("2026-12-15", 999_999),
        spend("2026-12-16", 30_000),
        spend("2026-12-20", 20_000),
        spend("2026-12-18", 777_777, "other"),
      ],
      dailyAccountIds: ["daily"],
      schedule,
      pace: calculateDailyPace(50_000, schedule, today),
      referenceDate: today,
    });
    expect(rate).toMatchObject({
      daysElapsed: 5,
      spentCents: 50_000,
      averagePerDayCents: 10_000,
      runsOutOn: new Date(2026, 11, 25),
      runsOutBeforePay: true,
    });
  });
});
