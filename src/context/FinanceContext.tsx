"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Account,
  AllocationRule,
  AppSettings,
  Bill,
  createEmptyState,
  FinanceState,
  PayCutoff,
  PendingInflow,
  PlannedPurchase,
  Transaction,
} from "@/types/finance";
import {
  applyTransactionToAccounts,
  clearStateStorage,
  loadStateFromStorage,
  saveStateToStorage,
  validateAndMigrateState,
} from "@/lib/storage";
import { generateId } from "@/lib/currency";
import { calculateDailyPace, DailyPaceResult } from "@/lib/paySchedule";

interface FinanceContextValue {
  state: FinanceState;
  hydrated: boolean;
  dailyPace: DailyPaceResult;
  activeCashCents: number;
  pendingInflowsTotalCents: number;

  // Accounts
  addAccount: (
    acc: Omit<Account, "id" | "createdAt" | "archived">
  ) => Account;
  updateAccount: (id: string, patch: Partial<Account>) => void;
  archiveAccount: (id: string, archived?: boolean) => void;
  deleteAccount: (id: string) => void;

  // Pay Schedule
  addCutoff: (cutoff: Omit<PayCutoff, "id">) => PayCutoff;
  updateCutoff: (id: string, patch: Partial<PayCutoff>) => void;
  deleteCutoff: (id: string) => void;
  setDelayBufferDays: (days: number) => void;
  applySemiMonthlyPreset: () => void;

  // Allocation Rules
  addAllocationRule: (rule: Omit<AllocationRule, "id">) => AllocationRule;
  updateAllocationRule: (id: string, patch: Partial<AllocationRule>) => void;
  deleteAllocationRule: (id: string) => void;

  // Bills
  addBill: (bill: Omit<Bill, "id">) => Bill;
  updateBill: (id: string, patch: Partial<Bill>) => void;
  deleteBill: (id: string) => void;

  // Transactions (auto-recalculates balances)
  addTransaction: (tx: Omit<Transaction, "id" | "createdAt">) => Transaction;
  updateTransaction: (
    id: string,
    patch: Partial<Omit<Transaction, "id" | "createdAt">>
  ) => void;
  deleteTransaction: (id: string) => void;

  // Planned Purchases
  addPlannedPurchase: (
    item: Omit<PlannedPurchase, "id" | "createdAt">
  ) => PlannedPurchase;
  updatePlannedPurchase: (id: string, patch: Partial<PlannedPurchase>) => void;
  deletePlannedPurchase: (id: string) => void;

  // Pending Inflows
  addPendingInflow: (
    inflow: Omit<PendingInflow, "id" | "createdAt" | "status">
  ) => PendingInflow;
  updatePendingInflow: (id: string, patch: Partial<PendingInflow>) => void;
  deletePendingInflow: (id: string) => void;
  receivePendingInflow: (
    inflowId: string,
    allocations: Array<{ accountId: string; amountCents: number }>,
    purchaseIdsToMarkPurchased?: string[]
  ) => void;

  // Settings & Data Portability
  updateSettings: (patch: Partial<AppSettings>) => void;
  exportStateJson: () => string;
  importStateJson: (jsonText: string) => { ok: boolean; error?: string };
  resetAllData: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<FinanceState>(() => createEmptyState());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const loaded = loadStateFromStorage();
    setState(loaded);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveStateToStorage(state);
  }, [state, hydrated]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (state.settings.theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [state.settings.theme]);

  const addAccount = useCallback(
    (acc: Omit<Account, "id" | "createdAt" | "archived">): Account => {
      const created: Account = {
        ...acc,
        id: generateId("acc"),
        archived: false,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({ ...prev, accounts: [...prev.accounts, created] }));
      return created;
    },
    []
  );

  const updateAccount = useCallback((id: string, patch: Partial<Account>) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === id ? { ...a, ...patch } : a
      ),
    }));
  }, []);

  const archiveAccount = useCallback((id: string, archived = true) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === id ? { ...a, archived } : a
      ),
    }));
  }, []);

  const deleteAccount = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts
        .filter((a) => a.id !== id)
        .map((a) => (a.parentId === id ? { ...a, parentId: null } : a)),
      allocationRules: prev.allocationRules.filter(
        (r) => r.targetAccountId !== id
      ),
    }));
  }, []);

  const addCutoff = useCallback((cutoff: Omit<PayCutoff, "id">): PayCutoff => {
    const created: PayCutoff = { ...cutoff, id: generateId("cut") };
    setState((prev) => ({
      ...prev,
      paySchedule: {
        ...prev.paySchedule,
        cutoffs: [...prev.paySchedule.cutoffs, created].sort(
          (a, b) => a.dayOfMonth - b.dayOfMonth
        ),
      },
    }));
    return created;
  }, []);

  const updateCutoff = useCallback((id: string, patch: Partial<PayCutoff>) => {
    setState((prev) => ({
      ...prev,
      paySchedule: {
        ...prev.paySchedule,
        cutoffs: prev.paySchedule.cutoffs
          .map((c) => (c.id === id ? { ...c, ...patch } : c))
          .sort((a, b) => a.dayOfMonth - b.dayOfMonth),
      },
    }));
  }, []);

  const deleteCutoff = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      paySchedule: {
        ...prev.paySchedule,
        cutoffs: prev.paySchedule.cutoffs.filter((c) => c.id !== id),
      },
    }));
  }, []);

  const setDelayBufferDays = useCallback((days: number) => {
    const clamped = Math.max(0, Math.min(7, Math.floor(days)));
    setState((prev) => ({
      ...prev,
      paySchedule: { ...prev.paySchedule, delayBufferDays: clamped },
    }));
  }, []);

  const applySemiMonthlyPreset = useCallback(() => {
    setState((prev) => ({
      ...prev,
      paySchedule: {
        ...prev.paySchedule,
        cutoffs: [
          { id: generateId("cut"), label: "1st Cutoff", dayOfMonth: 1 },
          { id: generateId("cut"), label: "16th Cutoff", dayOfMonth: 16 },
        ],
      },
    }));
  }, []);

  const addAllocationRule = useCallback(
    (rule: Omit<AllocationRule, "id">): AllocationRule => {
      const created: AllocationRule = { ...rule, id: generateId("rule") };
      setState((prev) => ({
        ...prev,
        allocationRules: [...prev.allocationRules, created],
      }));
      return created;
    },
    []
  );

  const updateAllocationRule = useCallback(
    (id: string, patch: Partial<AllocationRule>) => {
      setState((prev) => ({
        ...prev,
        allocationRules: prev.allocationRules.map((r) =>
          r.id === id ? { ...r, ...patch } : r
        ),
      }));
    },
    []
  );

  const deleteAllocationRule = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      allocationRules: prev.allocationRules.filter((r) => r.id !== id),
    }));
  }, []);

  const addBill = useCallback((bill: Omit<Bill, "id">): Bill => {
    const created: Bill = { ...bill, id: generateId("bill") };
    setState((prev) => ({ ...prev, bills: [...prev.bills, created] }));
    return created;
  }, []);

  const updateBill = useCallback((id: string, patch: Partial<Bill>) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    }));
  }, []);

  const deleteBill = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.filter((b) => b.id !== id),
    }));
  }, []);

  const addTransaction = useCallback(
    (tx: Omit<Transaction, "id" | "createdAt">): Transaction => {
      const created: Transaction = {
        ...tx,
        id: generateId("tx"),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => {
        const nextAccounts = applyTransactionToAccounts(
          prev.accounts,
          created,
          1
        );
        // If bill_paid with an installment bill, decrement remainingMonths if > 0
        const nextBills =
          created.type === "bill_paid" && created.billId
            ? prev.bills.map((b) =>
                b.id === created.billId &&
                b.isInstallment &&
                typeof b.remainingMonths === "number" &&
                b.remainingMonths > 0
                  ? { ...b, remainingMonths: b.remainingMonths - 1 }
                  : b
              )
            : prev.bills;

        return {
          ...prev,
          accounts: nextAccounts,
          bills: nextBills,
          transactions: [created, ...prev.transactions],
        };
      });
      return created;
    },
    []
  );

  const updateTransaction = useCallback(
    (id: string, patch: Partial<Omit<Transaction, "id" | "createdAt">>) => {
      setState((prev) => {
        const existing = prev.transactions.find((t) => t.id === id);
        if (!existing) return prev;
        const updated: Transaction = { ...existing, ...patch };
        // Reverse old impact, then apply new impact
        const revertedAccounts = applyTransactionToAccounts(
          prev.accounts,
          existing,
          -1
        );
        const nextAccounts = applyTransactionToAccounts(
          revertedAccounts,
          updated,
          1
        );
        return {
          ...prev,
          accounts: nextAccounts,
          transactions: prev.transactions.map((t) =>
            t.id === id ? updated : t
          ),
        };
      });
    },
    []
  );

  const deleteTransaction = useCallback((id: string) => {
    setState((prev) => {
      const existing = prev.transactions.find((t) => t.id === id);
      if (!existing) return prev;
      const nextAccounts = applyTransactionToAccounts(
        prev.accounts,
        existing,
        -1
      );
      return {
        ...prev,
        accounts: nextAccounts,
        transactions: prev.transactions.filter((t) => t.id !== id),
      };
    });
  }, []);

  const addPlannedPurchase = useCallback(
    (item: Omit<PlannedPurchase, "id" | "createdAt">): PlannedPurchase => {
      const created: PlannedPurchase = {
        ...item,
        id: generateId("plan"),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        plannedPurchases: [created, ...prev.plannedPurchases],
      }));
      return created;
    },
    []
  );

  const updatePlannedPurchase = useCallback(
    (id: string, patch: Partial<PlannedPurchase>) => {
      setState((prev) => ({
        ...prev,
        plannedPurchases: prev.plannedPurchases.map((p) =>
          p.id === id ? { ...p, ...patch } : p
        ),
      }));
    },
    []
  );

  const deletePlannedPurchase = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      plannedPurchases: prev.plannedPurchases.filter((p) => p.id !== id),
    }));
  }, []);

  const addPendingInflow = useCallback(
    (
      inflow: Omit<PendingInflow, "id" | "createdAt" | "status">
    ): PendingInflow => {
      const created: PendingInflow = {
        ...inflow,
        id: generateId("inf"),
        status: "WAITING ON EXTERNAL PARTY",
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        pendingInflows: [created, ...prev.pendingInflows],
      }));
      return created;
    },
    []
  );

  const updatePendingInflow = useCallback(
    (id: string, patch: Partial<PendingInflow>) => {
      setState((prev) => ({
        ...prev,
        pendingInflows: prev.pendingInflows.map((i) =>
          i.id === id ? { ...i, ...patch } : i
        ),
      }));
    },
    []
  );

  const deletePendingInflow = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      pendingInflows: prev.pendingInflows.filter((i) => i.id !== id),
    }));
  }, []);

  const receivePendingInflow = useCallback(
    (
      inflowId: string,
      allocations: Array<{ accountId: string; amountCents: number }>,
      purchaseIdsToMarkPurchased: string[] = []
    ) => {
      setState((prev) => {
        const inflow = prev.pendingInflows.find((i) => i.id === inflowId);
        if (!inflow || inflow.status === "RECEIVED") return prev;

        const nowIso = new Date().toISOString();
        const dateStr = nowIso.slice(0, 10);

        let nextAccounts = prev.accounts;
        const newTxs: Transaction[] = [];

        for (const alloc of allocations) {
          if (alloc.amountCents <= 0) continue;
          const tx: Transaction = {
            id: generateId("tx"),
            type: "income",
            amountCents: alloc.amountCents,
            date: dateStr,
            accountId: alloc.accountId,
            category: "Pending Inflow Received",
            note: `Received from ${inflow.source}${inflow.note ? ` — ${inflow.note}` : ""}`,
            createdAt: nowIso,
          };
          nextAccounts = applyTransactionToAccounts(nextAccounts, tx, 1);
          newTxs.push(tx);
        }

        const nextInflows = prev.pendingInflows.map((i) =>
          i.id === inflowId
            ? { ...i, status: "RECEIVED" as const, receivedAt: nowIso }
            : i
        );

        const nextPurchases =
          purchaseIdsToMarkPurchased.length > 0
            ? prev.plannedPurchases.map((p) =>
                purchaseIdsToMarkPurchased.includes(p.id)
                  ? { ...p, status: "PURCHASED" as const }
                  : p
              )
            : prev.plannedPurchases;

        return {
          ...prev,
          accounts: nextAccounts,
          transactions: [...newTxs, ...prev.transactions],
          pendingInflows: nextInflows,
          plannedPurchases: nextPurchases,
        };
      });
    },
    []
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const exportStateJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importStateJson = useCallback((jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText);
      const migrated = validateAndMigrateState(parsed);
      setState(migrated);
      saveStateToStorage(migrated);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to parse JSON.",
      };
    }
  }, []);

  const resetAllData = useCallback(() => {
    clearStateStorage();
    setState(createEmptyState());
  }, []);

  const activeCashCents = useMemo(() => {
    return state.accounts
      .filter((a) => !a.archived)
      .reduce((sum, a) => sum + a.balanceCents, 0);
  }, [state.accounts]);

  const dailyExpenseBalanceCents = useMemo(() => {
    return state.accounts
      .filter((a) => !a.archived && a.role === "daily_expense")
      .reduce((sum, a) => sum + a.balanceCents, 0);
  }, [state.accounts]);

  const dailyPace = useMemo(() => {
    return calculateDailyPace(dailyExpenseBalanceCents, state.paySchedule);
  }, [dailyExpenseBalanceCents, state.paySchedule]);

  const pendingInflowsTotalCents = useMemo(() => {
    return state.pendingInflows
      .filter((i) => i.status === "WAITING ON EXTERNAL PARTY")
      .reduce((sum, i) => sum + i.amountCents, 0);
  }, [state.pendingInflows]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      hydrated,
      dailyPace,
      activeCashCents,
      pendingInflowsTotalCents,
      addAccount,
      updateAccount,
      archiveAccount,
      deleteAccount,
      addCutoff,
      updateCutoff,
      deleteCutoff,
      setDelayBufferDays,
      applySemiMonthlyPreset,
      addAllocationRule,
      updateAllocationRule,
      deleteAllocationRule,
      addBill,
      updateBill,
      deleteBill,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addPlannedPurchase,
      updatePlannedPurchase,
      deletePlannedPurchase,
      addPendingInflow,
      updatePendingInflow,
      deletePendingInflow,
      receivePendingInflow,
      updateSettings,
      exportStateJson,
      importStateJson,
      resetAllData,
    }),
    [
      state,
      hydrated,
      dailyPace,
      activeCashCents,
      pendingInflowsTotalCents,
      addAccount,
      updateAccount,
      archiveAccount,
      deleteAccount,
      addCutoff,
      updateCutoff,
      deleteCutoff,
      setDelayBufferDays,
      applySemiMonthlyPreset,
      addAllocationRule,
      updateAllocationRule,
      deleteAllocationRule,
      addBill,
      updateBill,
      deleteBill,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addPlannedPurchase,
      updatePlannedPurchase,
      deletePlannedPurchase,
      addPendingInflow,
      updatePendingInflow,
      deletePendingInflow,
      receivePendingInflow,
      updateSettings,
      exportStateJson,
      importStateJson,
      resetAllData,
    ]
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
