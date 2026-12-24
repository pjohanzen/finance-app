"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Plus,
  ArrowLeftRight,
  Pencil,
  Shield,
  ChevronRight,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { ACCOUNT_ROLE_META, Account } from "@/types/finance";
import { OnboardingGuide } from "@/components/OnboardingGuide";
import { AccountModal } from "@/components/AccountModal";
import { QuickLogMode } from "@/components/QuickLogSheet";
import { Money } from "@/components/ui/Money";
import { GroupedList } from "@/components/ui/GroupedList";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

interface DashboardViewProps {
  onNavigate: (tab: string) => void;
  onOpenSettings: () => void;
  onOpenQuickLog: (mode?: QuickLogMode) => void;
}

export function DashboardView({
  onNavigate,
  onOpenSettings,
  onOpenQuickLog,
}: DashboardViewProps) {
  const { state, dailyPace, activeCashCents, pendingInflowsTotalCents } =
    useFinance();

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>(
    {}
  );

  const activeAccounts = useMemo(
    () => state.accounts.filter((a) => !a.archived),
    [state.accounts]
  );
  const archivedAccounts = useMemo(
    () => state.accounts.filter((a) => a.archived),
    [state.accounts]
  );

  const breakdown = useMemo(() => {
    const bills = activeAccounts
      .filter((a) => a.role === "bills")
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
    const daily = activeAccounts
      .filter((a) => a.role === "daily_expense")
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
    const protectedSav = activeAccounts
      .filter(
        (a) => a.role === "emergency_savings" || a.role === "goal_reserve"
      )
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
    const discretionary = activeAccounts
      .filter((a) => a.role === "discretionary")
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
    const payroll = activeAccounts
      .filter((a) => a.role === "payroll_source")
      .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);

    const totalPos = bills + daily + protectedSav + discretionary + payroll;
    return [
      { label: "Protected", cents: protectedSav, barClass: "bg-[var(--apple-green)]" },
      { label: "Daily", cents: daily, barClass: "bg-[var(--apple-blue)]" },
      { label: "Bills", cents: bills, barClass: "bg-[var(--apple-orange)]" },
      { label: "Wants", cents: discretionary, barClass: "bg-[var(--apple-text-secondary)]" },
      { label: "Payroll", cents: payroll, barClass: "bg-[var(--apple-fill)]" },
    ].map((seg) => ({
      ...seg,
      pct: totalPos > 0 ? (seg.cents / totalPos) * 100 : 0,
    }));
  }, [activeAccounts]);

  const groupedAccounts = useMemo(() => {
    const visible = showArchived ? state.accounts : activeAccounts;
    const byId = new Map(visible.map((a) => [a.id, a]));
    const roots = visible.filter((a) => !a.parentId || !byId.has(a.parentId));
    const childrenByParent = new Map<string, Account[]>();

    for (const acc of visible) {
      if (acc.parentId && byId.has(acc.parentId)) {
        const list = childrenByParent.get(acc.parentId) ?? [];
        list.push(acc);
        childrenByParent.set(acc.parentId, list);
      }
    }

    return roots.map((root) => ({
      root,
      stashes: childrenByParent.get(root.id) ?? [],
    }));
  }, [state.accounts, activeAccounts, showArchived]);

  const pendingCount = state.pendingInflows.filter(
    (i) => i.status === "WAITING ON EXTERNAL PARTY"
  ).length;

  const toggleExpand = (id: string) => {
    setExpandedParents((prev) => ({
      ...prev,
      [id]: !(prev[id] ?? true),
    }));
  };

  const openNewAccount = () => {
    setEditingAccount(null);
    setAccountModalOpen(true);
  };

  const openEditAccount = (acc: Account) => {
    setEditingAccount(acc);
    setAccountModalOpen(true);
  };

  if (state.accounts.length === 0) {
    return (
      <>
        <OnboardingGuide
          onAddAccount={openNewAccount}
          onGoToSchedule={() => onNavigate("bills")}
          onOpenImport={onOpenSettings}
        />
        <AccountModal
          open={accountModalOpen}
          editingAccount={editingAccount}
          onClose={() => setAccountModalOpen(false)}
        />
      </>
    );
  }

  return (
    <div className="space-y-6">
      {/* Apple Wallet-Inspired Top Summary Strip */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Hero Daily Spending Pace Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-6 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
                Daily Spending Pace
              </span>
              {dailyPace.hasSchedule && (
                <StatusBadge
                  variant={
                    dailyPace.dailyPaceCents > 0 ? "positive" : "negative"
                  }
                >
                  {dailyPace.effectiveDays}d left
                </StatusBadge>
              )}
            </div>

            {dailyPace.hasSchedule ? (
              <div className="mt-4">
                <div className="flex items-baseline gap-2">
                  <Money
                    cents={dailyPace.dailyPaceCents}
                    size="hero"
                    animate
                    tone={
                      dailyPace.dailyPaceCents > 0 ? "default" : "negative"
                    }
                  />
                  <span className="text-sm font-medium text-[var(--apple-text-secondary)]">
                    / day
                  </span>
                </div>
                <p className="mt-3 text-xs text-[var(--apple-text-secondary)]">
                  <Money
                    cents={dailyPace.dailyBalanceCents}
                    size="xs"
                    tone="muted"
                    animate
                  />{" "}
                  daily pool ÷ {dailyPace.effectiveDays} days (
                  {dailyPace.daysUntilNextPay}d to{" "}
                  {dailyPace.nextCutoff?.label} +{" "}
                  {state.paySchedule.delayBufferDays}d buffer)
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-1.5">
                <div className="text-lg font-semibold text-[var(--apple-text)]">
                  Pay schedule not configured
                </div>
                <p className="text-xs text-[var(--apple-text-secondary)]">
                  Set your monthly pay dates to calculate your live daily pace.
                </p>
                <button
                  onClick={() => onNavigate("bills")}
                  className="pt-1 text-xs font-medium text-[var(--apple-blue)] hover:opacity-80"
                >
                  Configure pay schedule →
                </button>
              </div>
            )}
          </div>

          {/* Allocation Progress Bar */}
          <div className="mt-6 border-t border-[var(--apple-divider)] pt-4">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--apple-fill-subtle)]">
              {breakdown.map(
                (seg) =>
                  seg.pct > 0 && (
                    <motion.div
                      key={seg.label}
                      layout
                      transition={APPLE_SPRING}
                      className={seg.barClass}
                      style={{ width: `${seg.pct}%` }}
                      title={`${seg.label}: ${seg.pct.toFixed(1)}%`}
                    />
                  )
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
              {breakdown.map((seg) => (
                <div key={seg.label} className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${seg.barClass}`}
                  />
                  <span className="text-[11px] text-[var(--apple-text-secondary)]">
                    {seg.label}
                  </span>
                  <Money cents={seg.cents} size="xs" animate />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Secondary Wallet Cards: Total Active Cash + Pending Inflows */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
          <div className="flex flex-col justify-between rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
              Total Active Cash
            </span>
            <div className="mt-3">
              <Money cents={activeCashCents} size="lg" animate />
            </div>
            <div className="mt-2 text-xs text-[var(--apple-text-secondary)]">
              {activeAccounts.length} active account
              {activeAccounts.length === 1 ? "" : "s"} &amp; stash
              {activeAccounts.length === 1 ? "" : "es"}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("planned")}
            className="flex flex-col justify-between rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-5 text-left transition hover:bg-[var(--apple-hover)] active:scale-[0.98]"
          >
            <div className="flex w-full items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
                Pending Inflows
              </span>
              <ChevronRight
                className="h-4 w-4 text-[var(--apple-text-secondary)]"
                strokeWidth={1.75}
              />
            </div>
            <div className="mt-3">
              <Money
                cents={pendingInflowsTotalCents}
                size="lg"
                animate
                tone={pendingInflowsTotalCents > 0 ? "warning" : "muted"}
              />
            </div>
            <div className="mt-2 text-xs text-[var(--apple-text-secondary)]">
              {pendingCount} waiting · excluded from spendable cash
            </div>
          </button>
        </div>
      </div>

      {/* Inset Grouped Accounts & Stashes List (with Spring Expandable Sub-Stashes) */}
      <GroupedList
        title="Accounts & Stashes"
        headerRight={
          <div className="flex items-center gap-2">
            {archivedAccounts.length > 0 && (
              <button
                onClick={() => setShowArchived((s) => !s)}
                className="text-xs font-medium text-[var(--apple-text-secondary)] hover:text-[var(--apple-text)]"
              >
                {showArchived
                  ? "Hide archived"
                  : `Archived (${archivedAccounts.length})`}
              </button>
            )}
            <button
              onClick={() => onOpenQuickLog("transfer")}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--apple-fill-subtle)] px-3 py-1 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-95"
            >
              <ArrowLeftRight className="h-3 w-3" strokeWidth={1.75} />
              Transfer
            </button>
            <button
              onClick={openNewAccount}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--apple-blue-subtle)] px-3 py-1 text-xs font-medium text-[var(--apple-blue)] transition hover:opacity-85 active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Add
            </button>
          </div>
        }
      >
        {groupedAccounts.map(({ root, stashes }, groupIdx) => {
          const meta = ACCOUNT_ROLE_META[root.role];
          const isExpanded = expandedParents[root.id] ?? true;
          const hasStashes = stashes.length > 0;
          const groupTotalCents =
            root.balanceCents +
            stashes.reduce((s, st) => s + st.balanceCents, 0);
          const holdTarget = root.temporaryHoldTargetAccountId
            ? state.accounts.find(
                (a) => a.id === root.temporaryHoldTargetAccountId
              )
            : null;

          return (
            <div
              key={root.id}
              className={`${
                groupIdx > 0 ? "border-t border-[var(--apple-divider)]" : ""
              } ${root.archived ? "opacity-55" : ""}`}
            >
              {/* Parent / Standalone Account Row */}
              <div className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--apple-hover)]">
                <div
                  className={`flex min-w-0 flex-1 items-center gap-2.5 ${
                    hasStashes ? "cursor-pointer select-none" : ""
                  }`}
                  onClick={hasStashes ? () => toggleExpand(root.id) : undefined}
                >
                  {hasStashes && (
                    <motion.span
                      animate={{ rotate: isExpanded ? 90 : 0 }}
                      transition={APPLE_SPRING}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--apple-text-secondary)]"
                    >
                      <ChevronRight className="h-4 w-4" strokeWidth={2} />
                    </motion.span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[15px] font-medium text-[var(--apple-text)]">
                        {root.name}
                      </span>
                      <StatusBadge
                        variant={meta.isProtected ? "positive" : "neutral"}
                        dot
                      >
                        {meta.label}
                      </StatusBadge>
                      {meta.isProtected && (
                        <Shield
                          className="h-3.5 w-3.5 text-[var(--apple-green)]"
                          strokeWidth={1.75}
                        />
                      )}
                      {hasStashes && (
                        <span className="text-[11px] text-[var(--apple-text-secondary)]">
                          · {stashes.length} stash
                          {stashes.length === 1 ? "" : "es"}
                        </span>
                      )}
                    </div>
                    {root.temporaryHoldNote && (
                      <div className="mt-0.5 text-xs text-[var(--apple-orange)]">
                        Hold: {root.temporaryHoldNote}
                        {holdTarget ? ` → ${holdTarget.name}` : ""}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="text-right">
                    <Money cents={root.balanceCents} size="md" animate />
                    {hasStashes && (
                      <div className="mt-0.5 text-[11px] text-[var(--apple-text-secondary)]">
                        Total:{" "}
                        <Money
                          cents={groupTotalCents}
                          size="xs"
                          tone="muted"
                          animate
                        />
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => openEditAccount(root)}
                    aria-label={`Edit ${root.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-fill-subtle)] hover:text-[var(--apple-text)] active:scale-95"
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              {/* Smoothly Expandable Sub-Stashes */}
              <AnimatePresence initial={false}>
                {hasStashes && isExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={APPLE_SPRING}
                    className="overflow-hidden"
                  >
                    {stashes.map((stash) => {
                      const sMeta = ACCOUNT_ROLE_META[stash.role];
                      const sHoldTarget = stash.temporaryHoldTargetAccountId
                        ? state.accounts.find(
                            (a) => a.id === stash.temporaryHoldTargetAccountId
                          )
                        : null;

                      return (
                        <div
                          key={stash.id}
                          className="relative flex min-h-[48px] items-center justify-between gap-3 py-2.5 pl-12 pr-4 transition hover:bg-[var(--apple-hover)] before:pointer-events-none before:absolute before:left-12 before:right-0 before:top-0 before:h-[1px] before:bg-[var(--apple-divider)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm text-[var(--apple-text)]">
                                {stash.name}
                              </span>
                              <StatusBadge
                                variant={
                                  sMeta.isProtected ? "positive" : "neutral"
                                }
                                dot
                              >
                                {sMeta.label}
                              </StatusBadge>
                            </div>
                            {stash.temporaryHoldNote && (
                              <div className="mt-0.5 text-xs text-[var(--apple-orange)]">
                                Hold: {stash.temporaryHoldNote}
                                {sHoldTarget ? ` → ${sHoldTarget.name}` : ""}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
                            <Money
                              cents={stash.balanceCents}
                              size="sm"
                              animate
                            />
                            <button
                              onClick={() => openEditAccount(stash)}
                              aria-label={`Edit ${stash.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-fill-subtle)] hover:text-[var(--apple-text)] active:scale-95"
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                strokeWidth={1.75}
                              />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </GroupedList>

      <AccountModal
        open={accountModalOpen}
        editingAccount={editingAccount}
        onClose={() => setAccountModalOpen(false)}
      />
    </div>
  );
}
