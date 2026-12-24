import { Account, createEmptyState, FinanceState } from "@/types/finance";
import { getCashSummary } from "@/lib/accounts";
import { addAccounts, StateResult } from "@/lib/stateOps";
import { applyStarterTemplate, StarterInput } from "@/lib/starterTemplate";

/** Deterministic generator, so a failing case can be replayed from its seed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function unwrap<T>(result: StateResult<T>): {
  state: FinanceState;
  value: T;
} {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

export function errorOf(result: StateResult<unknown>): string | null {
  return result.ok ? null : result.error;
}

export function threeBankState(overrides: Partial<StarterInput> = {}) {
  const { state } = unwrap(
    applyStarterTemplate(createEmptyState(), {
      balances: {},
      emergencyFloorCents: 0,
      emergencyPerPayoutCents: 300_000,
      tuitionPerPayoutCents: 250_000,
      dailyPerPayoutCents: 600_000,
      payrollLanding: {
        kind: "separate",
        name: "Payroll Landing",
        balanceCents: 0,
      },
      ...overrides,
    })
  );
  const byName = (name: string): Account => {
    const found = state.accounts.find((a) => a.name === name);
    if (!found) throw new Error(`No account named ${name}`);
    return found;
  };
  return { state, byName };
}

export function balanceOf(state: FinanceState, id: string): number {
  return state.accounts.find((a) => a.id === id)!.balanceCents;
}

export function twoAccountState(a = 100_000, b = 50_000) {
  const { state, value } = unwrap(
    addAccounts(createEmptyState(), [
      { name: "Alpha", role: "daily_expense", balanceCents: a },
      { name: "Beta", role: "discretionary", balanceCents: b },
    ])
  );
  return { state, alpha: value[0].id, beta: value[1].id };
}

export function getActiveCash(state: FinanceState): number {
  return getCashSummary(state.accounts).activeCents;
}
