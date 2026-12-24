"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Plus,
  Trash2,
  ArrowDownToLine,
  ArrowRight,
  ShieldAlert,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { evaluatePurchase } from "@/lib/purchaseEvaluator";
import {
  centsToInputValue,
  formatMoney,
  parseAmountToCents,
} from "@/lib/currency";
import { PendingInflow } from "@/types/finance";
import { Money } from "@/components/ui/Money";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { SheetModal } from "@/components/ui/SheetModal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

type OpenPurchaseStatus = "PLANNED" | "WAITING";
const PURCHASE_STATUSES: OpenPurchaseStatus[] = ["PLANNED", "WAITING"];

export function PlannedAndInflowsView() {
  const {
    state,
    dailyPace,
    addPlannedPurchase,
    updatePlannedPurchase,
    deletePlannedPurchase,
    addPendingInflow,
    deletePendingInflow,
    receivePendingInflow,
    updateSettings,
  } = useFinance();
  const { showToast } = useUndoToast();

  const { currencySymbol, locale, minDailyPaceCents } = state.settings;
  const activeAccounts = useMemo(
    () => state.accounts.filter((a) => !a.archived),
    [state.accounts]
  );
  const accountById = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  // Compute smart slider max based on user's spendable pools (Discretionary + Daily * 1.25, min 10,000 units)
  const spendableMaxCents = useMemo(() => {
    const disc = activeAccounts
      .filter((a) => a.role === "discretionary")
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
    const daily = activeAccounts
      .filter((a) => a.role === "daily_expense")
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
    const dynamicMax = Math.ceil(((disc + daily) * 1.35) / 10000) * 10000;
    return Math.max(1000000, dynamicMax); // at least 10,000.00
  }, [activeAccounts]);

  // Interactive Affordability Simulator state
  const [simAmountInput, setSimAmountInput] = useState("0");
  const [simLabel, setSimLabel] = useState("Purchase Simulation");

  // Planned purchase form
  const [itemName, setItemName] = useState("");
  const [itemAmount, setItemAmount] = useState("");
  const [itemStatus, setItemStatus] =
    useState<OpenPurchaseStatus>("PLANNED");
  const [itemNote, setItemNote] = useState("");

  // Pending inflow form
  const [inflowSource, setInflowSource] = useState("");
  const [inflowAmount, setInflowAmount] = useState("");
  const [inflowDate, setInflowDate] = useState("");
  const [inflowNote, setInflowNote] = useState("");

  // Receive & Route Sheet
  const [receivingInflow, setReceivingInflow] = useState<PendingInflow | null>(
    null
  );
  const [routeSplits, setRouteSplits] = useState<
    Array<{ accountId: string; amountInput: string }>
  >([]);
  const [selectedPurchaseIds, setSelectedPurchaseIds] = useState<string[]>([]);
  const [routeError, setRouteError] = useState<string | null>(null);

  const simAmountCents = useMemo(() => {
    const parsed = parseAmountToCents(simAmountInput);
    return parsed && parsed > 0 ? parsed : 0;
  }, [simAmountInput]);

  const evaluation = useMemo(() => {
    return evaluatePurchase({
      itemAmountCents: simAmountCents,
      accounts: state.accounts,
      dailyPace,
      minDailyPaceCents,
    });
  }, [simAmountCents, state.accounts, dailyPace, minDailyPaceCents]);

  // Color-shifting Apple Card ring state (Green -> Orange -> Red)
  const ringTone = useMemo(() => {
    if (
      evaluation.verdict === "HOLD_PROTECTED_REQUIRED" ||
      evaluation.verdict === "HOLD_DAILY_THRESHOLD"
    ) {
      return {
        stroke: "var(--apple-red)",
        badge: "negative" as const,
        label: "Hold Until Next Cutoff",
      };
    }
    if (evaluation.verdict === "AFFORDABLE_WITH_DAILY_SPLIT") {
      return {
        stroke: "var(--apple-orange)",
        badge: "warning" as const,
        label: "Uses Daily Pool",
      };
    }
    return {
      stroke: "var(--apple-green)",
      badge: "positive" as const,
      label: simAmountCents === 0 ? "Healthy Pace" : "Covered by Wants",
    };
  }, [evaluation.verdict, simAmountCents]);

  const paceRatio = useMemo(() => {
    if (dailyPace.dailyPaceCents <= 0) return 0;
    return Math.max(
      0,
      Math.min(1, evaluation.newDailyPaceCents / dailyPace.dailyPaceCents)
    );
  }, [evaluation.newDailyPaceCents, dailyPace.dailyPaceCents]);

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - paceRatio);

  const handleAddPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseAmountToCents(itemAmount);
    if (!itemName.trim() || !cents || cents <= 0) return;
    addPlannedPurchase({
      name: itemName.trim(),
      amountCents: cents,
      status: itemStatus,
      note: itemNote.trim() || undefined,
    });
    setItemName("");
    setItemAmount("");
    setItemNote("");
  };

  const handleAddInflow = (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseAmountToCents(inflowAmount);
    if (!inflowSource.trim() || !cents || cents <= 0) return;
    addPendingInflow({
      source: inflowSource.trim(),
      amountCents: cents,
      expectedDate: inflowDate || undefined,
      note: inflowNote.trim() || undefined,
    });
    setInflowSource("");
    setInflowAmount("");
    setInflowDate("");
    setInflowNote("");
  };

  const openReceiveModal = (inflow: PendingInflow) => {
    setReceivingInflow(inflow);
    setRouteSplits(
      activeAccounts.length > 0
        ? [
            {
              accountId: activeAccounts[0].id,
              amountInput: centsToInputValue(inflow.amountCents),
            },
          ]
        : []
    );
    setSelectedPurchaseIds([]);
    setRouteError(null);
  };

  const handleConfirmReceive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingInflow) return;
    const allocations = routeSplits
      .map((s) => ({
        accountId: s.accountId,
        amountCents: parseAmountToCents(s.amountInput) ?? 0,
      }))
      .filter((a) => a.accountId && a.amountCents > 0);

    const totalAllocated = allocations.reduce((s, a) => s + a.amountCents, 0);
    if (allocations.length === 0) {
      setRouteError("Add at least one account with a positive amount.");
      return;
    }
    if (totalAllocated > receivingInflow.amountCents) {
      setRouteError(
        `Total routed (${formatMoney(totalAllocated, currencySymbol, locale)}) exceeds inflow (${formatMoney(receivingInflow.amountCents, currencySymbol, locale)}).`
      );
      return;
    }

    const result = receivePendingInflow({
      id: receivingInflow.id,
      receivedCents: totalAllocated,
      splits: allocations,
      purchases: selectedPurchaseIds.map((purchaseId) => ({
        purchaseId,
        accountId: allocations[0].accountId,
      })),
    });
    if (!result.ok) {
      setRouteError(result.error);
      return;
    }
    showToast({
      message: `Received ${formatMoney(totalAllocated, currencySymbol, locale)} from ${receivingInflow.source}`,
    });
    setReceivingInflow(null);
  };

  const waitingInflows = state.pendingInflows.filter(
    (i) => i.status !== "COMPLETED"
  );
  const receivedInflows = state.pendingInflows.filter(
    (i) => i.status === "COMPLETED"
  );

  return (
    <div className="space-y-6">
      {/* Apple Card-Inspired Interactive Affordability Simulator */}
      <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          {/* Interactive Color-Shifting Pace Ring */}
          <div className="flex shrink-0 flex-col items-center justify-center">
            <div className="relative flex h-32 w-32 items-center justify-center">
              <svg className="h-32 w-32 -rotate-90" viewBox="0 0 110 110">
                <circle
                  cx="55"
                  cy="55"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--apple-fill-subtle)"
                  strokeWidth="9"
                />
                <motion.circle
                  cx="55"
                  cy="55"
                  r={ringRadius}
                  fill="none"
                  stroke={ringTone.stroke}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  animate={{ strokeDashoffset: ringOffset }}
                  transition={APPLE_SPRING}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
                  New Pace
                </span>
                <Money
                  cents={evaluation.newDailyPaceCents}
                  size="sm"
                  animate
                  tone={
                    ringTone.badge === "negative"
                      ? "negative"
                      : ringTone.badge === "warning"
                      ? "warning"
                      : "default"
                  }
                />
                <span className="text-[10px] text-[var(--apple-text-secondary)]">
                  / day
                </span>
              </div>
            </div>
            <div className="mt-2">
              <StatusBadge variant={ringTone.badge}>
                {ringTone.label}
              </StatusBadge>
            </div>
          </div>

          {/* Interactive Slider + Controls */}
          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold tracking-tight text-[var(--apple-text)]">
                  {simLabel || "Can I Afford This?"}
                </h2>
                <p className="text-xs text-[var(--apple-text-secondary)]">
                  Drag the slider or type a price to simulate daily pace impact.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[var(--apple-text-secondary)]">
                  Min Guardrail:
                </span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={Math.round(minDailyPaceCents / 100)}
                  onChange={(e) => {
                    const c = parseAmountToCents(e.target.value);
                    updateSettings({ minDailyPaceCents: Math.max(0, c ?? 0) });
                  }}
                  className="w-20 rounded-lg border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-2 py-1 text-right text-xs font-medium tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
            </div>

            {/* Price Input + Interactive Range Slider */}
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <Money cents={simAmountCents} size="lg" animate />
                <input
                  type="number"
                  step="10"
                  min="0"
                  value={simAmountInput}
                  onChange={(e) => setSimAmountInput(e.target.value)}
                  aria-label="Simulated purchase price"
                  className="w-32 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 py-1.5 text-right text-sm font-medium tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={0}
                max={spendableMaxCents}
                step={5000}
                value={Math.min(simAmountCents, spendableMaxCents)}
                onChange={(e) => {
                  const cents = Number(e.target.value);
                  setSimAmountInput((cents / 100).toFixed(0));
                }}
                className="apple-slider w-full"
              />
            </div>

            {/* Live Breakdown Metrics */}
            <div className="grid grid-cols-3 gap-3 border-t border-[var(--apple-divider)] pt-3">
              <div>
                <div className="text-[11px] text-[var(--apple-text-secondary)]">
                  From Wants
                </div>
                <div className="mt-0.5">
                  <Money
                    cents={evaluation.coveredByDiscretionaryCents}
                    size="sm"
                    animate
                  />
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--apple-text-secondary)]">
                  Daily Shortfall
                </div>
                <div className="mt-0.5">
                  <Money
                    cents={evaluation.shortfallFromDailyCents}
                    size="sm"
                    animate
                    tone={
                      evaluation.shortfallFromDailyCents > 0
                        ? "warning"
                        : "muted"
                    }
                  />
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--apple-text-secondary)]">
                  Current Pace
                </div>
                <div className="mt-0.5">
                  <Money
                    cents={evaluation.currentDailyPaceCents}
                    size="sm"
                    tone="muted"
                  />
                </div>
              </div>
            </div>

            {evaluation.warning && (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--apple-red-subtle)] px-3 py-2 text-xs font-medium text-[var(--apple-red)]">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                />
                <span>{evaluation.recommendation}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Planned Purchases & Pending External Inflows */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Planned / Wishlist Items */}
        <div className="space-y-3">
          <GroupedList title={`Planned & Wishlist (${state.plannedPurchases.length})`}>
            <form
              onSubmit={handleAddPurchase}
              className="space-y-2.5 border-b border-[var(--apple-divider)] p-4"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="Item name"
                  className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs sm:col-span-2 focus:border-[var(--apple-blue)] focus:outline-none"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={itemAmount}
                  onChange={(e) => setItemAmount(e.target.value)}
                  placeholder={`Price (${currencySymbol})`}
                  className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={itemStatus}
                  onChange={(e) =>
                    setItemStatus(e.target.value as OpenPurchaseStatus)
                  }
                  className="min-h-[36px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-2.5 text-xs focus:outline-none"
                >
                  {PURCHASE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={itemNote}
                  onChange={(e) => setItemNote(e.target.value)}
                  placeholder="Optional note"
                  className="min-h-[36px] flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[var(--apple-blue)] px-3.5 text-xs font-medium text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Add
                </button>
              </div>
            </form>

            {state.plannedPurchases.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--apple-text-secondary)]">
                No planned purchases yet.
              </div>
            ) : (
              state.plannedPurchases.map((item) => {
                const ev = evaluatePurchase({
                  itemAmountCents: item.amountCents,
                  accounts: state.accounts,
                  dailyPace,
                  minDailyPaceCents,
                });
                const isHold =
                  ev.verdict === "HOLD_DAILY_THRESHOLD" ||
                  ev.verdict === "HOLD_PROTECTED_REQUIRED";

                return (
                  <GroupedRow key={item.id}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-[var(--apple-text)]">
                          {item.name}
                        </span>
                        {item.status !== "PURCHASED" && (
                          <StatusBadge
                            variant={
                              ev.verdict === "AFFORDABLE_DISCRETIONARY"
                                ? "positive"
                                : isHold
                                ? "negative"
                                : "warning"
                            }
                          >
                            {ev.verdict === "AFFORDABLE_DISCRETIONARY"
                              ? "Wants OK"
                              : isHold
                              ? "Hold"
                              : "Daily Split"}
                          </StatusBadge>
                        )}
                      </div>
                      {item.note && (
                        <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                          {item.note}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Money cents={item.amountCents} size="sm" />
                      <select
                        value={item.status}
                        onChange={(e) =>
                          updatePlannedPurchase(item.id, {
                            status: e.target.value as OpenPurchaseStatus,
                          })
                        }
                        className="rounded-lg border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-1.5 py-1 text-[11px] focus:outline-none"
                      >
                        {PURCHASE_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setSimLabel(item.name);
                          setSimAmountInput(
                            centsToInputValue(item.amountCents)
                          );
                        }}
                        className="rounded-full bg-[var(--apple-blue-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--apple-blue)] active:scale-95"
                      >
                        Simulate
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePlannedPurchase(item.id)}
                        className="rounded-full p-1 text-[var(--apple-text-secondary)] hover:text-[var(--apple-red)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  </GroupedRow>
                );
              })
            )}
          </GroupedList>
        </div>

        {/* Pending External Inflows */}
        <div className="space-y-3">
          <GroupedList
            title={`Pending External Inflows (${waitingInflows.length})`}
            headerRight={
              <StatusBadge variant="warning">Excluded from cash</StatusBadge>
            }
          >
            <form
              onSubmit={handleAddInflow}
              className="space-y-2.5 border-b border-[var(--apple-divider)] p-4"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={inflowSource}
                  onChange={(e) => setInflowSource(e.target.value)}
                  placeholder="Client / External party"
                  className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs sm:col-span-2 focus:border-[var(--apple-blue)] focus:outline-none"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={inflowAmount}
                  onChange={(e) => setInflowAmount(e.target.value)}
                  placeholder={`Amount (${currencySymbol})`}
                  className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="date"
                  value={inflowDate}
                  onChange={(e) => setInflowDate(e.target.value)}
                  className="min-h-[36px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-2.5 text-xs tabular-nums focus:outline-none"
                />
                <input
                  type="text"
                  value={inflowNote}
                  onChange={(e) => setInflowNote(e.target.value)}
                  placeholder="Optional note / invoice ref"
                  className="min-h-[36px] flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[var(--apple-blue)] px-3.5 text-xs font-medium text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Track
                </button>
              </div>
            </form>

            {waitingInflows.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--apple-text-secondary)]">
                No pending external inflows.
              </div>
            ) : (
              waitingInflows.map((inf) => (
                <GroupedRow key={inf.id}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-[var(--apple-text)]">
                        {inf.source}
                      </span>
                      <StatusBadge variant="warning" dot>
                        {inf.status}
                      </StatusBadge>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                      {inf.expectedDate ? `Est: ${inf.expectedDate}` : "No ETA"}
                      {inf.note ? ` · ${inf.note}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Money cents={inf.amountCents} size="sm" tone="warning" />
                    <button
                      type="button"
                      disabled={activeAccounts.length === 0}
                      onClick={() => openReceiveModal(inf)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[var(--apple-green-subtle)] px-3 text-[11px] font-semibold text-[var(--apple-green)] transition active:scale-95 disabled:opacity-40"
                    >
                      <ArrowDownToLine className="h-3 w-3" strokeWidth={2} />
                      Receive
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePendingInflow(inf.id)}
                      className="rounded-full p-1 text-[var(--apple-text-secondary)] hover:text-[var(--apple-red)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </GroupedRow>
              ))
            )}

            {receivedInflows.length > 0 && (
              <div className="border-t border-[var(--apple-divider)] bg-[var(--apple-canvas)]/40">
                <div className="px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
                  Received ({receivedInflows.length})
                </div>
                {receivedInflows.map((inf) => (
                  <GroupedRow key={inf.id}>
                    <span className="text-xs text-[var(--apple-text-secondary)]">
                      {inf.source}
                    </span>
                    <div className="flex items-center gap-2">
                      <Money
                        cents={inf.amountCents}
                        size="xs"
                        tone="positive"
                        sign="plus"
                      />
                      <button
                        onClick={() => deletePendingInflow(inf.id)}
                        className="p-1 text-[var(--apple-text-secondary)] hover:text-[var(--apple-red)]"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                  </GroupedRow>
                ))}
              </div>
            )}
          </GroupedList>
        </div>
      </div>

      {/* Mark as Received & Route Sheet with Inline Before -> After Previews */}
      <SheetModal
        open={Boolean(receivingInflow)}
        onClose={() => setReceivingInflow(null)}
        title="Mark as Received & Route"
        subtitle={
          receivingInflow
            ? `${receivingInflow.source} · +${formatMoney(receivingInflow.amountCents, currencySymbol, locale)}`
            : undefined
        }
      >
        {receivingInflow && (
          <form onSubmit={handleConfirmReceive} className="space-y-4">
            {routeError && (
              <div className="rounded-xl bg-[var(--apple-red-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--apple-red)]">
                {routeError}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--apple-text-secondary)]">
                  Allocate across accounts
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setRouteSplits((prev) => [
                      ...prev,
                      {
                        accountId: activeAccounts[0]?.id ?? "",
                        amountInput: "0.00",
                      },
                    ])
                  }
                  className="text-xs font-medium text-[var(--apple-blue)]"
                >
                  + Add split
                </button>
              </div>

              {routeSplits.map((split, idx) => {
                const targetAcc = accountById.get(split.accountId);
                const addCents = Math.max(
                  0,
                  parseAmountToCents(split.amountInput) ?? 0
                );
                const currentBal = targetAcc?.balanceCents ?? 0;
                const newBal = currentBal + addCents;

                return (
                  <div
                    key={idx}
                    className="space-y-1.5 border-b border-[var(--apple-divider)] pb-3 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={split.accountId}
                        onChange={(e) =>
                          setRouteSplits((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, accountId: e.target.value }
                                : s
                            )
                          )
                        }
                        className="min-h-[40px] flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
                      >
                        {activeAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={split.amountInput}
                        onChange={(e) =>
                          setRouteSplits((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, amountInput: e.target.value }
                                : s
                            )
                          )
                        }
                        className="min-h-[40px] w-32 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-right text-xs font-medium tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                      />
                      {routeSplits.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setRouteSplits((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="p-1.5 text-[var(--apple-text-secondary)] hover:text-[var(--apple-red)]"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>

                    {targetAcc && (
                      <div className="flex items-center gap-1.5 pl-1 text-xs text-[var(--apple-text-secondary)]">
                        <span>{targetAcc.name}:</span>
                        <Money cents={currentBal} size="xs" tone="muted" />
                        <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                        <Money
                          cents={newBal}
                          size="xs"
                          tone={addCents > 0 ? "positive" : "default"}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {state.plannedPurchases.some((p) => p.status !== "PURCHASED") && (
              <div className="space-y-2 border-t border-[var(--apple-divider)] pt-4">
                <label className="block text-xs font-medium text-[var(--apple-text-secondary)]">
                  Optional: Mark planned purchases as purchased
                </label>
                <div className="divide-y divide-[var(--apple-divider)] overflow-hidden rounded-xl border border-[var(--apple-divider)]">
                  {state.plannedPurchases
                    .filter((p) => p.status !== "PURCHASED")
                    .map((p) => (
                      <label
                        key={p.id}
                        className="flex min-h-[40px] items-center gap-2.5 px-3 py-2 text-xs hover:bg-[var(--apple-hover)]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedPurchaseIds.includes(p.id)}
                          onChange={(e) =>
                            setSelectedPurchaseIds((prev) =>
                              e.target.checked
                                ? [...prev, p.id]
                                : prev.filter((id) => id !== p.id)
                            )
                          }
                        />
                        <span className="flex-1 text-[var(--apple-text)]">
                          {p.name}
                        </span>
                        <Money cents={p.amountCents} size="xs" />
                      </label>
                    ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-[var(--apple-divider)] pt-4">
              <button
                type="button"
                onClick={() => setReceivingInflow(null)}
                className="min-h-[40px] rounded-xl px-4 text-sm font-medium text-[var(--apple-text-secondary)] hover:bg-[var(--apple-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-[var(--apple-blue)] px-5 text-sm font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
              >
                Confirm &amp; Credit
              </button>
            </div>
          </form>
        )}
      </SheetModal>
    </div>
  );
}
