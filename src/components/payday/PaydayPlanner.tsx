"use client";

import React, { useMemo, useState } from "react";
import { ArrowRight, ListChecks, Split } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { getAccountLabel, getPayrollAccount } from "@/lib/accounts";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { parsePayoutFromEmail } from "@/lib/emailParser";
import { detectCurrentCutoff } from "@/lib/paySchedule";
import { findDuplicateRun } from "@/lib/stateOps";
import { Button, TextButton } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { AccountField, DateField } from "@/components/ui/Field";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

export function PaydayPlanner({
  onNavigate,
}: {
  onNavigate: (tab: string) => void;
}) {
  const {
    state,
    today,
    usableAccounts,
    startPaydayRun,
    confirmPaydayItems,
    discardPaydayRun,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { currencySymbol, emailRegexPattern } = state.settings;
  const { money, date: formatDate } = useFormat();
  const { cutoffs } = state.paySchedule;

  const [payout, setPayout] = useState("");
  const [cutoffId, setCutoffId] = useState(
    () => detectCurrentCutoff(state.paySchedule)?.id ?? cutoffs[0].id
  );
  const [sourceId, setSourceId] = useState(
    () => (getPayrollAccount(state) ?? usableAccounts[0]).id
  );
  const [billsId, setBillsId] = useState(
    () => (usableAccounts.find((a) => a.role === "bills") ?? usableAccounts[0]).id
  );
  const [date, setDate] = useState(today);
  const [email, setEmail] = useState("");
  const [emailResult, setEmailResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payoutCents = Math.max(0, parseAmountToCents(payout) ?? 0);
  const isPayoutUnread = payout.trim() !== "" && payoutCents === 0;
  const plan = useMemo(
    () =>
      calculateCutoffAllocation({
        payoutCents,
        cutoffId,
        bills: state.bills,
        rules: state.allocationRules,
        accounts: state.accounts,
      }),
    [payoutCents, cutoffId, state.bills, state.allocationRules, state.accounts]
  );
  const duplicate = findDuplicateRun(state, cutoffId, date);
  const cutoff = cutoffs.find((c) => c.id === cutoffId);

  const readEmail = () => {
    const result = parsePayoutFromEmail(email, emailRegexPattern);
    if (result.success && result.amountCents) {
      setPayout(centsToInputValue(result.amountCents));
      setEmailResult({
        ok: true,
        text: `Found ${money(result.amountCents)} in "${result.matchedText}"`,
      });
    } else {
      setEmailResult({ ok: false, text: result.error ?? "No amount found." });
    }
  };

  const start = (commit: boolean) => {
    const started = startPaydayRun({
      cutoffId,
      payoutCents,
      payoutDate: date,
      sourceAccountId: sourceId,
      billsAccountId: billsId,
    });
    if (!started.ok) {
      setError(started.error);
      return;
    }
    const run = started.value;
    if (!commit) return;
    const committed = confirmPaydayItems(
      run.id,
      run.items.filter((i) => i.kind !== "bill").map((i) => i.key)
    );
    if (!committed.ok) {
      discardPaydayRun(run.id);
      setError(committed.error);
      return;
    }
    showToast({
      message: run.items.some((i) => i.kind === "transfer")
        ? `Split ${money(payoutCents)} across your accounts`
        : `Logged a payout of ${money(payoutCents)}`,
      onUndo: () => discardPaydayRun(run.id),
    });
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-5">
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            layoutId="payday-cutoff-wave"
            label="Cutoff"
            value={cutoffId}
            onChange={setCutoffId}
            options={cutoffs.map((c) => ({
              value: c.id,
              label: `${c.label} (Day ${c.dayOfMonth})`,
            }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-2xl bg-[var(--apple-fill-subtle)] px-4 py-3 focus-within:ring-2 focus-within:ring-[var(--apple-blue)]">
              <label
                htmlFor="payout-amount"
                className="block text-xs font-medium text-[var(--apple-text-secondary)]"
              >
                Net payout ({currencySymbol})
              </label>
              <input
                id="payout-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={payout}
                onChange={(e) => {
                  setPayout(e.target.value);
                  setError(null);
                }}
                placeholder="0.00"
                aria-invalid={isPayoutUnread || undefined}
                aria-describedby={isPayoutUnread ? "payout-problem" : undefined}
                className="mt-1 w-full bg-transparent !text-3xl font-semibold tracking-[-0.025em] tabular-nums !outline-none"
              />
              {isPayoutUnread && (
                <p
                  id="payout-problem"
                  className="mt-1 text-xs font-medium text-[var(--apple-red-text)]"
                >
                  Enter an amount greater than 0, such as 25,000.
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <AccountField
                label="Pay lands in"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
              />
              <DateField
                label="Payout date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label
              htmlFor="payroll-email"
              className="text-xs text-[var(--apple-text-secondary)]"
            >
              Or paste your payroll email
            </label>
            <textarea
              id="payroll-email"
              rows={3}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-24 flex-1 rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-canvas)] p-3 text-sm focus:border-[var(--apple-blue)]"
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={readEmail}
                disabled={!email.trim()}
              >
                Find Amount
              </Button>
              {emailResult && (
                <p
                  role="status"
                  className={`min-w-0 flex-1 text-xs font-medium ${
                    emailResult.ok
                      ? "text-[var(--apple-green-text)]"
                      : "text-[var(--apple-red-text)]"
                  }`}
                >
                  {emailResult.text}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      {payoutCents === 0 ? (
        <GroupedList>
          <EmptyState
            title="Enter a payout to see the split"
            description="Nothing moves until you commit it."
          />
        </GroupedList>
      ) : (
        <>
          {duplicate && (
            <InlineAlert tone="warning">
              You already logged a {duplicate.cutoffLabel} payout of{" "}
              {money(duplicate.payoutCents)} on {formatDate(duplicate.payoutDate)}.
              Commit
              again only if this is a separate payout.
            </InlineAlert>
          )}
          {plan.unfundedBillsCents > 0 && (
            <InlineAlert tone="error">
              {plan.lines.some((l) => l.mode === "bills_sum")
                ? `This payout leaves ${money(plan.unfundedBillsCents)} of ${cutoff?.label} bills unfunded.`
                : `No rule sets money aside for ${money(plan.unfundedBillsCents)} of ${cutoff?.label} bills.`}
            </InlineAlert>
          )}

          <GroupedList
            title={`Split of ${money(payoutCents)}`}
            headerRight={
              <TextButton onClick={() => onNavigate("bills")}>
                Edit rules
              </TextButton>
            }
            footer={
              plan.unallocatedCents > 0
                ? `${money(plan.unallocatedCents)} is not covered by a rule and stays where your pay lands.`
                : undefined
            }
          >
            {plan.lines.length === 0 ? (
              <EmptyState
                title="No rules for this cutoff"
                description="Add rules to send savings, bills, and daily money to the right accounts."
                action={
                  <Button size="sm" onClick={() => onNavigate("bills")}>
                    Add Rules
                  </Button>
                }
              />
            ) : (
              <ol>
                {plan.lines.map((line, index) => {
                  const target = state.accounts.find(
                    (a) => a.id === line.targetAccountId
                  )!;
                  const stays = target.id === sourceId;
                  return (
                    <li key={line.ruleId}>
                      <GroupedRow>
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="w-4 shrink-0 pt-0.5 text-right text-xs tabular-nums text-[var(--apple-text-secondary)]">
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[15px] font-medium text-[var(--apple-text)]">
                              {getAccountLabel(target, state.accounts)}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--apple-text-secondary)]">
                              <span>{line.note}</span>
                              <span aria-hidden>·</span>
                              {stays ? (
                                <span>Stays in this account</span>
                              ) : (
                                <>
                                  <Money
                                    cents={target.balanceCents}
                                    size="xs"
                                    tone="muted"
                                  />
                                  <ArrowRight
                                    className="h-3 w-3"
                                    strokeWidth={1.75}
                                    aria-label="becomes"
                                  />
                                  <Money
                                    cents={
                                      target.balanceCents + line.allocatedCents
                                    }
                                    size="xs"
                                  />
                                </>
                              )}
                            </div>
                            {line.shortfallCents > 0 && (
                              <div className="mt-0.5 text-xs font-medium text-[var(--apple-red-text)]">
                                Short by {money(line.shortfallCents)}
                              </div>
                            )}
                          </div>
                        </div>
                        <Money cents={line.allocatedCents} size="md" />
                      </GroupedRow>
                    </li>
                  );
                })}
              </ol>
            )}
          </GroupedList>

          {plan.dueBills.length > 0 && (
            <GroupedList
              title={`${cutoff?.label} bills`}
              headerRight={<Money cents={plan.totalBillsCents} size="sm" />}
              footer="Bills become a checklist after you commit. Tick each one when you pay it."
            >
              {plan.dueBills.map((bill) => (
                <GroupedRow key={bill.id}>
                  <span className="min-w-0 text-sm text-[var(--apple-text)]">
                    {bill.name}
                  </span>
                  <Money cents={bill.amountCents} size="sm" />
                </GroupedRow>
              ))}
              <div className="p-4">
                <AccountField
                  label="Pay bills from"
                  value={billsId}
                  onChange={(e) => setBillsId(e.target.value)}
                />
              </div>
            </GroupedList>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              icon={<ListChecks className="h-4 w-4" strokeWidth={1.75} />}
              onClick={() => start(false)}
            >
              Go Step by Step
            </Button>
            <Button
              icon={<Split className="h-4 w-4" strokeWidth={1.75} />}
              onClick={() => start(true)}
            >
              Commit to Ledger
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
