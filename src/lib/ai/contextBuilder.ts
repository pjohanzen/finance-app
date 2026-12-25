import { ACCOUNT_ROLE_META, Account, FinanceState } from "@/types/finance";
import { DailyPaceResult } from "@/lib/paySchedule";
import {
  getAccountLabel,
  getCashSummary,
  getFloorCents,
  getUsableAccounts,
} from "@/lib/accounts";
import { isAnnualBill, isBillPayable } from "@/lib/bills";
import { generateId, MAX_AMOUNT_CENTS, todayISODate } from "@/lib/currency";
import { isValidISODate } from "@/lib/dates";
import {
  FinanceContextSnapshot,
  ProposedAction,
} from "@/lib/ai/types";

/**
 * Builds a read-only JSON snapshot of the user's current financial state for AI context.
 * Strictly excludes inflows that have not arrived (PLANNED and WAITING ON EXTERNAL
 * PARTY) from activeSpendableCashCents and dailySpendingPace.
 */
export function buildFinanceContextSnapshot(
  state: FinanceState,
  dailyPace: DailyPaceResult,
  todayDate: string = todayISODate()
): FinanceContextSnapshot {
  const activeAccounts = getUsableAccounts(state.accounts);
  const cash = getCashSummary(state.accounts);
  const cutoffLabelById = new Map(
    state.paySchedule.cutoffs.map((c) => [c.id, c.label])
  );

  const waitingInflows = state.pendingInflows.filter(
    (i) => i.status !== "COMPLETED"
  );
  const totalPendingCents = waitingInflows.reduce(
    (sum, i) => sum + i.amountCents,
    0
  );

  return {
    todayDate,
    currencySymbol: state.settings.currencySymbol,
    locale: state.settings.locale,
    activeSpendableCashCents: cash.activeCents,
    protectedReservesCents: cash.protectedCents,
    unlockedSpendableCents: cash.unlockedCents,
    dailySpendingPace: {
      hasSchedule: dailyPace.hasSchedule,
      dailyBalanceCents: dailyPace.dailyBalanceCents,
      dailyPaceCents: dailyPace.dailyPaceCents,
      effectiveDays: dailyPace.effectiveDays,
      nextCutoffLabel: dailyPace.nextCutoff?.label ?? null,
      delayBufferDays: state.paySchedule.delayBufferDays,
      minDailyPaceCents: state.settings.minDailyPaceCents,
    },
    accounts: activeAccounts.map((a) => ({
      id: a.id,
      name: getAccountLabel(a, state.accounts),
      role: a.role,
      balanceCents: a.balanceCents,
      isProtected: ACCOUNT_ROLE_META[a.role].isProtected,
      ...(getFloorCents(a) > 0 ? { floorCents: getFloorCents(a) } : {}),
      ...(a.temporaryHoldNote ? { temporaryHoldNote: a.temporaryHoldNote } : {}),
    })),
    bills: state.bills
      .filter(isBillPayable)
      .map((b) => ({
        id: b.id,
        name: b.name,
        amountCents: b.amountCents,
        cutoffLabel: isAnnualBill(b)
          ? "Annual renewal"
          : cutoffLabelById.get(b.cutoffId) ?? "Unassigned",
        ...(b.isInstallment ? { remainingMonths: b.remainingMonths ?? null } : {}),
      })),
    plannedPurchases: state.plannedPurchases
      .filter((p) => p.status !== "PURCHASED")
      .map((p) => ({
        id: p.id,
        name: p.name,
        amountCents: p.amountCents,
        status: p.status,
      })),
    pendingInflowsWaitingOnExternalParty: {
      excludedFromSpendableCash: true,
      totalPendingCents,
      items: waitingInflows.map((i) => ({
        id: i.id,
        source: i.source,
        amountCents: i.amountCents,
        status: i.status,
        ...(i.expectedDate ? { expectedDate: i.expectedDate } : {}),
        ...(i.note ? { note: i.note } : {}),
      })),
    },
  };
}

type AccountRef = Pick<Account, "id" | "name" | "role">;

/**
 * Finds the account the model means: by id, by full name, or by the stash name alone
 * ("Tuition" for "GoTyme Bank · Tuition"). A name that fits several accounts, or only
 * part of one, finds nothing: money must not go to a guess.
 */
function resolveAccount(
  accounts: AccountRef[],
  ...candidates: unknown[]
): { id: string; name: string } | null {
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    const wanted = candidate.trim().toLowerCase();
    const tests: Array<(a: AccountRef) => boolean> = [
      (a) => a.id.toLowerCase() === wanted,
      (a) => a.name.toLowerCase() === wanted,
      (a) => a.name.toLowerCase().split(" · ").at(-1) === wanted,
      (a) => a.role === wanted,
    ];
    for (const test of tests) {
      const found = accounts.filter(test);
      if (found.length === 1) return { id: found[0].id, name: found[0].name };
      if (found.length > 1) return null;
    }
  }
  return null;
}

const isBlank = (value: unknown) =>
  typeof value !== "string" || value.trim() === "";

function parsePositiveCents(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const amount = Math.round(raw);
  return amount > 0 && amount <= MAX_AMOUNT_CENTS ? amount : null;
}

/** An entry is about the past or the near future. Any other date is a misreading. */
function parseEntryDate(raw: unknown, today: string): string {
  const value = typeof raw === "string" ? raw.trim() : raw;
  if (!isValidISODate(value)) return today;
  const years = Number(value.slice(0, 4)) - Number(today.slice(0, 4));
  return years >= -10 && years <= 1 ? value : today;
}

/**
 * Validates and sanitizes raw structured action proposals returned by the AI provider
 * against the user's actual accounts so invalid or hallucinated actions are dropped cleanly.
 */
export function validateProposedActions(
  rawActions: unknown,
  accounts: AccountRef[],
  todayDate: string = todayISODate()
): ProposedAction[] {
  if (!Array.isArray(rawActions)) return [];

  const valid: ProposedAction[] = [];

  for (const item of rawActions) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const type = obj.type;

    if (type === "LOG_EXPENSE") {
      const amountCents = parsePositiveCents(obj.amountCents);
      if (!amountCents) continue;

      // Daily money pays when no account is named. A named one must exist.
      const acc =
        isBlank(obj.accountId) && isBlank(obj.accountName)
          ? resolveAccount(accounts, "daily_expense")
          : resolveAccount(accounts, obj.accountId, obj.accountName);
      if (!acc) continue;

      valid.push({
        id: generateId("act"),
        type: "LOG_EXPENSE",
        amountCents,
        accountId: acc.id,
        accountName: acc.name,
        category:
          typeof obj.category === "string" && obj.category.trim()
            ? obj.category.trim().slice(0, 60)
            : "Expense",
        note:
          typeof obj.note === "string" ? obj.note.trim().slice(0, 140) : "",
        date: parseEntryDate(obj.date, todayDate),
      });
      continue;
    }

    if (type === "LOG_TRANSFER") {
      const amountCents = parsePositiveCents(obj.amountCents);
      if (!amountCents) continue;

      const isExternal =
        obj.fromAccountId === "external" ||
        (typeof obj.fromAccountName === "string" &&
          obj.fromAccountName.toLowerCase() === "external");

      const fromAcc = isExternal
        ? { id: "external", name: "External / Credit" }
        : resolveAccount(accounts, obj.fromAccountId, obj.fromAccountName);
      const toAcc = resolveAccount(accounts, obj.toAccountId, obj.toAccountName);

      if (!fromAcc || !toAcc || fromAcc.id === toAcc.id) continue;

      valid.push({
        id: generateId("act"),
        type: "LOG_TRANSFER",
        amountCents,
        fromAccountId: fromAcc.id,
        fromAccountName: fromAcc.name,
        toAccountId: toAcc.id,
        toAccountName: toAcc.name,
        note:
          typeof obj.note === "string" ? obj.note.trim().slice(0, 140) : "",
        date: parseEntryDate(obj.date, todayDate),
      });
      continue;
    }

    if (type === "ADD_PLANNED_PURCHASE") {
      const amountCents = parsePositiveCents(obj.amountCents);
      const name = typeof obj.name === "string" ? obj.name.trim() : "";
      if (!amountCents || !name) continue;

      valid.push({
        id: generateId("act"),
        type: "ADD_PLANNED_PURCHASE",
        name: name.slice(0, 100),
        amountCents,
        status: obj.status === "WAITING" ? "WAITING" : "PLANNED",
        note:
          typeof obj.note === "string" ? obj.note.trim().slice(0, 140) : "",
      });
      continue;
    }

    if (type === "ADD_PENDING_INFLOW") {
      const amountCents = parsePositiveCents(obj.amountCents);
      const source = typeof obj.source === "string" ? obj.source.trim() : "";
      if (!amountCents || !source) continue;

      const expectedDate =
        typeof obj.expectedDate === "string" &&
        isValidISODate(obj.expectedDate.trim())
          ? obj.expectedDate.trim()
          : undefined;

      valid.push({
        id: generateId("act"),
        type: "ADD_PENDING_INFLOW",
        source: source.slice(0, 100),
        amountCents,
        ...(expectedDate ? { expectedDate } : {}),
        note:
          typeof obj.note === "string" ? obj.note.trim().slice(0, 140) : "",
      });
    }
  }

  return valid;
}
