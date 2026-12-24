"use client";

import React, { useMemo, useState } from "react";
import { Code2, Plus, Trash2, Copy, Check, Download } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { AllocationRuleMode } from "@/types/finance";
import { parseAmountToCents } from "@/lib/currency";
import { generateGoogleAppsScript } from "@/lib/gasGenerator";
import { Money } from "@/components/ui/Money";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SheetModal } from "@/components/ui/SheetModal";
import { StatusBadge } from "@/components/ui/StatusBadge";

type SubTab = "bills" | "schedule";

const RULE_MODE_LABELS: Record<AllocationRuleMode, string> = {
  bills_sum: "Exact sum of due bills",
  fixed: "Fixed amount",
  percent_of_net: "% of net payout",
  percent_of_remaining: "% of remaining",
  remainder: "Remaining surplus",
};

export function BillsAndAutomationView() {
  const {
    state,
    addCutoffs,
    deleteCutoff,
    setDelayBufferDays,
    addAllocationRules,
    updateAllocationRule,
    deleteAllocationRule,
    addBill,
    updateBill,
    deleteBill,
    updateSettings,
  } = useFinance();

  const { currencySymbol } = state.settings;
  const activeAccounts = useMemo(
    () => state.accounts.filter((a) => !a.archived),
    [state.accounts]
  );

  const [subTab, setSubTab] = useState<SubTab>("bills");
  const [scriptModalOpen, setScriptModalOpen] = useState(false);

  // Cutoff form
  const [cutoffLabel, setCutoffLabel] = useState("");
  const [cutoffDay, setCutoffDay] = useState("1");

  // Rule form
  const [ruleCutoffId, setRuleCutoffId] = useState("all");
  const [ruleTargetId, setRuleTargetId] = useState("");
  const [ruleMode, setRuleMode] = useState<AllocationRuleMode>("bills_sum");
  const [ruleAmountInput, setRuleAmountInput] = useState("");
  const [rulePctInput, setRulePctInput] = useState("");

  // Bill form
  const [billName, setBillName] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [billCutoffId, setBillCutoffId] = useState("");
  const [billIsInstallment, setBillIsInstallment] = useState(false);
  const [billRemainingMonths, setBillRemainingMonths] = useState("6");

  // GAS generator
  const [copiedScript, setCopiedScript] = useState(false);

  const generatedScript = useMemo(() => {
    return generateGoogleAppsScript(state, {
      emailKeywords: state.settings.gasEmailKeywords,
      recipientEmail: state.settings.gasRecipientEmail,
    });
  }, [state]);

  const handleAddCutoff = (e: React.FormEvent) => {
    e.preventDefault();
    const day = Math.max(1, Math.min(31, parseInt(cutoffDay, 10) || 1));
    if (!cutoffLabel.trim()) return;
    addCutoffs([{ label: cutoffLabel.trim(), dayOfMonth: day }]);
    setCutoffLabel("");
  };

  const applySemiMonthlyPreset = () =>
    addCutoffs([
      { label: "1st Cutoff", dayOfMonth: 1 },
      { label: "16th Cutoff", dayOfMonth: 16 },
    ]);

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = ruleTargetId || activeAccounts[0]?.id;
    if (!targetId) return;

    const amountCents =
      ruleMode === "fixed"
        ? Math.max(0, parseAmountToCents(ruleAmountInput) ?? 0)
        : undefined;
    const percentage =
      ruleMode === "percent_of_net" || ruleMode === "percent_of_remaining"
        ? Math.max(0, Math.min(100, parseFloat(rulePctInput) || 0))
        : undefined;

    addAllocationRules([
      {
        cutoffId: ruleCutoffId,
        targetAccountId: targetId,
        mode: ruleMode,
        amountCents,
        percentage,
        enabled: true,
      },
    ]);
    setRuleAmountInput("");
    setRulePctInput("");
  };

  const handleAddBill = (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseAmountToCents(billAmount);
    const chosenCutoff =
      billCutoffId || state.paySchedule.cutoffs[0]?.id || "";
    if (!billName.trim() || !cents || cents <= 0 || !chosenCutoff) return;

    addBill({
      name: billName.trim(),
      amountCents: cents,
      cutoffId: chosenCutoff,
      isInstallment: billIsInstallment,
      remainingMonths: billIsInstallment
        ? Math.max(1, parseInt(billRemainingMonths, 10) || 1)
        : null,
      active: true,
    });
    setBillName("");
    setBillAmount("");
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(generatedScript);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadScript = () => {
    const blob = new Blob([generatedScript], { type: "text/javascript" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "PaydayRouter.gs";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Segmented Control + Apps Script Sheet Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          layoutId="bills-subtab"
          label="Section"
          value={subTab}
          onChange={setSubTab}
          options={[
            {
              value: "bills",
              label: `Bills & Installments (${state.bills.length})`,
            },
            { value: "schedule", label: "Pay Schedule & Rules" },
          ]}
        />

        <button
          onClick={() => setScriptModalOpen(true)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[var(--apple-fill-subtle)] px-4 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-95"
        >
          <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          Export Apps Script
        </button>
      </div>

      {/* TAB 1: BILLS & INSTALLMENTS */}
      {subTab === "bills" && (
        <div className="space-y-6">
          {state.paySchedule.cutoffs.length === 0 ? (
            <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-6 space-y-3">
              <div className="text-base font-semibold text-[var(--apple-text)]">
                Configure pay cutoffs first
              </div>
              <p className="text-xs text-[var(--apple-text-secondary)]">
                Bills are assigned to a cutoff wave so the Payday Router knows
                which bills are due on each payday.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={applySemiMonthlyPreset}
                  className="min-h-[38px] rounded-xl bg-[var(--apple-blue)] px-4 text-xs font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
                >
                  Use Semi-Monthly (1st &amp; 16th)
                </button>
                <button
                  onClick={() => setSubTab("schedule")}
                  className="min-h-[38px] rounded-xl bg-[var(--apple-fill-subtle)] px-4 text-xs font-medium text-[var(--apple-text)] active:scale-95"
                >
                  Add Custom Cutoffs
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-4">
              <form onSubmit={handleAddBill} className="space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                  <input
                    type="text"
                    value={billName}
                    onChange={(e) => setBillName(e.target.value)}
                    placeholder="Bill or subscription name"
                    className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs sm:col-span-2 focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={billAmount}
                    onChange={(e) => setBillAmount(e.target.value)}
                    placeholder={`Amount (${currencySymbol})`}
                    className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
                  />
                  <select
                    value={billCutoffId || state.paySchedule.cutoffs[0]?.id || ""}
                    onChange={(e) => setBillCutoffId(e.target.value)}
                    className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
                  >
                    {state.paySchedule.cutoffs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} (Day {c.dayOfMonth})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--apple-text-secondary)]">
                      <input
                        type="checkbox"
                        checked={billIsInstallment}
                        onChange={(e) => setBillIsInstallment(e.target.checked)}
                      />
                      Installment (track remaining months)
                    </label>
                    {billIsInstallment && (
                      <input
                        type="number"
                        min="1"
                        max="120"
                        value={billRemainingMonths}
                        onChange={(e) => setBillRemainingMonths(e.target.value)}
                        className="w-20 rounded-lg border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-2.5 py-1 text-xs tabular-nums focus:outline-none"
                      />
                    )}
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[var(--apple-blue)] px-4 text-xs font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    Add Bill
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Inset Grouped Bills per Cutoff Wave */}
          <div className="space-y-5">
            {state.paySchedule.cutoffs.map((cutoff) => {
              const waveBills = state.bills.filter(
                (b) => b.cutoffId === cutoff.id
              );
              const waveSum = waveBills
                .filter((b) => b.active)
                .reduce((s, b) => s + b.amountCents, 0);

              return (
                <GroupedList
                  key={cutoff.id}
                  title={`${cutoff.label} · Day ${cutoff.dayOfMonth}`}
                  headerRight={
                    <div className="flex items-center gap-1.5 text-xs text-[var(--apple-text-secondary)]">
                      <span>Active total:</span>
                      <Money cents={waveSum} size="sm" animate />
                    </div>
                  }
                >
                  {waveBills.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-[var(--apple-text-secondary)]">
                      No bills assigned to this cutoff wave.
                    </div>
                  ) : (
                    waveBills.map((bill) => (
                      <GroupedRow
                        key={bill.id}
                        className={bill.active ? "" : "opacity-50"}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium text-[var(--apple-text)]">
                              {bill.name}
                            </span>
                            <StatusBadge
                              variant={bill.active ? "positive" : "neutral"}
                              dot
                            >
                              {bill.active ? "Active" : "Paused"}
                            </StatusBadge>
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                            {bill.isInstallment &&
                            typeof bill.remainingMonths === "number"
                              ? `Installment · ${bill.remainingMonths} mo left`
                              : "Recurring"}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5">
                          <Money cents={bill.amountCents} size="sm" />
                          <button
                            type="button"
                            onClick={() =>
                              updateBill(bill.id, { active: !bill.active })
                            }
                            className="rounded-full bg-[var(--apple-fill-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--apple-text)] active:scale-95"
                          >
                            {bill.active ? "Pause" : "Resume"}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteBill(bill.id)}
                            className="rounded-full p-1 text-[var(--apple-text-secondary)] hover:text-[var(--apple-red)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </GroupedRow>
                    ))
                  )}
                </GroupedList>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: PAY SCHEDULE & ALLOCATION RULES */}
      {subTab === "schedule" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <GroupedList
            title="Pay Cutoffs & Delay Buffer"
            headerRight={
              state.paySchedule.cutoffs.length === 0 ? (
                <button
                  type="button"
                  onClick={applySemiMonthlyPreset}
                  className="text-xs font-medium text-[var(--apple-blue)]"
                >
                  Use 1st &amp; 16th preset
                </button>
              ) : undefined
            }
          >
            <GroupedRow>
              <div>
                <div className="text-sm font-medium text-[var(--apple-text)]">
                  Payout Delay Buffer
                </div>
                <div className="text-xs text-[var(--apple-text-secondary)]">
                  Added to days until next cutoff for Daily Pace
                </div>
              </div>
              <select
                value={state.paySchedule.delayBufferDays}
                onChange={(e) => setDelayBufferDays(Number(e.target.value))}
                className="min-h-[36px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs font-medium focus:outline-none"
              >
                {[0, 1, 2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    +{d} day{d === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
            </GroupedRow>

            <div className="border-b border-[var(--apple-divider)] p-4">
              <form onSubmit={handleAddCutoff} className="flex gap-2">
                <input
                  type="text"
                  value={cutoffLabel}
                  onChange={(e) => setCutoffLabel(e.target.value)}
                  placeholder="Label (e.g., 1st Cutoff)"
                  className="min-h-[38px] flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
                />
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={cutoffDay}
                  onChange={(e) => setCutoffDay(e.target.value)}
                  placeholder="Day"
                  className="min-h-[38px] w-20 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-2.5 text-xs tabular-nums focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[var(--apple-blue)] px-3.5 text-xs font-medium text-white active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Add
                </button>
              </form>
            </div>

            {state.paySchedule.cutoffs.map((c) => (
              <GroupedRow key={c.id}>
                <div>
                  <span className="text-sm font-medium text-[var(--apple-text)]">
                    {c.label}
                  </span>
                  <span className="ml-2 text-xs text-[var(--apple-text-secondary)]">
                    Day {c.dayOfMonth}
                  </span>
                </div>
                <button
                  onClick={() => deleteCutoff(c.id)}
                  className="rounded-full p-1 text-[var(--apple-text-secondary)] hover:text-[var(--apple-red)]"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </GroupedRow>
            ))}
          </GroupedList>

          <GroupedList title="Cutoff Allocation Rules">
            <div className="border-b border-[var(--apple-divider)] p-4">
              {activeAccounts.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--apple-text-secondary)]">
                  Create accounts on the Dashboard first to configure routing
                  rules.
                </div>
              ) : (
                <form onSubmit={handleAddRule} className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={ruleCutoffId}
                      onChange={(e) => setRuleCutoffId(e.target.value)}
                      className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:outline-none"
                    >
                      <option value="all">All Cutoffs</option>
                      {state.paySchedule.cutoffs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label} only
                        </option>
                      ))}
                    </select>

                    <select
                      value={ruleTargetId || activeAccounts[0]?.id || ""}
                      onChange={(e) => setRuleTargetId(e.target.value)}
                      className="min-h-[38px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:outline-none"
                    >
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          To: {a.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <select
                      value={ruleMode}
                      onChange={(e) =>
                        setRuleMode(e.target.value as AllocationRuleMode)
                      }
                      className="min-h-[38px] flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs focus:outline-none"
                    >
                      {(
                        Object.keys(RULE_MODE_LABELS) as AllocationRuleMode[]
                      ).map((m) => (
                        <option key={m} value={m}>
                          {RULE_MODE_LABELS[m]}
                        </option>
                      ))}
                    </select>

                    {ruleMode === "fixed" && (
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={ruleAmountInput}
                        onChange={(e) => setRuleAmountInput(e.target.value)}
                        placeholder={`Amount (${currencySymbol})`}
                        className="min-h-[38px] w-32 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs tabular-nums focus:outline-none"
                      />
                    )}

                    {(ruleMode === "percent_of_net" ||
                      ruleMode === "percent_of_remaining") && (
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={rulePctInput}
                        onChange={(e) => setRulePctInput(e.target.value)}
                        placeholder="%"
                        className="min-h-[38px] w-24 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] px-3 text-xs tabular-nums focus:outline-none"
                      />
                    )}

                    <button
                      type="submit"
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[var(--apple-blue)] px-3.5 text-xs font-medium text-white active:scale-95"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      Add
                    </button>
                  </div>
                </form>
              )}
            </div>

            {state.allocationRules.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--apple-text-secondary)]">
                No routing rules configured yet.
              </div>
            ) : (
              state.allocationRules.map((r) => {
                const target = state.accounts.find(
                  (a) => a.id === r.targetAccountId
                );
                const cutoffLabel =
                  r.cutoffId === "all"
                    ? "All cutoffs"
                    : state.paySchedule.cutoffs.find(
                        (c) => c.id === r.cutoffId
                      )?.label ?? "Cutoff";

                return (
                  <GroupedRow
                    key={r.id}
                    className={r.enabled ? "" : "opacity-50"}
                  >
                    <div>
                      <div className="text-sm font-medium text-[var(--apple-text)]">
                        → {target?.name ?? "Unknown"}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                        {r.mode === "fixed" ? (
                          <Money
                            cents={r.amountCents ?? 0}
                            size="xs"
                            tone="muted"
                          />
                        ) : r.mode === "percent_of_net" ? (
                          `${r.percentage ?? 0}% of net`
                        ) : r.mode === "percent_of_remaining" ? (
                          `${r.percentage ?? 0}% of remaining`
                        ) : (
                          RULE_MODE_LABELS[r.mode]
                        )}{" "}
                        · {cutoffLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateAllocationRule(r.id, { enabled: !r.enabled })
                        }
                        className="rounded-full bg-[var(--apple-fill-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--apple-text)] active:scale-95"
                      >
                        {r.enabled ? "On" : "Off"}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAllocationRule(r.id)}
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
      )}

      {/* Sheet Modal: Google Apps Script Generator */}
      <SheetModal
        open={scriptModalOpen}
        onClose={() => setScriptModalOpen(false)}
        title="Google Apps Script"
        subtitle={`Synced with ${state.accounts.length} accounts, ${state.bills.filter((b) => b.active).length} active bills, and ${state.allocationRules.filter((r) => r.enabled).length} rules`}
        maxWidthClass="sm:max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                Gmail search keywords (sender / subject)
              </label>
              <input
                type="text"
                value={state.settings.gasEmailKeywords}
                onChange={(e) =>
                  updateSettings({ gasEmailKeywords: e.target.value })
                }
                placeholder='e.g., from:payroll@company.com OR subject:"You received"'
                className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                Notification recipient (optional)
              </label>
              <input
                type="email"
                value={state.settings.gasRecipientEmail}
                onChange={(e) =>
                  updateSettings({ gasRecipientEmail: e.target.value })
                }
                placeholder="Defaults to active Google account"
                className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-xs focus:border-[var(--apple-blue)] focus:outline-none"
              />
            </div>
          </div>

          <pre className="max-h-[45vh] overflow-auto rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--apple-text)]">
            <code>{generatedScript}</code>
          </pre>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleDownloadScript}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--apple-fill-subtle)] px-4 text-xs font-medium text-[var(--apple-text)] active:scale-95"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Download .gs
            </button>
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--apple-blue)] px-4 text-xs font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
            >
              {copiedScript ? (
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {copiedScript ? "Copied" : "Copy Script"}
            </button>
          </div>
        </div>
      </SheetModal>
    </div>
  );
}
