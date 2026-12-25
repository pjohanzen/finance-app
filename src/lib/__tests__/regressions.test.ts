/** One test per defect found in review, so none of them can come back quietly. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/assistant/route";
import { getCashSummary } from "@/lib/accounts";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { getBillStatus } from "@/lib/bills";
import { parsePayoutFromEmail } from "@/lib/emailParser";
import { generateGoogleAppsScript } from "@/lib/gasGenerator";
import { findBalanceDrift } from "@/lib/ledger";
import { exportLedgerCsv, planLedgerImport } from "@/lib/ledgerCsv";
import * as ops from "@/lib/stateOps";
import {
  loadStateFromStorage,
  PRE_MIGRATION_KEY,
  STORAGE_KEY,
  validateAndMigrateState,
} from "@/lib/storage";
import {
  ACCOUNT_ROLE_META,
  AccountRole,
  createEmptyState,
  DEFAULT_EMAIL_REGEX,
  FinanceState,
} from "@/types/finance";
import {
  balanceOf,
  errorOf,
  getActiveCash,
  scriptMailbox,
  seededRandom,
  threeBankState,
  twoAccountState,
  unwrap,
} from "./helpers";

const V1_REGEX =
  "(?:you received|amount received|credited|deposit(?:ed)?|payout(?: of)?|paid(?: you)?)[^0-9]{0,24}([0-9]{1,3}(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?|[0-9]+(?:\\.[0-9]{1,2})?)";

const v1 = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  accounts: [
    { id: "a", name: "Pay", parentId: null, role: "payroll_source", balanceCents: 170_000 },
    { id: "b", name: "Fund", parentId: null, role: "emergency_savings", balanceCents: 0 },
  ],
  paySchedule: { cutoffs: [{ id: "c", label: "1st", dayOfMonth: 1 }], delayBufferDays: 1 },
  allocationRules: [],
  bills: [],
  transactions: [
    { id: "t0", type: "income", amountCents: 100_000, date: "2026-12-01", accountId: "a", category: "Payroll", note: "", createdAt: "2026-12-01T01:00:00.000Z" },
    { id: "t1", type: "income", amountCents: 70_000, date: "2026-12-02", accountId: "a", category: "Pending Inflow Received", note: "Received from Client", createdAt: "2026-12-02T01:02:03.456Z" },
  ],
  plannedPurchases: [],
  pendingInflows: [
    { id: "i", source: "Client", amountCents: 70_000, status: "RECEIVED", receivedAt: "2026-12-02T01:02:03.456Z", createdAt: "2026-12-01T00:00:00.000Z" },
  ],
  settings: {},
  ...over,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("reading a payout from an email", () => {
  it.each([
    ["You received PHP 25403.86", 2_540_386],
    ["Amount received: 25000", 2_500_000],
    ["You received PHP 25,403.86", 2_540_386],
    ["Your deposit of ₱1,250,000 is in", 125_000_000],
    ["You received 950", 95_000],
  ])("%s", (email, cents) => {
    expect(parsePayoutFromEmail(email, DEFAULT_EMAIL_REGEX).amountCents).toBe(cents);
  });

  it("replaces the faulty default saved by older versions, and keeps a custom one", () => {
    const stored = (emailRegexPattern: string) =>
      validateAndMigrateState(v1({ settings: { emailRegexPattern } })).settings
        .emailRegexPattern;
    expect(stored(V1_REGEX)).toBe(DEFAULT_EMAIL_REGEX);
    expect(stored("net pay ([0-9]+)")).toBe("net pay ([0-9]+)");
    const v2 = { ...createEmptyState() };
    v2.settings = { ...v2.settings, emailRegexPattern: V1_REGEX };
    expect(validateAndMigrateState(v2).settings.emailRegexPattern).toBe(
      DEFAULT_EMAIL_REGEX
    );
  });
});

describe("the generated email script", () => {
  const mailbox = (state: FinanceState, subject: string, body: string) =>
    scriptMailbox(generateGoogleAppsScript(state)).run({ subject, body });

  it("never answers its own notification", () => {
    const { state } = threeBankState();
    const [first] = mailbox(state, "Payslip", "You received PHP 25403.86");
    expect(first.subject).toContain("₱25,403.86");
    expect(mailbox(state, first.subject, first.body)).toEqual([]);
    expect(generateGoogleAppsScript(state)).toContain('-subject:\\"[Payday Router]\\"');
  });

  it("reads the same amounts the app does when the pattern does not match", () => {
    const { state } = threeBankState();
    const body = "Salary: PHP 25,000.00";
    expect(parsePayoutFromEmail(body, DEFAULT_EMAIL_REGEX).amountCents).toBe(2_500_000);
    expect(mailbox(state, "Payslip", body)[0].subject).toContain("₱25,000.00");
  });

  it.each([
    ["Your payout for Dec 24: PHP 21,250.00", 2_125_000],
    ["Your payout for Dec 24, 2026: PHP 21,250.00", 2_125_000],
    ["Payout of 21,250.75 PHP. Fee PHP 15.00", 2_125_075],
    ["You received 21,250.00 on Dec 24. Fee PHP 15.00", 2_125_000],
    ["Credited: ₱21250", 2_125_000],
  ])("reads the amount, not the date or the fee: %s", (body, cents) => {
    const { state } = threeBankState();
    expect(parsePayoutFromEmail(body, DEFAULT_EMAIL_REGEX).amountCents).toBe(cents);
    const formatted = (cents / 100).toLocaleString("en", { minimumFractionDigits: 2 });
    expect(mailbox(state, "Payslip", body)[0].subject).toContain(`₱${formatted} `);
  });

  it("does not list a transfer into the account the pay lands in", () => {
    const setup = threeBankState();
    const state = {
      ...setup.state,
      paySchedule: {
        ...setup.state.paySchedule,
        payrollAccountId: setup.byName("Emergency Fund").id,
      },
    };
    const [mail] = mailbox(state, "Payslip", "You received PHP 25,000.00");
    expect(mail.body).toContain("Emergency Fund: ₱3,000.00 (already there");
  });
});

describe("undoing an inflow received in version 1", () => {
  it("takes its income back out, so receiving it again counts once", () => {
    const state = validateAndMigrateState(v1());
    const undone = unwrap(ops.undoReceivedInflow(state, "i")).state;
    expect(balanceOf(undone, "a")).toBe(100_000);
    const again = unwrap(
      ops.receivePendingInflow(undone, {
        id: "i",
        receivedCents: 70_000,
        splits: [{ accountId: "a", amountCents: 70_000 }],
      })
    ).state;
    expect(balanceOf(again, "a")).toBe(170_000);
  });

  it("refuses when its income cannot be found", () => {
    const raw = v1();
    raw.pendingInflows[0].receivedAt = "2026-12-05T00:00:00.000Z";
    const state = validateAndMigrateState(raw);
    expect(errorOf(ops.undoReceivedInflow(state, "i"))).toMatch(/Ledger/);
  });
});

describe("loading when storage is nearly full", () => {
  function fullStorage(entries: Record<string, string>, quota: number) {
    const store = new Map(Object.entries(entries));
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          const others = [...store].filter(([key]) => key !== k);
          const used = others.reduce((sum, [, value]) => sum + value.length, 0);
          if (used + v.length > quota) throw new Error("QuotaExceededError");
          store.set(k, v);
        },
        removeItem: (k: string) => void store.delete(k),
      },
    });
    return store;
  }

  it("still upgrades when the safety copy does not fit", () => {
    const raw = JSON.stringify(v1());
    const store = fullStorage({ [STORAGE_KEY]: raw }, raw.length * 1.5);
    const loaded = loadStateFromStorage();
    expect(loaded.recovery).toBeNull();
    expect(loaded.state.accounts).toHaveLength(2);
    expect(store.get(STORAGE_KEY)).toBe(raw);
    expect(store.has(PRE_MIGRATION_KEY)).toBe(false);
  });

  it("says so when unreadable data could not be set aside", () => {
    fullStorage({ [STORAGE_KEY]: "{broken" }, 10);
    expect(loadStateFromStorage().recovery).toMatchObject({ stored: false });
    fullStorage({ [STORAGE_KEY]: "{broken" }, 100);
    expect(loadStateFromStorage().recovery).toMatchObject({ stored: true });
  });

  it("asks for a save only when the loaded data differs from what is stored", () => {
    fullStorage({}, 1e6);
    expect(loadStateFromStorage().needsSave).toBe(false);
    fullStorage({ [STORAGE_KEY]: JSON.stringify(createEmptyState()) }, 1e6);
    expect(loadStateFromStorage().needsSave).toBe(false);
    fullStorage({ [STORAGE_KEY]: JSON.stringify(v1()) }, 1e6);
    expect(loadStateFromStorage().needsSave).toBe(true);
  });
});

describe("archived accounts", () => {
  const archivedAfterTransfer = () => {
    const { state, alpha, beta } = twoAccountState(100_000, 50_000);
    const moved = unwrap(
      ops.addTransactions(state, [
        { type: "transfer", amountCents: 50_000, date: "2026-12-01", accountId: beta, toAccountId: alpha, category: "", note: "" },
      ])
    );
    const archived = unwrap(ops.setAccountArchived(moved.state, beta, true)).state;
    return { state: archived, alpha, beta, tx: moved.value[0] };
  };

  it("cannot receive money back through a deleted, edited, or undone entry", () => {
    const { state, alpha, tx } = archivedAfterTransfer();
    expect(getActiveCash(state)).toBe(150_000);
    expect(errorOf(ops.deleteTransactions(state, [tx.id]))).toMatch(/Beta is archived/);
    expect(
      errorOf(ops.updateTransaction(state, tx.id, { type: "income" } as never))
    ).not.toBeNull();

    const bought = unwrap(
      ops.addPlannedPurchase(twoAccountState(0, 50_000).state, { name: "Desk", amountCents: 50_000 })
    );
    const payer = bought.state.accounts[1].id;
    const paid = unwrap(
      ops.buyPlannedPurchase(bought.state, { id: bought.value.id, payments: [{ accountId: payer, amountCents: 50_000 }] })
    ).state;
    const closed = unwrap(ops.setAccountArchived(paid, payer, true)).state;
    expect(errorOf(ops.undoPlannedPurchase(closed, bought.value.id))).toMatch(/archived/);
    expect(alpha).toBeTruthy();
  });

  it("accept the change once the account is back, and still allow text edits", () => {
    const { state, beta, tx } = archivedAfterTransfer();
    expect(ops.updateTransaction(state, tx.id, { note: "Moved" }).ok).toBe(true);
    const back = unwrap(ops.setAccountArchived(state, beta, false)).state;
    const removed = unwrap(ops.deleteTransactions(back, [tx.id])).state;
    expect(getActiveCash(removed)).toBe(150_000);
    expect(balanceOf(removed, beta)).toBe(50_000);
  });

  it("cannot get money from a restored entry", () => {
    const { state, alpha, beta } = twoAccountState(100_000, 0);
    const added = unwrap(
      ops.addTransactions(state, [
        { type: "transfer", amountCents: 10_000, date: "2026-12-01", accountId: alpha, toAccountId: beta, category: "", note: "" },
      ])
    );
    const removed = unwrap(ops.deleteTransactions(added.state, [added.value[0].id]));
    const archived = unwrap(ops.setAccountArchived(removed.state, beta, true)).state;
    expect(errorOf(ops.restoreTransactions(archived, removed.value))).toMatch(/archived/);
  });
});

describe("upgrading version 1 data", () => {
  it.each(["2026-02-30", "20266-12-24", "", "soon"])(
    "repairs an entry dated %j instead of refusing the whole workspace",
    (date) => {
      const raw = v1();
      raw.transactions[0].date = date;
      const state = validateAndMigrateState(raw);
      expect(state.transactions[0].date).toBe("2026-12-01");
      expect(findBalanceDrift(state.accounts, state.transactions)).toEqual([]);
    }
  );

  it("still refuses a bad date in a version 2 file", () => {
    const state = validateAndMigrateState(v1());
    const broken = {
      ...state,
      transactions: [{ ...state.transactions[0], date: "2026-02-30" }],
    };
    expect(() => validateAndMigrateState(broken)).toThrow(/valid date/);
  });

  it("gives every rule its own place, so undoing a deletion keeps the split", () => {
    const state = validateAndMigrateState(
      v1({
        allocationRules: ["a", "b"].map((id) => ({
          id: `r${id}`, cutoffId: "all", targetAccountId: id, mode: "fixed", amountCents: 60_000, enabled: true,
        })),
      })
    );
    const split = (s: FinanceState) =>
      calculateCutoffAllocation({
        payoutCents: 80_000, cutoffId: "c", bills: s.bills, rules: s.allocationRules, accounts: s.accounts,
      })
        .lines.map((l) => [l.targetAccountId, l.allocatedCents])
        .sort();
    expect(split(state)).toEqual([["a", 60_000], ["b", 20_000]]);
    const { id: _id, ...rest } = state.allocationRules[0];
    void _id;
    const undone = unwrap(
      ops.addAllocationRules(
        { ...state, allocationRules: state.allocationRules.slice(1) },
        [rest]
      )
    ).state;
    expect(split(undone)).toEqual(split(state));
  });

  it("lifts a stash inside a stash to its bank, so it still shows", () => {
    const state = validateAndMigrateState(
      v1({
        accounts: [
          { id: "bank", name: "Bank", parentId: null, role: "bills", balanceCents: 0 },
          { id: "a", name: "Stash", parentId: "bank", role: "bills", balanceCents: 170_000 },
          { id: "deep", name: "Deep", parentId: "a", role: "bills", balanceCents: 5 },
          { id: "loop", name: "Loop", parentId: "loop", role: "bills", balanceCents: 5 },
        ],
      })
    );
    expect(state.accounts.map((a) => a.parentId)).toEqual([null, "bank", "bank", null]);
  });
});

describe("payday runs and bills", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9), toFake: ["Date"] });
  });

  const start = (dueDay = 16) => {
    const setup = threeBankState();
    const cutoff = setup.state.paySchedule.cutoffs.find((c) => c.dayOfMonth === 16)!;
    const withBill = unwrap(
      ops.addBill(setup.state, {
        name: "Internet", amountCents: 200_000, cutoffId: cutoff.id, dueDay, isInstallment: false, active: true,
      })
    );
    const input = {
      cutoffId: cutoff.id,
      payoutCents: 2_540_386,
      payoutDate: "2026-12-16",
      sourceAccountId: setup.byName("Payroll Landing").id,
      billsAccountId: setup.byName("Bills").id,
    };
    const started = unwrap(ops.startPaydayRun(withBill.state, input));
    return {
      state: started.state,
      run: started.value,
      bill: withBill.value,
      billsId: setup.byName("Bills").id,
      key: `bill:${withBill.value.id}`,
      input,
    };
  };

  it("discarding a payday keeps a payment that was made from Bills", () => {
    const { state, run, bill, billsId, key } = start();
    const logged = unwrap(
      ops.confirmPaydayItems(state, run.id, run.items.filter((i) => i.kind === "transfer").map((i) => i.key))
    ).state;
    const before = balanceOf(logged, billsId);
    const paid = unwrap(ops.payBill(logged, { billId: bill.id, accountId: billsId })).state;
    // Neither a reload nor a trip through CSV may lose the mark.
    const blank = { ...paid, transactions: [] };
    const plan = planLedgerImport(
      exportLedgerCsv(paid.transactions, paid.accounts),
      blank
    );
    expect(plan.ok && plan.value.toAdd.map((t) => t.paidSeparately)).toEqual(
      paid.transactions.map((t) => t.paidSeparately)
    );
    const reloaded = validateAndMigrateState(JSON.parse(JSON.stringify(paid)));
    const discarded = unwrap(ops.discardPaydayRun(reloaded, run.id));
    expect(balanceOf(discarded.state, billsId)).toBe(before - 200_000 - before);
    expect(discarded.state.transactions).toHaveLength(1);
    expect(discarded.state.transactions[0]).toMatchObject({ billId: bill.id });
    expect(discarded.state.transactions[0].paydayRunId).toBeUndefined();
    expect(discarded.value.some((t) => t.billId === bill.id)).toBe(false);
    expect(key).toContain(bill.id);
  });

  it("discarding still removes a bill that was ticked on the checklist", () => {
    const { state, run, billsId, key } = start();
    const ticked = unwrap(ops.confirmPaydayItems(state, run.id, [key])).state;
    const discarded = unwrap(ops.discardPaydayRun(ticked, run.id)).state;
    expect(discarded.transactions).toEqual([]);
    expect(balanceOf(discarded, billsId)).toBe(0);
  });

  it("a due day changed during a payday does not let the bill be paid twice", () => {
    const { state, run, bill, billsId, key } = start();
    const moved = unwrap(ops.updateBill(state, bill.id, { dueDay: 20 })).state;
    const paid = unwrap(ops.payBill(moved, { billId: bill.id, accountId: billsId })).state;
    expect(ops.getConfirmedItems(run, paid.transactions).has(key)).toBe(true);
    const again = unwrap(ops.confirmPaydayItems(paid, run.id, [key]));
    expect(again.value).toEqual([]);
  });

  it("dates a bill on the day it is ticked, and transfers on payday", () => {
    const { state, run, key } = start();
    vi.setSystemTime(new Date(2026, 11, 20, 9));
    const logged = unwrap(ops.confirmPaydayItems(state, run.id, ["income", key])).value;
    expect(logged.map((t) => [t.type, t.date])).toEqual([
      ["income", "2026-12-16"],
      ["bill_paid", "2026-12-20"],
    ]);
  });

  it("a finished payday can be reopened, one at a time", () => {
    const { state, run, bill, billsId, key, input } = start();
    const finished = unwrap(ops.closePaydayRun(state, run.id)).state;
    const reopened = unwrap(ops.reopenPaydayRun(finished, run.id)).state;
    expect(reopened).toEqual(state);

    const another = unwrap(ops.startPaydayRun(finished, input)).state;
    expect(errorOf(ops.reopenPaydayRun(another, run.id))).toMatch(/in progress/);

    // Paid from Bills while the checklist was closed: ticking it must not pay again.
    const paid = unwrap(ops.payBill(finished, { billId: bill.id, accountId: billsId })).state;
    const back = unwrap(ops.reopenPaydayRun(paid, run.id)).state;
    expect(errorOf(ops.confirmPaydayItems(back, run.id, [key]))).toMatch(/already paid/);
  });

  it("keeps showing the oldest unpaid month", () => {
    const { state, bill } = start();
    const on = (y: number, m: number, d: number, s = state) =>
      getBillStatus(s.bills.find((b) => b.id === bill.id)!, {
        transactions: s.transactions,
        cutoffs: s.paySchedule.cutoffs,
        today: new Date(y, m, d),
      });
    expect(on(2027, 2, 2)).toMatchObject({ state: "overdue", nextDueDate: "2026-12-16" });
    expect(on(2029, 2, 2).nextDueDate).toBe("2026-12-16");

    // Settled elsewhere: skip it without logging a payment.
    vi.setSystemTime(new Date(2027, 2, 2, 9));
    const skipped = unwrap(ops.skipBillPeriod(state, bill.id));
    expect(skipped.state.transactions).toEqual([]);
    expect(on(2027, 2, 2, skipped.state).nextDueDate).toBe("2027-01-16");
    const reloaded = validateAndMigrateState(JSON.parse(JSON.stringify(skipped.state)));
    expect(on(2027, 2, 2, reloaded).nextDueDate).toBe("2027-01-16");
    const undone = unwrap(
      ops.updateBill(skipped.state, bill.id, { settledThrough: skipped.value.previous })
    ).state;
    expect(on(2027, 2, 2, undone).nextDueDate).toBe("2026-12-16");
  });
});

describe("assistant requests from another website", () => {
  const send = (headers: Record<string, string>) =>
    POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers,
        body: "{}",
      })
    ).then((r) => r.status);

  it("are refused, however they are labelled", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("ASSISTANT_ACCESS_CODE", "");
    expect(await send({ "Content-Type": "text/plain; x=application/json" })).toBe(415);
    expect(await send({ "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" })).toBe(403);
    expect(await send({ "Content-Type": "application/json; charset=utf-8", "Sec-Fetch-Site": "same-origin" })).toBe(400);
  });
});

describe("the parts of total cash", () => {
  it("always add up to it, and none hides an overdrawn account", () => {
    const random = seededRandom(7);
    const roles = Object.keys(ACCOUNT_ROLE_META) as AccountRole[];
    for (let i = 0; i < 500; i += 1) {
      const { state } = unwrap(
        ops.addAccounts(
          createEmptyState(),
          Array.from({ length: 1 + Math.floor(random() * 6) }, (_, n) => ({
            name: `A${n}`,
            role: roles[Math.floor(random() * roles.length)],
            balanceCents: Math.floor(random() * 200_000) - 60_000,
            floorCents: random() < 0.4 ? Math.floor(random() * 90_000) : null,
          }))
        )
      );
      const c = getCashSummary(state.accounts);
      expect(
        c.unlockedCents + c.protectedCents + c.heldCents - c.overdrawnCents
      ).toBe(c.activeCents);
      for (const part of Object.values(c).slice(1)) {
        expect(part).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("shows an overdrawn daily account as such, not as less bill money", () => {
    const { state } = unwrap(
      ops.addAccounts(createEmptyState(), [
        { name: "Daily", role: "daily_expense", balanceCents: -30_000 },
        { name: "Bills", role: "bills", balanceCents: 50_000 },
      ])
    );
    expect(getCashSummary(state.accounts)).toEqual({
      activeCents: 20_000,
      protectedCents: 0,
      unlockedCents: 0,
      heldCents: 50_000,
      overdrawnCents: 30_000,
    });
  });
});

describe("importing a payment for an installment that is already used up", () => {
  it("does not add a month when the import is undone", () => {
    const { state, alpha } = twoAccountState();
    const dated = unwrap(ops.addCutoffs(state, [{ label: "1st", dayOfMonth: 1 }]));
    const billed = unwrap(
      ops.addBill(dated.state, {
        name: "Laptop", amountCents: 1_000, cutoffId: dated.value[0].id, isInstallment: true, remainingMonths: 1, active: true,
      })
    );
    const paid = unwrap(ops.payBill(billed.state, { billId: billed.value.id, accountId: alpha }));
    const other = { ...paid.value, id: "tx_other" };
    const imported = unwrap(ops.importTransactions(paid.state, [other]));
    expect(imported.state.bills[0].remainingMonths).toBe(0);
    const undone = unwrap(ops.deleteTransactions(imported.state, ["tx_other"])).state;
    expect(undone.bills[0].remainingMonths).toBe(0);
  });
});

describe("undo puts an item back exactly as it was", () => {
  const at = (day: number) => vi.setSystemTime(new Date(2026, 11, day, 9));
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("keeps a bill in its place after an edit or a delete", () => {
    at(1);
    let { state } = twoAccountState();
    const dated = unwrap(ops.addCutoffs(state, [{ label: "1st", dayOfMonth: 1 }]));
    state = dated.state;
    for (const [i, name] of ["Rent", "Internet", "Water"].entries()) {
      at(2 + i);
      state = unwrap(
        ops.addBill(state, { name, amountCents: 1_000, cutoffId: dated.value[0].id, isInstallment: false, active: true })
      ).state;
    }
    const [, internet] = state.bills;
    const edited = unwrap(ops.updateBill(state, internet.id, { name: "Fiber", category: "Home" })).state;
    expect(unwrap(ops.restoreBill(edited, internet)).state).toEqual(state);
    const deleted = unwrap(ops.deleteBill(state, internet.id)).state;
    expect(unwrap(ops.restoreBill(deleted, internet)).state).toEqual(state);
  });

  it("keeps a planned item and an inflow in their place after a delete", () => {
    let { state } = twoAccountState();
    for (const [i, name] of ["Desk", "Lamp", "Chair"].entries()) {
      at(1 + i);
      state = unwrap(ops.addPlannedPurchase(state, { name, amountCents: 1_000 })).state;
      state = unwrap(ops.addPendingInflow(state, { source: name, amountCents: 1_000 })).state;
    }
    const lamp = state.plannedPurchases[1];
    const inflow = state.pendingInflows[1];
    const without = {
      ...state,
      plannedPurchases: state.plannedPurchases.filter((p) => p !== lamp),
      pendingInflows: state.pendingInflows.filter((p) => p !== inflow),
    };
    const back = unwrap(ops.restorePlannedPurchase(without, lamp)).state;
    expect(unwrap(ops.restorePendingInflow(back, inflow)).state).toEqual(state);
  });

  it("returns a waiting purchase and a planned inflow to that status, also after a reload", () => {
    at(1);
    const { state: empty, alpha } = twoAccountState();
    const item = unwrap(ops.addPlannedPurchase(empty, { name: "Desk", amountCents: 1_000, status: "WAITING" }));
    const inflow = unwrap(ops.addPendingInflow(item.state, { source: "Ana", amountCents: 1_000, status: "PLANNED" }));
    const paid = [{ accountId: alpha, amountCents: 1_000 }];
    let state = unwrap(ops.buyPlannedPurchase(inflow.state, { id: item.value.id, payments: paid })).state;
    state = unwrap(ops.receivePendingInflow(state, { id: inflow.value.id, receivedCents: 1_000, splits: paid })).state;
    state = validateAndMigrateState(JSON.parse(JSON.stringify(state)));
    state = unwrap(ops.undoPlannedPurchase(state, item.value.id)).state;
    // A second Undo, from the toast and then the list, changes nothing.
    state = unwrap(ops.undoPlannedPurchase(state, item.value.id)).state;
    state = unwrap(ops.undoReceivedInflow(state, inflow.value.id)).state;
    expect(state.plannedPurchases).toEqual([item.value]);
    expect(state.pendingInflows).toEqual([inflow.value]);
  });
});

describe("undoing a bill edit", () => {
  function withBill() {
    const { state } = threeBankState();
    const added = unwrap(
      ops.addBill(state, {
        name: "Laptop",
        amountCents: 100_000,
        cutoffId: state.paySchedule.cutoffs[0].id,
        isInstallment: true,
        remainingMonths: 4,
        active: true,
      })
    );
    return { state: added.state, bill: added.value };
  }

  it("keeps what happened to the bill since the edit", () => {
    const { state, bill } = withBill();
    const edit = unwrap(ops.updateBill(state, bill.id, { notes: "New plan" }));
    const later = {
      ...edit.state,
      bills: [{ ...edit.value, active: false, remainingMonths: 5 }],
    };
    const undone = unwrap(ops.undoBillEdit(later, bill, edit.value)).state.bills[0];
    expect(undone.notes).toBeUndefined();
    expect(undone).toMatchObject({ active: false, remainingMonths: 5 });
  });

  it("refuses when the bill is gone", () => {
    const { state, bill } = withBill();
    const gone = unwrap(ops.deleteBill(state, bill.id)).state;
    expect(errorOf(ops.undoBillEdit(gone, bill, bill))).toMatch(/no longer exists/);
  });
});

describe("a backup with damaged bill dates", () => {
  it.each(["0001-01-01", "-271821-04-20T00:00:00.000Z", "9999-12-31"])(
    "loads and finds due dates quickly with %s",
    (date) => {
      const state = validateAndMigrateState(
        v1({
          bills: [
            { id: "x", name: "Rent", amountCents: 100, dueDay: 5, createdAt: date, settledThrough: date },
          ],
        })
      );
      const started = performance.now();
      const status = getBillStatus(state.bills[0], {
        transactions: state.transactions,
        cutoffs: state.paySchedule.cutoffs,
        today: new Date(2026, 11, 25),
      });
      expect(status).toBeDefined();
      expect(performance.now() - started).toBeLessThan(200);
      expect(state.bills[0].settledThrough).toBeUndefined();
    }
  );
});
