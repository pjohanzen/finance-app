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

function resolveAccount(
  accounts: Array<{ id: string; name: string; role: string }>,
  idOrName: unknown
): { id: string; name: string } | null {
  if (typeof idOrName !== "string" || !idOrName.trim()) return null;
  const trimmed = idOrName.trim();
  const byId = accounts.find((a) => a.id === trimmed);
  if (byId) return { id: byId.id, name: byId.name };

  const lower = trimmed.toLowerCase();
  const byExactName = accounts.find((a) => a.name.toLowerCase() === lower);
  if (byExactName) return { id: byExactName.id, name: byExactName.name };

  const byRole = accounts.find((a) => a.role.toLowerCase() === lower);
  if (byRole) return { id: byRole.id, name: byRole.name };

  const byPartial = accounts.find((a) => a.name.toLowerCase().includes(lower));
  if (byPartial) return { id: byPartial.id, name: byPartial.name };

  return null;
}

function parsePositiveCents(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const amount = Math.round(raw);
  return amount > 0 && amount <= MAX_AMOUNT_CENTS ? amount : null;
}

function parseISODateOrToday(raw: unknown, fallback: string): string {
  const value = typeof raw === "string" ? raw.trim() : raw;
  return isValidISODate(value) ? value : fallback;
}

/**
 * Validates and sanitizes raw structured action proposals returned by the AI provider
 * against the user's actual accounts so invalid or hallucinated actions are dropped cleanly.
 */
export function validateProposedActions(
  rawActions: unknown,
  accounts: Array<Pick<Account, "id" | "name" | "role">>,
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

      const acc =
        resolveAccount(accounts, obj.accountId) ??
        resolveAccount(accounts, obj.accountName) ??
        accounts.find((a) => a.role === "daily_expense") ??
        null;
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
        date: parseISODateOrToday(obj.date, todayDate),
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
        : resolveAccount(accounts, obj.fromAccountId) ??
          resolveAccount(accounts, obj.fromAccountName);

      const toAcc =
        resolveAccount(accounts, obj.toAccountId) ??
        resolveAccount(accounts, obj.toAccountName);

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
        date: parseISODateOrToday(obj.date, todayDate),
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
