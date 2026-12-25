import { afterEach, describe, expect, it, vi } from "vitest";
import { findBalanceDrift } from "@/lib/ledger";
import {
  loadStateFromStorage,
  PRE_MIGRATION_KEY,
  STORAGE_KEY,
  UNREADABLE_KEY,
  validateAndMigrateState,
} from "@/lib/storage";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { threeBankState } from "./helpers";

const v1 = () => ({
  schemaVersion: 1,
  accounts: [
    { id: "a", name: "Pay", parentId: null, role: "payroll_source", balanceCents: 40_000, archived: false, createdAt: "2026-01-01" },
    { id: "b", name: "Fund", parentId: "gone", role: "emergency_savings", balanceCents: 60_000, archived: false, createdAt: "2026-01-01" },
  ],
  paySchedule: { cutoffs: [{ id: "c", label: "1st", dayOfMonth: 1 }], delayBufferDays: 2 },
  allocationRules: [
    { id: "r1", cutoffId: "all", targetAccountId: "b", mode: "percent_of_net", percentage: 50, enabled: true },
    { id: "r2", cutoffId: "all", targetAccountId: "b", mode: "bills_sum", enabled: true },
  ],
  bills: [
    { id: "x", name: "Net", amountCents: 9_000, cutoffId: "c", isInstallment: false, active: true },
    { id: "y", name: "Lost", amountCents: 1_000, cutoffId: "deleted", isInstallment: false, active: true },
  ],
  transactions: [
    { id: "t1", type: "transfer", amountCents: 60_000, date: "2026-01-02", accountId: "a", toAccountId: "b", category: "T", note: "", createdAt: "2026-01-02T00:00:00.000Z" },
    { id: "t2", type: "income", amountCents: 100_000, date: "", accountId: "a", category: "P", note: "", createdAt: "2026-01-01T04:00:00.000Z" },
  ],
  plannedPurchases: [],
  pendingInflows: [
    { id: "i", source: "Client", amountCents: 5_000, status: "RECEIVED", createdAt: "2026-01-01" },
  ],
  settings: { currencySymbol: "₱", locale: "en-PH", minDailyPaceCents: 0, theme: "light" },
});

function fakeWindow(entries: Record<string, string>) {
  const store = new Map(Object.entries(entries));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe("upgrading a v1 workspace", () => {
  const state = validateAndMigrateState(v1());

  it("keeps every balance and derives opening balances that agree with the ledger", () => {
    expect(state.accounts.map((a) => a.balanceCents)).toEqual([40_000, 60_000]);
    expect(state.accounts.map((a) => a.openingBalanceCents)).toEqual([0, 0]);
    expect(findBalanceDrift(state.accounts, state.transactions)).toEqual([]);
  });

  it("renames RECEIVED, repairs a blank date, and unassigns orphaned references", () => {
    expect(state.pendingInflows[0].status).toBe("COMPLETED");
    expect(state.transactions[1].date).toMatch(/^2026-01-01$/);
    expect(state.bills.map((b) => b.cutoffId)).toEqual(["c", ""]);
    expect(state.accounts[1].parentId).toBeNull();
    expect(state.settings.theme).toBe("light");
  });

  it("splits payouts in the same order v1 did: bills before percentages", () => {
    const plan = calculateCutoffAllocation({
      payoutCents: 10_000,
      cutoffId: "c",
      bills: state.bills,
      rules: state.allocationRules,
      accounts: state.accounts,
    });
    expect(plan.lines.map((l) => [l.mode, l.allocatedCents])).toEqual([
      ["bills_sum", 9_000],
      ["percent_of_net", 1_000],
    ]);
  });
});

describe("backups", () => {
  it("restores an exported v2 workspace exactly", () => {
    const { state } = threeBankState({
      balances: { emergency: 123_456 },
      emergencyFloorCents: 100_000,
    });
    expect(validateAndMigrateState(JSON.parse(JSON.stringify(state)))).toEqual(
      state
    );
  });

  it("keeps a saved opening balance so persisted drift is reported, not hidden", () => {
    const { state } = threeBankState({ balances: { emergency: 200_000 } });
    const emergency = state.accounts.find((a) => a.name === "Emergency Fund")!;
    const tampered = {
      ...state,
      accounts: state.accounts.map((a) =>
        a.id === emergency.id
          ? { ...a, balanceCents: a.balanceCents + 12_345 }
          : a
      ),
    };
    const loaded = validateAndMigrateState(JSON.parse(JSON.stringify(tampered)));
    const loadedEmergency = loaded.accounts.find((a) => a.id === emergency.id)!;
    expect(loadedEmergency.openingBalanceCents).toBe(
      emergency.openingBalanceCents
    );
    expect(findBalanceDrift(loaded.accounts, loaded.transactions)).toEqual([
      { accountId: emergency.id, driftCents: 12_345 },
    ]);
  });

  it("rejects a non-numeric opening balance instead of silently rewriting it", () => {
    const raw = JSON.parse(JSON.stringify(threeBankState().state));
    raw.accounts[0].openingBalanceCents = "100";
    expect(() => validateAndMigrateState(raw)).toThrow(
      /accounts\[0\]\.openingBalanceCents/
    );
  });

  it.each([
    [{}, /schemaVersion/],
    [{ schemaVersion: 99 }, /newer version/],
    [{ ...v1(), accounts: [{ id: "a", name: "A", role: "daily_expense", balanceCents: "5" }] }, /accounts\[0\]\.balanceCents/],
    [{ ...v1(), accounts: [...v1().accounts, v1().accounts[0]] }, /duplicate id/],
    [{ ...v1(), transactions: [{ ...v1().transactions[0], amountCents: -5 }] }, /transactions\[0\]\.amountCents/],
  ])("names the problem instead of importing bad data (%#)", (raw, message) => {
    expect(() => validateAndMigrateState(raw)).toThrow(message);
  });
});

describe("loading from the browser", () => {
  it("keeps a copy of the original before upgrading it", () => {
    const raw = JSON.stringify(v1());
    const store = fakeWindow({ [STORAGE_KEY]: raw });
    const loaded = loadStateFromStorage();
    expect(loaded.recovery).toBeNull();
    expect(loaded.state.schemaVersion).toBe(2);
    expect(store.get(PRE_MIGRATION_KEY)).toBe(raw);
  });

  it("sets unreadable data aside instead of overwriting it", () => {
    const store = fakeWindow({ [STORAGE_KEY]: "{broken" });
    const loaded = loadStateFromStorage();
    expect(loaded.state.accounts).toEqual([]);
    expect(loaded.recovery?.rawText).toBe("{broken");
    expect(store.get(UNREADABLE_KEY)).toBe("{broken");
  });
});
