import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCashSummary, getFloorStatus, getOutflowRisk } from "@/lib/accounts";
import { findBalanceDrift, getFlowTotals, toLedgerEntries } from "@/lib/ledger";
import * as ops from "@/lib/stateOps";
import { FinanceState } from "@/types/finance";
import {
  balanceOf,
  errorOf,
  seededRandom,
  threeBankState,
  twoAccountState,
  unwrap,
} from "./helpers";

const DATE = "2026-12-16";

describe("internal transfers", () => {
  it("cancel out: total cash is unchanged and the paired entries sum to zero", () => {
    const { state, alpha, beta } = twoAccountState();
    const { state: after, value } = unwrap(
      ops.addTransactions(state, [
        {
          type: "transfer",
          amountCents: 12_345,
          date: DATE,
          accountId: alpha,
          toAccountId: beta,
          category: "Transfer",
          note: "",
        },
      ])
    );
    expect(balanceOf(after, alpha)).toBe(87_655);
    expect(balanceOf(after, beta)).toBe(62_345);
    expect(getCashSummary(after.accounts).activeCents).toBe(150_000);

    const entries = toLedgerEntries(value);
    expect(entries.map((e) => e.direction)).toEqual(["debit", "credit"]);
    expect(entries.reduce((s, e) => s + e.signedCents, 0)).toBe(0);
    expect(getFlowTotals(value)).toEqual({
      inCents: 0,
      outCents: 0,
      transferredCents: 12_345,
      adjustedCents: 0,
    });
  });

  it("refuses a transfer to the same account and an unknown account", () => {
    const { state, alpha } = twoAccountState();
    const base = {
      type: "transfer" as const,
      amountCents: 100,
      date: DATE,
      accountId: alpha,
      category: "",
      note: "",
    };
    expect(
      errorOf(ops.addTransactions(state, [{ ...base, toAccountId: alpha }]))
    ).toMatch(/must differ/);
    expect(
      errorOf(ops.addTransactions(state, [{ ...base, toAccountId: "nope" }]))
    ).toMatch(/destination/);
  });

  it("logs nothing when one entry in a batch is invalid", () => {
    const { state, alpha } = twoAccountState();
    const good = {
      type: "expense" as const,
      amountCents: 100,
      date: DATE,
      accountId: alpha,
      category: "",
      note: "",
    };
    expect(
      ops.addTransactions(state, [good, { ...good, amountCents: 0 }]).ok
    ).toBe(false);
    expect(balanceOf(state, alpha)).toBe(100_000);
  });
});

describe("balances never drift", () => {
  it("equal opening balance plus ledger after 400 random operations, 40 times", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = seededRandom(seed);
      const int = (max: number) => Math.floor(random() * max);
      let state: FinanceState = threeBankState().state;
      const ids = state.accounts.filter((a) => !a.isGroup).map((a) => a.id);
      let removed: Parameters<typeof ops.restoreTransactions>[1] = [];
      for (let step = 0; step < 400; step += 1) {
        const accountId = ids[int(ids.length)];
        const some = state.transactions[int(state.transactions.length)];
        const roll = int(6);
        const result =
          roll <= 1
            ? ops.addTransactions(state, [
                {
                  type: roll === 0 ? "transfer" : random() > 0.5 ? "income" : "expense",
                  amountCents: 1 + int(1_000_000),
                  date: DATE,
                  accountId,
                  toAccountId: roll === 0 ? ids[int(ids.length)] : undefined,
                  category: "",
                  note: "",
                },
              ])
            : roll === 2
              ? ops.reconcileAccount(state, {
                  accountId,
                  actualBalanceCents: int(5_000_000),
                })
              : roll === 3 && some
                ? ops.updateTransaction(state, some.id, {
                    amountCents: 1 + int(1_000_000),
                  })
                : roll === 4 && some
                  ? ops.deleteTransactions(state, [some.id])
                  : ops.restoreTransactions(state, removed);
        if (!result.ok) continue;
        if (roll === 4 && some) removed = [some];
        state = result.state;
      }
      expect(
        findBalanceDrift(state.accounts, state.transactions),
        `seed ${seed}`
      ).toEqual([]);
    }
  });

  it("delete then restore returns the exact same state", () => {
    const { state, alpha } = twoAccountState();
    const logged = unwrap(
      ops.addTransactions(state, [
        {
          type: "expense",
          amountCents: 4_321,
          date: DATE,
          accountId: alpha,
          category: "Food",
          note: "",
        },
      ])
    );
    const deleted = unwrap(
      ops.deleteTransactions(logged.state, [logged.value[0].id])
    );
    expect(balanceOf(deleted.state, alpha)).toBe(100_000);
    const restored = unwrap(
      ops.restoreTransactions(deleted.state, deleted.value)
    );
    expect(restored.state).toEqual(logged.state);
  });
});

describe("reconciliation", () => {
  it("logs the signed difference and can be undone", () => {
    const { state, alpha } = twoAccountState();
    const { state: after, value } = unwrap(
      ops.reconcileAccount(state, {
        accountId: alpha,
        actualBalanceCents: 95_001,
      })
    );
    expect(value?.amountCents).toBe(-4_999);
    expect(balanceOf(after, alpha)).toBe(95_001);
    expect(
      balanceOf(
        unwrap(ops.deleteTransactions(after, [value!.id])).state,
        alpha
      )
    ).toBe(100_000);
  });

  it("logs nothing when the balance already matches", () => {
    const { state, alpha } = twoAccountState();
    const result = unwrap(
      ops.reconcileAccount(state, {
        accountId: alpha,
        actualBalanceCents: 100_000,
      })
    );
    expect(result.value).toBeNull();
    expect(result.state.transactions).toHaveLength(0);
  });
});

describe("repairing balance drift", () => {
  const driftedState = () => {
    const { state, alpha, beta } = twoAccountState();
    const logged = unwrap(
      ops.addTransactions(state, [
        {
          type: "expense",
          amountCents: 4_321,
          date: DATE,
          accountId: alpha,
          category: "",
          note: "",
        },
      ])
    ).state;
    const tampered: FinanceState = {
      ...logged,
      accounts: logged.accounts.map((a) =>
        a.id === alpha ? { ...a, balanceCents: a.balanceCents - 7_000 } : a
      ),
    };
    return { tampered, alpha, beta };
  };

  it("restores drifted accounts to opening balance plus ledger effects", () => {
    const { tampered, alpha, beta } = driftedState();
    expect(findBalanceDrift(tampered.accounts, tampered.transactions)).toEqual([
      { accountId: alpha, driftCents: -7_000 },
    ]);

    const repaired = unwrap(ops.repairBalanceDrift(tampered));
    expect(repaired.value).toEqual({
      drift: [{ accountId: alpha, driftCents: -7_000 }],
      previous: [
        {
          accountId: alpha,
          balanceCents: 88_679,
          openingBalanceCents: 100_000,
        },
      ],
    });
    expect(findBalanceDrift(repaired.state.accounts, repaired.state.transactions)).toEqual([]);
    const repairedAlpha = repaired.state.accounts.find((a) => a.id === alpha)!;
    expect(repairedAlpha.balanceCents).toBe(
      repairedAlpha.openingBalanceCents! - 4_321
    );
    expect(balanceOf(repaired.state, beta)).toBe(50_000);
    expect(repaired.state.accounts.find((a) => a.id === beta)).toBe(
      tampered.accounts.find((a) => a.id === beta)
    );
  });

  it("returns an empty fix and leaves the state unchanged when there is no drift", () => {
    const { state } = twoAccountState();
    const repaired = unwrap(ops.repairBalanceDrift(state));
    expect(repaired.value).toEqual({ drift: [], previous: [] });
    expect(repaired.state).toBe(state);
    const accepted = unwrap(ops.acceptBalanceDrift(state));
    expect(accepted.value).toEqual({ drift: [], previous: [] });
    expect(accepted.state).toBe(state);
    expect(findBalanceDrift(repaired.state.accounts, repaired.state.transactions)).toEqual([]);
  });

  it("accepting drift keeps the saved balances and clears the drift", () => {
    const { tampered, alpha, beta } = driftedState();
    const accepted = unwrap(ops.acceptBalanceDrift(tampered));
    expect(accepted.value.drift).toEqual([
      { accountId: alpha, driftCents: -7_000 },
    ]);
    const acceptedAlpha = accepted.state.accounts.find((a) => a.id === alpha)!;
    expect(acceptedAlpha.balanceCents).toBe(88_679);
    expect(acceptedAlpha.openingBalanceCents).toBe(93_000);
    expect(balanceOf(accepted.state, beta)).toBe(50_000);
    expect(accepted.state.accounts.find((a) => a.id === beta)).toBe(
      tampered.accounts.find((a) => a.id === beta)
    );
    expect(findBalanceDrift(accepted.state.accounts, accepted.state.transactions)).toEqual([]);
  });

  it("repairs a drifted archived account without moving money into it", () => {
    const { state, alpha, beta } = twoAccountState();
    const tampered: FinanceState = {
      ...state,
      accounts: state.accounts.map((a) =>
        a.id === beta ? { ...a, archived: true, balanceCents: 0 } : a
      ),
    };
    expect(findBalanceDrift(tampered.accounts, tampered.transactions)).toEqual([
      { accountId: beta, driftCents: -50_000 },
    ]);
    const repaired = unwrap(ops.repairBalanceDrift(tampered));
    const repairedBeta = repaired.state.accounts.find((a) => a.id === beta)!;
    expect(repairedBeta.balanceCents).toBe(0);
    expect(repairedBeta.openingBalanceCents).toBe(0);
    expect(findBalanceDrift(repaired.state.accounts, repaired.state.transactions)).toEqual([]);
    expect(balanceOf(repaired.state, alpha)).toBe(100_000);
    expect(getCashSummary(repaired.state.accounts).activeCents).toBe(100_000);
  });

  it("undo puts back the drifted state after repair and after accept", () => {
    const { tampered, alpha, beta } = driftedState();
    const repaired = unwrap(ops.repairBalanceDrift(tampered));
    const undoneRepair = unwrap(
      ops.undoBalanceDriftFix(repaired.state, repaired.value.previous)
    );
    expect(undoneRepair.value).toBeNull();
    expect(undoneRepair.state).toEqual(tampered);

    const accepted = unwrap(ops.acceptBalanceDrift(tampered));
    const undoneAccept = unwrap(
      ops.undoBalanceDriftFix(accepted.state, accepted.value.previous)
    );
    expect(undoneAccept.state).toEqual(tampered);
    expect(balanceOf(undoneAccept.state, alpha)).toBe(88_679);
    expect(balanceOf(undoneAccept.state, beta)).toBe(50_000);

    const empty = unwrap(ops.undoBalanceDriftFix(tampered, []));
    expect(empty.value).toBeNull();
    expect(empty.state).toBe(tampered);
  });

  it("undo refuses after the account was deleted and changes nothing", () => {
    const { state, alpha } = twoAccountState();
    const tampered: FinanceState = {
      ...state,
      accounts: state.accounts.map((a) =>
        a.id === alpha ? { ...a, balanceCents: a.balanceCents - 10_000 } : a
      ),
    };
    const repaired = unwrap(ops.repairBalanceDrift(tampered));
    const deleted = unwrap(ops.deleteAccount(repaired.state, alpha));
    const before = JSON.parse(JSON.stringify(deleted.state));
    const result = ops.undoBalanceDriftFix(deleted.state, repaired.value.previous);
    expect(errorOf(result)).toBe(
      "An account changed since then. Check its balance on the Dashboard."
    );
    expect(deleted.state).toEqual(before);
  });

  it("undo refuses to put money back into an archived or group account", () => {
    const { state, beta } = twoAccountState();
    const archived: FinanceState = {
      ...state,
      accounts: state.accounts.map((a) =>
        a.id === beta ? { ...a, archived: true, balanceCents: 0 } : a
      ),
    };
    expect(
      errorOf(
        ops.undoBalanceDriftFix(archived, [
          { accountId: beta, balanceCents: 50_000, openingBalanceCents: 50_000 },
        ])
      )
    ).toMatch(/Beta is archived, and this would move money back into it/);

    const grouped: FinanceState = {
      ...state,
      accounts: state.accounts.map((a) =>
        a.id === beta ? { ...a, isGroup: true, balanceCents: 0 } : a
      ),
    };
    expect(
      errorOf(
        ops.undoBalanceDriftFix(grouped, [
          { accountId: beta, balanceCents: 50_000, openingBalanceCents: 50_000 },
        ])
      )
    ).toMatch(/Beta is a bank group, and this would move money into it/);
  });
});

describe("protected floors", () => {
  it("flags ok, low, and breached, and warns before an outflow crosses the floor", () => {
    const { byName } = threeBankState({
      balances: { emergency: 1_000_000 },
      emergencyFloorCents: 900_000,
    });
    const fund = byName("Emergency Fund");
    expect(getFloorStatus(fund).state).toBe("ok");
    expect(getFloorStatus(fund, 950_000).state).toBe("low");
    expect(getFloorStatus(fund, 900_000).state).toBe("low");
    expect(getFloorStatus(fund, 899_999)).toMatchObject({
      state: "breached",
      headroomCents: -1,
    });
    expect(getOutflowRisk(fund, 100_000)).toBe("none");
    expect(getOutflowRisk(fund, 100_001)).toBe("breaches_floor");
    expect(getOutflowRisk(fund, 1_000_001)).toBe("goes_negative");
  });
});

describe("payday run", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const start = () => {
    const setup = threeBankState();
    const [first] = setup.state.paySchedule.cutoffs;
    const withBill = unwrap(
      ops.addBill(setup.state, {
        name: "Laptop",
        amountCents: 200_000,
        cutoffId: first.id,
        isInstallment: true,
        remainingMonths: 3,
        active: true,
      })
    );
    const started = unwrap(
      ops.startPaydayRun(withBill.state, {
        cutoffId: first.id,
        payoutCents: 2_540_386,
        payoutDate: DATE,
        sourceAccountId: setup.byName("Payroll Landing").id,
        billsAccountId: setup.byName("Bills").id,
      })
    );
    return { ...setup, bill: withBill.value, ...started };
  };
  const transferKeys = (run: { items: Array<{ key: string; kind: string }> }) =>
    run.items.filter((i) => i.kind === "transfer").map((i) => i.key);

  it("moves nothing until confirmed, then commits income and transfers together", () => {
    const { state, value: run, byName } = start();
    expect(getCashSummary(state.accounts).activeCents).toBe(0);

    const { state: after } = unwrap(
      ops.confirmPaydayItems(state, run.id, transferKeys(run))
    );
    expect(getCashSummary(after.accounts).activeCents).toBe(2_540_386);
    expect(balanceOf(after, byName("Payroll Landing").id)).toBe(0);
    expect(balanceOf(after, byName("Emergency Fund").id)).toBe(300_000);
    expect(balanceOf(after, byName("Bills").id)).toBe(200_000);
    expect(balanceOf(after, byName("Travel / Luho Etc").id)).toBe(1_190_386);
    expect(findBalanceDrift(after.accounts, after.transactions)).toEqual([]);
  });

  it("does nothing on a second commit", () => {
    const { state, value: run } = start();
    const keys = run.items.map((i) => i.key);
    const once = unwrap(ops.confirmPaydayItems(state, run.id, keys)).state;
    const twice = unwrap(ops.confirmPaydayItems(once, run.id, keys));
    expect(twice.value).toEqual([]);
    expect(twice.state.accounts).toEqual(once.accounts);
  });

  it("keeps the amounts it started with when rules change midway", () => {
    const { state, value: run, byName } = start();
    const rule = state.allocationRules.find((r) => r.priority === 1)!;
    const edited = unwrap(
      ops.updateAllocationRule(state, rule.id, { amountCents: 1 })
    ).state;
    const after = unwrap(
      ops.confirmPaydayItems(edited, run.id, transferKeys(run))
    ).state;
    expect(balanceOf(after, byName("Emergency Fund").id)).toBe(300_000);
  });

  it("uses up an installment month when a bill is paid and restores it on undo", () => {
    const { state, value: run, bill } = start();
    const months = (s: FinanceState) =>
      s.bills.find((b) => b.id === bill.id)!.remainingMonths;
    const key = `bill:${bill.id}`;
    const paid = unwrap(ops.confirmPaydayItems(state, run.id, [key])).state;
    expect(months(paid)).toBe(2);
    expect(
      months(unwrap(ops.unconfirmPaydayItems(paid, run.id, [key])).state)
    ).toBe(3);
  });

  it("ticks the checklist when the same bill is paid from the bills list", () => {
    const { state, value: run, bill, byName } = start();
    const billsId = byName("Bills").id;
    const paid = unwrap(
      ops.payBill(state, { billId: bill.id, accountId: billsId })
    ).state;
    const confirmed = ops.getConfirmedItems(run, paid.transactions);
    expect([...confirmed.keys()]).toEqual([`bill:${bill.id}`]);

    const again = unwrap(
      ops.confirmPaydayItems(paid, run.id, [`bill:${bill.id}`])
    );
    expect(again.value).toEqual([]);
    expect(balanceOf(again.state, billsId)).toBe(-200_000);

    // Paying once more is for the next month, so it is not part of this payday.
    const next = unwrap(
      ops.payBill(paid, { billId: bill.id, accountId: billsId })
    );
    expect(next.value.paydayRunId).toBeUndefined();
    expect(next.value.billPeriod).toBe("2027-02-01");
  });

  it("does not list a bill that was already paid early, but still funds it", () => {
    const { state, value: first, bill, byName } = start();
    const closed = unwrap(ops.closePaydayRun(state, first.id)).state;
    const paid = unwrap(
      ops.payBill(closed, { billId: bill.id, accountId: byName("Bills").id })
    ).state;
    const startAgain = (payoutDate: string) =>
      unwrap(
        ops.startPaydayRun(paid, {
          cutoffId: bill.cutoffId,
          payoutCents: 2_540_386,
          payoutDate,
          sourceAccountId: byName("Payroll Landing").id,
          billsAccountId: byName("Bills").id,
        })
      ).value;

    const january = startAgain("2026-12-30");
    expect(january.items.some((i) => i.kind === "bill")).toBe(false);
    expect(
      january.items.find((i) => i.toAccountId === byName("Bills").id)!.amountCents
    ).toBe(200_000);
    const february = startAgain("2027-02-01");
    expect(february.items.find((i) => i.kind === "bill")!.billPeriod).toBe(
      "2027-02-01"
    );
  });

  it("will not remove the payout while its transfers remain", () => {
    const { state, value: run } = start();
    const after = unwrap(
      ops.confirmPaydayItems(state, run.id, transferKeys(run))
    ).state;
    expect(
      errorOf(ops.unconfirmPaydayItems(after, run.id, ["income"]))
    ).toMatch(/Undo the transfers first/);
  });

  it("returns every balance to where it was when discarded", () => {
    const { state, value: run } = start();
    const after = unwrap(
      ops.confirmPaydayItems(state, run.id, run.items.map((i) => i.key))
    ).state;
    const discarded = unwrap(ops.discardPaydayRun(after, run.id)).state;
    expect(discarded.accounts).toEqual(state.accounts);
    expect(discarded.bills).toEqual(state.bills);
    expect(discarded.paydayRuns).toEqual([]);
  });

  it("spots a second run for the same cutoff only once the first is committed", () => {
    const { state, value: run } = start();
    expect(ops.findDuplicateRun(state, run.cutoffId, "2026-12-17")).toBeNull();
    const after = unwrap(
      ops.confirmPaydayItems(state, run.id, ["income"])
    ).state;
    expect(ops.findDuplicateRun(after, run.cutoffId, "2026-12-17")?.id).toBe(
      run.id
    );
    expect(ops.findDuplicateRun(after, run.cutoffId, "2027-01-16")).toBeNull();
  });

  it("leaves a split in place when it targets the account pay lands in", () => {
    const { state, byName } = threeBankState({
      payrollLanding: { kind: "stash", key: "daily" },
    });
    const daily = byName("Daily Expenses").id;
    const { state: started, value: run } = unwrap(
      ops.startPaydayRun(state, {
        cutoffId: state.paySchedule.cutoffs[0].id,
        payoutCents: 2_000_000,
        payoutDate: DATE,
        sourceAccountId: daily,
        billsAccountId: byName("Bills").id,
      })
    );
    expect(run.stayingCents).toBe(600_000);
    const after = unwrap(
      ops.confirmPaydayItems(started, run.id, transferKeys(run))
    ).state;
    expect(balanceOf(after, daily)).toBe(600_000);
  });
});

describe("planned items and inflows", () => {
  it("excludes an inflow from cash until it is received, then routes it exactly", () => {
    const { state, alpha, beta } = twoAccountState();
    const { state: waiting, value: inflow } = unwrap(
      ops.addPendingInflow(state, { source: "Client", amountCents: 70_000 })
    );
    expect(getCashSummary(waiting.accounts).activeCents).toBe(150_000);

    const receive = (splits: ops.AccountSplit[]) =>
      ops.receivePendingInflow(waiting, {
        id: inflow.id,
        receivedCents: 69_500,
        splits,
      });
    expect(
      errorOf(receive([{ accountId: alpha, amountCents: 69_499 }]))
    ).toMatch(/add up/);
    const received = unwrap(
      receive([
        { accountId: alpha, amountCents: 40_000 },
        { accountId: beta, amountCents: 29_500 },
      ])
    );
    expect(received.value.status).toBe("COMPLETED");
    expect(getCashSummary(received.state.accounts).activeCents).toBe(219_500);
    expect(
      unwrap(ops.undoReceivedInflow(received.state, inflow.id)).state
    ).toEqual(waiting);
  });

  it("logs the expense when an item is bought and reverses it on undo", () => {
    const { state, alpha, beta } = twoAccountState();
    const { state: planned, value: item } = unwrap(
      ops.addPlannedPurchase(state, { name: "Keyboard", amountCents: 60_000 })
    );
    const bought = unwrap(
      ops.buyPlannedPurchase(planned, {
        id: item.id,
        payments: [
          { accountId: beta, amountCents: 50_000 },
          { accountId: alpha, amountCents: 10_000 },
        ],
      })
    ).state;
    expect(getCashSummary(bought.accounts).activeCents).toBe(90_000);
    expect(errorOf(ops.buyPlannedPurchase(bought, { id: item.id, payments: [] }))).toMatch(
      /already bought/
    );
    expect(unwrap(ops.undoPlannedPurchase(bought, item.id)).state).toEqual(
      planned
    );
  });
});

describe("removing things", () => {
  it("keeps an account that has history or money", () => {
    const { state, alpha } = twoAccountState();
    const logged = unwrap(
      ops.addTransactions(state, [
        {
          type: "expense",
          amountCents: 1,
          date: DATE,
          accountId: alpha,
          category: "",
          note: "",
        },
      ])
    ).state;
    expect(errorOf(ops.deleteAccount(logged, alpha))).toMatch(/Archive it/);
    expect(errorOf(ops.setAccountArchived(logged, alpha, true))).toMatch(
      /remaining balance/
    );
    expect(ops.deleteAccount(state, alpha).ok).toBe(true);
  });

  it("unassigns bills instead of losing them when a cutoff is deleted", () => {
    const { state } = threeBankState();
    const [first] = state.paySchedule.cutoffs;
    const { state: withBill } = unwrap(
      ops.addBill(state, {
        name: "Rent",
        amountCents: 100,
        cutoffId: first.id,
        isInstallment: false,
        active: true,
      })
    );
    const { state: after, value } = unwrap(ops.deleteCutoff(withBill, first.id));
    expect(value.unassignedBills).toBe(1);
    expect(after.bills[0].cutoffId).toBe("");
  });
});

describe("starter template", () => {
  it("creates zero balances unless the user typed one", () => {
    const { state } = threeBankState();
    expect(state.accounts.every((a) => a.balanceCents === 0)).toBe(true);
    expect(state.transactions).toEqual([]);
    expect(state.bills).toEqual([]);
  });

  it("refuses to run over an existing setup", () => {
    expect(() => {
      const { state } = threeBankState();
      unwrap(
        ops.addAccounts(state, [{ name: "", role: "bills", balanceCents: 0 }])
      );
    }).toThrow(/Enter a name/);
  });
});
