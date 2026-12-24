import { AccountRole, FinanceState } from "@/types/finance";
import {
  addAccounts,
  addAllocationRules,
  addCutoffs,
  StateResult,
} from "@/lib/stateOps";

/**
 * Optional starting layout for a MariBank / GoTyme / UnionBank setup. It holds
 * names and roles only. Every amount comes from what the user types, and nothing
 * is created until they confirm. Everything stays editable afterwards.
 */
export type StarterStashKey =
  | "emergency"
  | "allowance"
  | "tuition"
  | "buffer"
  | "bills"
  | "luho"
  | "daily";

export const STARTER_BANKS: Array<{
  name: string;
  stashes: Array<{ key: StarterStashKey; name: string; role: AccountRole }>;
}> = [
  {
    name: "MariBank",
    stashes: [
      { key: "emergency", name: "Emergency Fund", role: "emergency_savings" },
      { key: "allowance", name: "Allowance Float", role: "goal_reserve" },
    ],
  },
  {
    name: "GoTyme Bank",
    stashes: [
      { key: "tuition", name: "Tuition", role: "goal_reserve" },
      { key: "buffer", name: "Buffer", role: "goal_reserve" },
      { key: "bills", name: "Bills", role: "bills" },
      { key: "luho", name: "Travel / Luho Etc", role: "discretionary" },
    ],
  },
  {
    name: "UnionBank",
    stashes: [{ key: "daily", name: "Daily Expenses", role: "daily_expense" }],
  },
];

export interface StarterInput {
  /** Opening balance per stash, in centavos. Missing means zero. */
  balances: Partial<Record<StarterStashKey, number>>;
  emergencyFloorCents: number;
  /** Per payout amounts for the fixed steps of the waterfall. */
  emergencyPerPayoutCents: number;
  tuitionPerPayoutCents: number;
  dailyPerPayoutCents: number;
  /** An existing stash, or a separate account named by the user. */
  payrollLanding:
    | { kind: "stash"; key: StarterStashKey }
    | { kind: "separate"; name: string; balanceCents: number };
}

export function applyStarterTemplate(
  state: FinanceState,
  input: StarterInput
): StateResult<null> {
  if (state.accounts.length > 0) {
    return { ok: false, error: "This setup is only for an empty workspace." };
  }

  const banks = addAccounts(
    state,
    STARTER_BANKS.map((bank) => ({
      name: bank.name,
      role: bank.stashes[0].role,
      balanceCents: 0,
      isGroup: true,
    }))
  );
  if (!banks.ok) return banks;

  const layout = STARTER_BANKS.flatMap((bank, i) =>
    bank.stashes.map((stash) => ({ ...stash, parentId: banks.value[i].id }))
  );
  const stashes = addAccounts(
    banks.state,
    layout.map(({ key, name, role, parentId }) => ({
      name,
      role,
      parentId,
      balanceCents: input.balances[key] ?? 0,
      ...(key === "emergency" && input.emergencyFloorCents > 0
        ? { floorCents: input.emergencyFloorCents }
        : {}),
    }))
  );
  if (!stashes.ok) return stashes;
  const idOf = (key: StarterStashKey) =>
    stashes.value[layout.findIndex((s) => s.key === key)].id;

  let next = stashes.state;
  let payrollAccountId: string;
  if (input.payrollLanding.kind === "stash") {
    payrollAccountId = idOf(input.payrollLanding.key);
  } else {
    const landing = addAccounts(next, [
      {
        name: input.payrollLanding.name,
        role: "payroll_source",
        balanceCents: input.payrollLanding.balanceCents,
      },
    ]);
    if (!landing.ok) return landing;
    next = landing.state;
    payrollAccountId = landing.value[0].id;
  }

  if (next.paySchedule.cutoffs.length === 0) {
    const cutoffs = addCutoffs(next, [
      { label: "1st Cutoff", dayOfMonth: 1 },
      { label: "16th Cutoff", dayOfMonth: 16 },
    ]);
    if (!cutoffs.ok) return cutoffs;
    next = cutoffs.state;
  }
  next = {
    ...next,
    paySchedule: { ...next.paySchedule, payrollAccountId },
  };

  // Pay yourself first: savings, then tuition, then bills, then living costs.
  const rules = addAllocationRules(next, [
    {
      cutoffId: "all",
      targetAccountId: idOf("emergency"),
      mode: "fixed",
      amountCents: input.emergencyPerPayoutCents,
      enabled: true,
      priority: 1,
    },
    {
      cutoffId: "all",
      targetAccountId: idOf("tuition"),
      mode: "fixed",
      amountCents: input.tuitionPerPayoutCents,
      enabled: true,
      priority: 2,
    },
    {
      cutoffId: "all",
      targetAccountId: idOf("bills"),
      mode: "bills_sum",
      enabled: true,
      priority: 3,
    },
    {
      cutoffId: "all",
      targetAccountId: idOf("daily"),
      mode: "fixed",
      amountCents: input.dailyPerPayoutCents,
      enabled: true,
      priority: 4,
    },
    {
      cutoffId: "all",
      targetAccountId: idOf("luho"),
      mode: "remainder",
      enabled: true,
      priority: 5,
    },
  ]);
  return rules.ok ? { ok: true, state: rules.state, value: null } : rules;
}
