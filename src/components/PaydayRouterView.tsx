"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  AlertTriangle,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { parsePayoutFromEmail } from "@/lib/emailParser";
import { detectCurrentCutoff } from "@/lib/paySchedule";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import {
  centsToInputValue,
  formatMoney,
  parseAmountToCents,
  todayISODate,
} from "@/lib/currency";
import { Money } from "@/components/ui/Money";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

interface PaydayRouterViewProps {
  onNavigate: (tab: string) => void;
}

function TactileCheck({ checked }: { checked: boolean }) {
  return (
    <motion.span
      animate={{
        scale: checked ? [1, 1.15, 1] : 1,
        backgroundColor: checked ? "var(--apple-green)" : "transparent",
        borderColor: checked ? "var(--apple-green)" : "var(--apple-divider)",
      }}
      transition={APPLE_SPRING}
      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px]"
    >
      {checked && (
        <motion.span
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={APPLE_SPRING}
        >
          <Check className="h-3 w-3 text-white" strokeWidth={2.75} />
        </motion.span>
      )}
    </motion.span>
  );
}

export function PaydayRouterView({ onNavigate }: PaydayRouterViewProps) {
  const { state, addTransaction, deleteTransaction } = useFinance();
  const { showToast } = useUndoToast();
  const { currencySymbol, locale } = state.settings;

  const activeAccounts = useMemo(
    () => state.accounts.filter((a) => !a.archived),
    [state.accounts]
  );

  const accountById = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  const defaultPayrollSource = useMemo(
    () =>
      activeAccounts.find((a) => a.role === "payroll_source") ??
      activeAccounts[0] ??
      null,
    [activeAccounts]
  );

  const defaultBillsAccount = useMemo(
    () =>
      activeAccounts.find((a) => a.role === "bills") ??
      defaultPayrollSource ??
      null,
    [activeAccounts, defaultPayrollSource]
  );

  const [rawEmail, setRawEmail] = useState("");
  const [parseFeedback, setParseFeedback] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);
  const [payoutInput, setPayoutInput] = useState("");
  const [cutoffId, setCutoffId] = useState("");
  const [sourceAccountId, setSourceAccountId] = useState("");
  const [billsPayAccountId, setBillsPayAccountId] = useState("");
  const [payoutDate, setPayoutDate] = useState(todayISODate());
  const [confirmedTxMap, setConfirmedTxMap] = useState<Record<string, string>>(
    {}
  );

  useEffect(() => {
    if (!cutoffId && state.paySchedule.cutoffs.length > 0) {
      const detected = detectCurrentCutoff(state.paySchedule);
      setCutoffId(detected?.id ?? state.paySchedule.cutoffs[0].id);
    }
  }, [cutoffId, state.paySchedule]);

  useEffect(() => {
    if (!sourceAccountId && defaultPayrollSource) {
      setSourceAccountId(defaultPayrollSource.id);
    }
    if (!billsPayAccountId && defaultBillsAccount) {
      setBillsPayAccountId(defaultBillsAccount.id);
    }
  }, [
    sourceAccountId,
    billsPayAccountId,
    defaultPayrollSource,
    defaultBillsAccount,
  ]);

  const payoutCents = useMemo(() => {
    const parsed = parseAmountToCents(payoutInput);
    return parsed && parsed > 0 ? parsed : 0;
  }, [payoutInput]);

  const plan = useMemo(() => {
    return calculateCutoffAllocation({
      payoutCents,
      cutoffId,
      bills: state.bills,
      rules: state.allocationRules,
      accounts: state.accounts,
    });
  }, [
    payoutCents,
    cutoffId,
    state.bills,
    state.allocationRules,
    state.accounts,
  ]);

  const handleParseEmail = () => {
    const res = parsePayoutFromEmail(rawEmail, state.settings.emailRegexPattern);
    if (res.success && res.amountCents) {
      setPayoutInput(centsToInputValue(res.amountCents));
      setParseFeedback({
        ok: true,
        msg: `Detected ${formatMoney(res.amountCents, currencySymbol, locale)} from "${res.matchedText}"`,
      });
    } else {
      setParseFeedback({
        ok: false,
        msg: res.error ?? "Could not extract payout amount.",
      });
    }
  };

  const toggleIncomeConfirmed = () => {
    const key = "income";
    const existingTxId = confirmedTxMap[key];
    if (existingTxId) {
      deleteTransaction(existingTxId);
      setConfirmedTxMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    if (!sourceAccountId || payoutCents <= 0) return;
    const cutoffLabel =
      state.paySchedule.cutoffs.find((c) => c.id === cutoffId)?.label ??
      "Payday";
    const tx = addTransaction({
      type: "income",
      amountCents: payoutCents,
      date: payoutDate || todayISODate(),
      accountId: sourceAccountId,
      category: "Payroll",
      note: `${cutoffLabel} payout received`,
      cutoffId: cutoffId || null,
    });
    setConfirmedTxMap((prev) => ({ ...prev, [key]: tx.id }));
    showToast({
      message: `Credited +${formatMoney(payoutCents, currencySymbol, locale)}`,
      onUndo: () => {
        deleteTransaction(tx.id);
        setConfirmedTxMap((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
    });
  };

  const toggleTransferConfirmed = (
    ruleId: string,
    targetAccountId: string,
    targetName: string,
    amountCents: number,
    note: string
  ) => {
    const key = `transfer_${ruleId}`;
    const existingTxId = confirmedTxMap[key];
    if (existingTxId) {
      deleteTransaction(existingTxId);
      setConfirmedTxMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    if (
      !sourceAccountId ||
      amountCents <= 0 ||
      sourceAccountId === targetAccountId
    )
      return;
    const tx = addTransaction({
      type: "transfer",
      amountCents,
      date: payoutDate || todayISODate(),
      accountId: sourceAccountId,
      toAccountId: targetAccountId,
      category: "Payday Routing",
      note: `Payday allocation (${note})`,
      cutoffId: cutoffId || null,
    });
    setConfirmedTxMap((prev) => ({ ...prev, [key]: tx.id }));
    showToast({
      message: `Routed ${formatMoney(amountCents, currencySymbol, locale)} → ${targetName}`,
      onUndo: () => {
        deleteTransaction(tx.id);
        setConfirmedTxMap((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
    });
  };

  const toggleBillConfirmed = (
    billId: string,
    billName: string,
    amountCents: number
  ) => {
    const key = `bill_${billId}`;
    const existingTxId = confirmedTxMap[key];
    if (existingTxId) {
      deleteTransaction(existingTxId);
      setConfirmedTxMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    const payFrom = billsPayAccountId || sourceAccountId;
    if (!payFrom || amountCents <= 0) return;
    const tx = addTransaction({
      type: "bill_paid",
      amountCents,
      date: payoutDate || todayISODate(),
      accountId: payFrom,
      category: "Bill Payment",
      note: billName,
      cutoffId: cutoffId || null,
      billId,
    });
    setConfirmedTxMap((prev) => ({ ...prev, [key]: tx.id }));
    showToast({
      message: `Paid ${billName} (−${formatMoney(amountCents, currencySymbol, locale)})`,
      onUndo: () => {
        deleteTransaction(tx.id);
        setConfirmedTxMap((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
    });
  };

  const resetChecklist = () => {
    setConfirmedTxMap({});
    setPayoutInput("");
    setRawEmail("");
    setParseFeedback(null);
  };

  if (activeAccounts.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-8 text-center">
        <div className="text-base font-semibold text-[var(--apple-text)]">
          No accounts configured yet
        </div>
        <p className="mt-1 text-sm text-[var(--apple-text-secondary)]">
          Add your Payroll Source and destination accounts on the Dashboard
          first.
        </p>
        <button
          onClick={() => onNavigate("dashboard")}
          className="mt-4 min-h-[40px] rounded-xl bg-[var(--apple-blue)] px-5 text-sm font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
        >
          Go to Dashboard
        </button>
      </div>
    );
  }

  const sourceAcc = accountById.get(sourceAccountId);
  const billsPayAcc = accountById.get(billsPayAccountId || sourceAccountId);
  const incomeConfirmed = Boolean(confirmedTxMap["income"]);
  const sourceBefore = sourceAcc
    ? incomeConfirmed
      ? sourceAcc.balanceCents - payoutCents
      : sourceAcc.balanceCents
    : 0;
  const sourceAfter = sourceBefore + payoutCents;

  return (
    <div className="space-y-6">
      {/* Top Cutoff Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {state.paySchedule.cutoffs.length > 0 &&
        state.paySchedule.cutoffs.length <= 4 ? (
          <SegmentedControl
            layoutId="payday-cutoff-wave"
            value={cutoffId}
            onChange={setCutoffId}
            options={state.paySchedule.cutoffs.map((c) => ({
              value: c.id,
              label: `${c.label} (Day ${c.dayOfMonth})`,
            }))}
          />
        ) : state.paySchedule.cutoffs.length > 4 ? (
          <select
            value={cutoffId}
            onChange={(e) => setCutoffId(e.target.value)}
            className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
          >
            {state.paySchedule.cutoffs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} (Day {c.dayOfMonth})
              </option>
            ))}
          </select>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate("bills")}
            className="rounded-xl bg-[var(--apple-blue-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--apple-blue)]"
          >
            + Configure pay cutoffs
          </button>
        )}

        {Object.keys(confirmedTxMap).length > 0 && (
          <button
            onClick={resetChecklist}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--apple-fill-subtle)] px-3.5 text-xs font-medium text-[var(--apple-text)] active:scale-95"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            New Payday Run
          </button>
        )}
      </div>

      {/* Payout Entry & Email Parser */}
      <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-5 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="space-y-3 md:col-span-6">
            <div className="rounded-2xl bg-[var(--apple-fill-subtle)] px-4 py-3">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
                Net Payout ({currencySymbol})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={payoutInput}
                onChange={(e) => setPayoutInput(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full bg-transparent text-3xl font-semibold tracking-[-0.025em] tabular-nums focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  Payroll Source
                </label>
                <select
                  value={sourceAccountId}
                  onChange={(e) => setSourceAccountId(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
                >
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                  Payout Date
                </label>
                <input
                  type="date"
                  value={payoutDate}
                  onChange={(e) => setPayoutDate(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-2 md:col-span-6">
            <label className="text-xs text-[var(--apple-text-secondary)]">
              Or paste payroll email text to auto-extract amount
            </label>
            <textarea
              rows={3}
              value={rawEmail}
              onChange={(e) => setRawEmail(e.target.value)}
              placeholder='Paste email body, e.g., "You received 25,403.86 PHP..."'
              className="flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] p-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleParseEmail}
                disabled={!rawEmail.trim()}
                className="min-h-[36px] rounded-xl bg-[var(--apple-blue)] px-4 text-xs font-medium text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-95 disabled:opacity-40"
              >
                Extract Amount
              </button>
              {parseFeedback && (
                <span
                  className={`truncate text-xs font-medium ${
                    parseFeedback.ok
                      ? "text-[var(--apple-green)]"
                      : "text-[var(--apple-red)]"
                  }`}
                >
                  {parseFeedback.msg}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tactile Payday Checklist */}
      {payoutCents <= 0 ? (
        <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-6 py-10 text-center text-sm text-[var(--apple-text-secondary)]">
          Enter a net payout amount or extract one from email text to generate
          your interactive routing checklist.
        </div>
      ) : (
        <div className="space-y-6">
          {plan.shortfallCents > 0 && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--apple-red-subtle)] px-4 py-3 text-xs font-medium text-[var(--apple-red)]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
              />
              <span>
                Net payout is short by{" "}
                <Money cents={plan.shortfallCents} size="xs" tone="negative" />{" "}
                compared to configured bills and fixed targets. Transfers were
                capped to preserve exact totals.
              </span>
            </div>
          )}

          {/* Step 1: Credit Payroll Source */}
          <GroupedList title="Step 1 · Credit Payroll Source">
            <GroupedRow onClick={toggleIncomeConfirmed}>
              <div className="flex min-w-0 items-start gap-3">
                <TactileCheck checked={incomeConfirmed} />
                <div className="min-w-0">
                  <div
                    className={`text-[15px] font-medium transition ${
                      incomeConfirmed
                        ? "text-[var(--apple-text-secondary)] line-through"
                        : "text-[var(--apple-text)]"
                    }`}
                  >
                    Credit {sourceAcc?.name ?? "Source"}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--apple-text-secondary)]">
                    <Money cents={sourceBefore} size="xs" tone="muted" />
                    <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                    <Money
                      cents={sourceAfter}
                      size="xs"
                      tone="positive"
                      animate
                    />
                  </div>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <Money
                  cents={payoutCents}
                  size="md"
                  sign="plus"
                  tone="positive"
                />
              </div>
            </GroupedRow>
          </GroupedList>

          {/* Step 2: Cutoff Transfers */}
          <GroupedList
            title={`Step 2 · Cutoff Transfers (${plan.lines.length})`}
            headerRight={
              state.allocationRules.length === 0 ? (
                <button
                  onClick={() => onNavigate("bills")}
                  className="text-xs font-medium text-[var(--apple-blue)]"
                >
                  Configure rules →
                </button>
              ) : undefined
            }
            footer={
              plan.unallocatedCents > 0
                ? `Unallocated surplus staying in Payroll Source: ${formatMoney(plan.unallocatedCents, currencySymbol, locale)}`
                : undefined
            }
          >
            {plan.lines.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[var(--apple-text-secondary)]">
                No allocation rules configured for this cutoff yet.
              </div>
            ) : (
              plan.lines.map((line) => {
                const key = `transfer_${line.ruleId}`;
                const checked = Boolean(confirmedTxMap[key]);
                const isSameAsSource = line.targetAccountId === sourceAccountId;
                const targetAcc = accountById.get(line.targetAccountId);
                const targetBefore = targetAcc
                  ? checked
                    ? targetAcc.balanceCents - line.allocatedCents
                    : targetAcc.balanceCents
                  : 0;
                const targetAfter = targetBefore + line.allocatedCents;

                return (
                  <GroupedRow
                    key={line.ruleId}
                    disabled={line.allocatedCents <= 0 || isSameAsSource}
                    onClick={() =>
                      toggleTransferConfirmed(
                        line.ruleId,
                        line.targetAccountId,
                        line.targetAccountName,
                        line.allocatedCents,
                        line.note
                      )
                    }
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <TactileCheck checked={checked} />
                      <div className="min-w-0">
                        <div
                          className={`flex flex-wrap items-center gap-1.5 text-[15px] font-medium transition ${
                            checked
                              ? "text-[var(--apple-text-secondary)] line-through"
                              : "text-[var(--apple-text)]"
                          }`}
                        >
                          <span>{sourceAcc?.name ?? "Source"}</span>
                          <ArrowRight
                            className="h-3.5 w-3.5 text-[var(--apple-text-secondary)]"
                            strokeWidth={1.75}
                          />
                          <span>{line.targetAccountName}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--apple-text-secondary)]">
                          <span>{line.note}</span>
                          <span>·</span>
                          <Money cents={targetBefore} size="xs" tone="muted" />
                          <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                          <Money cents={targetAfter} size="xs" animate />
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <Money cents={line.allocatedCents} size="md" />
                    </div>
                  </GroupedRow>
                );
              })
            )}
          </GroupedList>

          {/* Step 3: Due Bills */}
          <GroupedList
            title={`Step 3 · Due Bills (${plan.dueBills.length})`}
            headerRight={
              plan.dueBills.length > 0 ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-[var(--apple-text-secondary)]">
                    Pay from:
                  </span>
                  <select
                    value={billsPayAccountId}
                    onChange={(e) => setBillsPayAccountId(e.target.value)}
                    className="rounded-lg border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-2 py-1 text-xs focus:outline-none"
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : undefined
            }
          >
            {plan.dueBills.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[var(--apple-text-secondary)]">
                No active bills assigned to this cutoff wave.
              </div>
            ) : (
              plan.dueBills.map((bill) => {
                const key = `bill_${bill.id}`;
                const checked = Boolean(confirmedTxMap[key]);
                const payAccBefore = billsPayAcc
                  ? checked
                    ? billsPayAcc.balanceCents + bill.amountCents
                    : billsPayAcc.balanceCents
                  : 0;
                const payAccAfter = payAccBefore - bill.amountCents;

                return (
                  <GroupedRow
                    key={bill.id}
                    onClick={() =>
                      toggleBillConfirmed(bill.id, bill.name, bill.amountCents)
                    }
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <TactileCheck checked={checked} />
                      <div className="min-w-0">
                        <div
                          className={`text-[15px] font-medium transition ${
                            checked
                              ? "text-[var(--apple-text-secondary)] line-through"
                              : "text-[var(--apple-text)]"
                          }`}
                        >
                          {bill.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--apple-text-secondary)]">
                          <span>
                            {bill.isInstallment &&
                            typeof bill.remainingMonths === "number"
                              ? `${bill.remainingMonths} mo left`
                              : "Recurring"}
                          </span>
                          <span>·</span>
                          <Money cents={payAccBefore} size="xs" tone="muted" />
                          <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                          <Money
                            cents={payAccAfter}
                            size="xs"
                            tone={payAccAfter < 0 ? "negative" : "default"}
                            animate
                          />
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <Money
                        cents={bill.amountCents}
                        size="md"
                        sign="minus"
                        tone="negative"
                      />
                    </div>
                  </GroupedRow>
                );
              })
            )}
          </GroupedList>
        </div>
      )}
    </div>
  );
}
