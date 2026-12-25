"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Account,
  AppSettings,
  createEmptyState,
  FinanceState,
  OpResult,
} from "@/types/finance";
import {
  clearStateStorage,
  loadStateFromStorage,
  LoadResult,
  readSavedText,
  saveStateToStorage,
  STORAGE_KEY,
  validateAndMigrateState,
} from "@/lib/storage";
import * as ops from "@/lib/stateOps";
import { applyStarterTemplate, StarterInput } from "@/lib/starterTemplate";
import {
  CashSummary,
  getCashSummary,
  getSpendableCents,
  getUsableAccounts,
} from "@/lib/accounts";
import {
  BurnRate,
  calculateBurnRate,
  calculateDailyPace,
  DailyPaceResult,
} from "@/lib/paySchedule";
import { parseISODate, toISODate } from "@/lib/dates";
import { findBalanceDrift } from "@/lib/ledger";

/**
 * Each operation from lib/stateOps with the state argument already supplied.
 * All return { ok: true, value } or { ok: false, error } and never throw.
 */
function bindOperations(
  run: <T>(op: (state: FinanceState) => ops.StateResult<T>) => OpResult<T>
) {
  type Params<F> = F extends (state: FinanceState, ...rest: infer R) => unknown
    ? R
    : never;
  const bind =
    <F extends (state: FinanceState, ...rest: never[]) => ops.StateResult<unknown>>(
      op: F
    ) =>
    (...args: Params<F>) =>
      run((state) => op(state, ...(args as never[]))) as OpResult<
        Extract<ReturnType<F>, { ok: true }>["value"]
      >;

  return {
    addTransactions: bind(ops.addTransactions),
    addTransaction: (input: ops.TransactionInput) =>
      run((state) => {
        const result = ops.addTransactions(state, [input]);
        return result.ok ? { ...result, value: result.value[0] } : result;
      }),
    updateTransaction: bind(ops.updateTransaction),
    deleteTransactions: bind(ops.deleteTransactions),
    restoreTransactions: bind(ops.restoreTransactions),
    importTransactions: bind(ops.importTransactions),

    addAccounts: bind(ops.addAccounts),
    addAccount: (input: ops.AccountInput) =>
      run((state) => {
        const result = ops.addAccounts(state, [input]);
        return result.ok ? { ...result, value: result.value[0] } : result;
      }),
    updateAccount: bind(ops.updateAccount),
    reconcileAccount: bind(ops.reconcileAccount),
    repairBalanceDrift: bind(ops.repairBalanceDrift),
    acceptBalanceDrift: bind(ops.acceptBalanceDrift),
    undoBalanceDriftFix: bind(ops.undoBalanceDriftFix),
    setAccountArchived: bind(ops.setAccountArchived),
    deleteAccount: bind(ops.deleteAccount),
    applyStarterTemplate: (input: StarterInput) =>
      run((state) => applyStarterTemplate(state, input)),

    addCutoffs: bind(ops.addCutoffs),
    updateCutoff: bind(ops.updateCutoff),
    deleteCutoff: bind(ops.deleteCutoff),
    addAllocationRules: bind(ops.addAllocationRules),
    updateAllocationRule: bind(ops.updateAllocationRule),
    moveAllocationRule: bind(ops.moveAllocationRule),

    addBill: bind(ops.addBill),
    updateBill: bind(ops.updateBill),
    deleteBill: bind(ops.deleteBill),
    restoreBill: bind(ops.restoreBill),
    undoBillEdit: bind(ops.undoBillEdit),
    restorePlannedPurchase: bind(ops.restorePlannedPurchase),
    restorePendingInflow: bind(ops.restorePendingInflow),
    payBill: bind(ops.payBill),
    skipBillPeriod: bind(ops.skipBillPeriod),

    startPaydayRun: bind(ops.startPaydayRun),
    confirmPaydayItems: bind(ops.confirmPaydayItems),
    unconfirmPaydayItems: bind(ops.unconfirmPaydayItems),
    closePaydayRun: bind(ops.closePaydayRun),
    reopenPaydayRun: bind(ops.reopenPaydayRun),
    discardPaydayRun: bind(ops.discardPaydayRun),

    addPlannedPurchase: bind(ops.addPlannedPurchase),
    updatePlannedPurchase: bind(ops.updatePlannedPurchase),
    buyPlannedPurchase: bind(ops.buyPlannedPurchase),
    undoPlannedPurchase: bind(ops.undoPlannedPurchase),
    addPendingInflow: bind(ops.addPendingInflow),
    updatePendingInflow: bind(ops.updatePendingInflow),
    receivePendingInflow: bind(ops.receivePendingInflow),
    undoReceivedInflow: bind(ops.undoReceivedInflow),
  };
}

type FinanceOperations = ReturnType<typeof bindOperations>;

interface FinanceContextValue extends FinanceOperations {
  state: FinanceState;
  /** False until saved data has been read. Render a loading state, not an empty one. */
  hydrated: boolean;
  /** Saved data that could not be read on load, or null. */
  recovery: LoadResult["recovery"];
  dismissRecovery: () => void;
  /** True while the browser is refusing to save. */
  saveFailed: boolean;

  /** Local calendar date. Updates by itself when the day changes. */
  today: string;
  /** Accounts that hold money and can be picked: not archived, not a group bank. */
  usableAccounts: Account[];
  cash: CashSummary;
  dailyPace: DailyPaceResult;
  burnRate: BurnRate | null;
  /** Planned and waiting inflows. Never part of `cash`. */
  pendingInflowsTotalCents: number;
  /** Accounts whose balance does not match opening balance plus ledger effects. */
  balanceDrift: Array<{ accountId: string; driftCents: number }>;

  deleteAllocationRule: (id: string) => void;
  deletePlannedPurchase: (id: string) => void;
  deletePendingInflow: (id: string) => void;
  setDelayBufferDays: (days: number) => void;
  setPayrollAccount: (accountId: string | null) => void;

  updateSettings: (patch: Partial<AppSettings>) => void;
  exportStateJson: () => string;
  importStateJson: (jsonText: string) => OpResult<null>;
  resetAllData: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function useToday(): string {
  const [today, setToday] = useState(() => toISODate(new Date()));
  useEffect(() => {
    const refresh = () => setToday(toISODate(new Date()));
    const timer = setInterval(refresh, 60_000);
    // Timers sleep with the device, so check again when the tab comes back.
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<FinanceState>(() => createEmptyState());
  const [hydrated, setHydrated] = useState(false);
  const [recovery, setRecovery] = useState<LoadResult["recovery"]>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const today = useToday();

  // Operations read this, so several calls in one handler each see the last result.
  const stateRef = useRef(state);
  const replaceState = useCallback((next: FinanceState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  // What storage holds, as text and as the state read from it or written to it.
  const storedTextRef = useRef<string | null>(null);
  const storedStateRef = useRef<FinanceState | null>(null);

  useEffect(() => {
    const load = () => {
      storedTextRef.current = readSavedText();
      const loaded = loadStateFromStorage();
      if (!loaded.needsSave) storedStateRef.current = loaded.state;
      return loaded;
    };
    const loaded = load();
    replaceState(loaded.state);
    setRecovery(loaded.recovery);
    setHydrated(true);

    // Another tab saved: take its version so this tab cannot overwrite it. A tab
    // that was asleep gets no event, so it also checks when it comes back.
    const sync = () => {
      if (document.visibilityState === "hidden") return;
      if (readSavedText() === storedTextRef.current) return;
      const fresh = load();
      if (!fresh.recovery) replaceState(fresh.state);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) sync();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [replaceState]);

  // Saving what was just loaded could undo a newer save by another tab. Saving over
  // unreadable data that has no copy yet would destroy it.
  const holdsOnlyCopy = recovery !== null && !recovery.stored;
  useEffect(() => {
    if (!hydrated || holdsOnlyCopy || state === storedStateRef.current) return;
    const saved = saveStateToStorage(state);
    if (saved) {
      storedStateRef.current = state;
      storedTextRef.current = readSavedText();
    }
    setSaveFailed(!saved);
  }, [state, hydrated, holdsOnlyCopy]);

  useEffect(() => {
    if (!hydrated) return;
    const isDark = state.settings.theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
  }, [state.settings.theme, hydrated]);

  const operations = useMemo(
    () =>
      bindOperations((op) => {
        const result = op(stateRef.current);
        if (!result.ok) return result;
        replaceState(result.state);
        return { ok: true, value: result.value };
      }),
    [replaceState]
  );

  const simple = useMemo(() => {
    const patch = (change: (state: FinanceState) => Partial<FinanceState>) =>
      replaceState({ ...stateRef.current, ...change(stateRef.current) });
    return {
      deleteAllocationRule: (id: string) =>
        patch((s) => ({
          allocationRules: s.allocationRules.filter((r) => r.id !== id),
        })),
      deletePlannedPurchase: (id: string) =>
        patch((s) => ({
          plannedPurchases: s.plannedPurchases.filter((p) => p.id !== id),
        })),
      deletePendingInflow: (id: string) =>
        patch((s) => ({
          pendingInflows: s.pendingInflows.filter((i) => i.id !== id),
        })),
      setDelayBufferDays: (days: number) =>
        patch((s) => ({
          paySchedule: {
            ...s.paySchedule,
            delayBufferDays: Math.max(0, Math.min(7, Math.floor(days))),
          },
        })),
      setPayrollAccount: (accountId: string | null) =>
        patch((s) => ({
          paySchedule: { ...s.paySchedule, payrollAccountId: accountId },
        })),
      updateSettings: (settings: Partial<AppSettings>) =>
        patch((s) => ({ settings: { ...s.settings, ...settings } })),
      exportStateJson: () => JSON.stringify(stateRef.current, null, 2),
      importStateJson: (jsonText: string): OpResult<null> => {
        try {
          replaceState(validateAndMigrateState(JSON.parse(jsonText)));
          setRecovery(null);
          return { ok: true, value: null };
        } catch (err) {
          const error =
            err instanceof SyntaxError
              ? "That is not valid JSON."
              : err instanceof Error
                ? err.message
                : "Could not read that backup.";
          return { ok: false, error };
        }
      },
      resetAllData: () => {
        clearStateStorage();
        setRecovery(null);
        replaceState(createEmptyState());
      },
      dismissRecovery: () => setRecovery(null),
    };
  }, [replaceState]);

  const derived = useMemo(() => {
    const referenceDate = parseISODate(today) ?? new Date();
    const dailyPace = calculateDailyPace(
      getSpendableCents(state.accounts, "daily_expense"),
      state.paySchedule,
      referenceDate
    );
    return {
      usableAccounts: getUsableAccounts(state.accounts),
      cash: getCashSummary(state.accounts),
      dailyPace,
      burnRate: calculateBurnRate({
        transactions: state.transactions,
        dailyAccountIds: state.accounts
          .filter((a) => a.role === "daily_expense")
          .map((a) => a.id),
        schedule: state.paySchedule,
        pace: dailyPace,
        referenceDate,
      }),
      pendingInflowsTotalCents: state.pendingInflows
        .filter((i) => i.status !== "COMPLETED")
        .reduce((sum, i) => sum + i.amountCents, 0),
      balanceDrift: findBalanceDrift(state.accounts, state.transactions),
    };
  }, [
    state.accounts,
    state.paySchedule,
    state.transactions,
    state.pendingInflows,
    today,
  ]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      hydrated,
      recovery,
      saveFailed,
      today,
      ...derived,
      ...operations,
      ...simple,
    }),
    [state, hydrated, recovery, saveFailed, today, derived, operations, simple]
  );

  return (
    <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
  );
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error("useFinance must be used within a FinanceProvider");
  }
  return ctx;
}
