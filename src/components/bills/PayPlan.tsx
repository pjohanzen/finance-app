"use client";

import React from "react";
import { ChevronDown, ChevronUp, Pencil, Plus } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel, getPayrollAccount } from "@/lib/accounts";
import { sortRulesByPriority } from "@/lib/allocationEngine";
import { AllocationRule, PayCutoff } from "@/types/finance";
import { CutoffSheet } from "@/components/bills/CutoffSheet";
import { RuleSheet } from "@/components/bills/RuleSheet";
import { useSheet } from "@/components/bills/useSheet";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { AccountField, SelectField } from "@/components/ui/Field";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { Switch } from "@/components/ui/Switch";

const plusIcon = <Plus className="h-4 w-4" strokeWidth={1.75} />;

export function PayPlan({
  onProblem,
}: {
  onProblem: (error: string | null) => void;
}) {
  return (
    <div className="space-y-6">
      <PayDates onProblem={onProblem} />
      <Rules onProblem={onProblem} />
    </div>
  );
}

function PayDates({
  onProblem,
}: {
  onProblem: (error: string | null) => void;
}) {
  const {
    state,
    usableAccounts,
    addCutoffs,
    setDelayBufferDays,
    setPayrollAccount,
  } = useFinance();
  const { cutoffs, delayBufferDays } = state.paySchedule;
  const sheet = useSheet<"edit", PayCutoff>();

  return (
    <>
      <GroupedList title="Pay dates">
        {cutoffs.length === 0 ? (
          <EmptyState
            title="No pay dates yet"
            description="Add the days of the month you get paid."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const result = addCutoffs([
                      { label: "1st Cutoff", dayOfMonth: 1 },
                      { label: "16th Cutoff", dayOfMonth: 16 },
                    ]);
                    onProblem(result.ok ? null : result.error);
                  }}
                >
                  Use 1st and 16th
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => sheet.open("edit", null)}
                >
                  Add Another Day
                </Button>
              </div>
            }
          />
        ) : (
          <>
            {cutoffs.map((cutoff) => (
              <GroupedRow key={cutoff.id}>
                <div className="min-w-0">
                  <div className="break-words text-[15px] font-medium">
                    {cutoff.label}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                    Day {cutoff.dayOfMonth} of the month
                  </div>
                </div>
                <IconButton
                  label={`Edit ${cutoff.label}`}
                  onClick={() => sheet.open("edit", cutoff)}
                >
                  <Pencil className="h-4 w-4" strokeWidth={1.75} />
                </IconButton>
              </GroupedRow>
            ))}
            <div className="p-2">
              <Button
                size="sm"
                variant="plain"
                icon={plusIcon}
                onClick={() => sheet.open("edit", null)}
              >
                Add Pay Date
              </Button>
            </div>
          </>
        )}
      </GroupedList>

      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-4 sm:grid-cols-2">
        <AccountField
          label="Pay lands in"
          placeholder="Not set"
          disabled={usableAccounts.length === 0}
          value={getPayrollAccount(state)?.id ?? ""}
          onChange={(e) => setPayrollAccount(e.target.value || null)}
        />
        <SelectField
          label="If pay is late"
          hint="Daily money is stretched to cover these extra days."
          value={delayBufferDays}
          onChange={(e) => setDelayBufferDays(Number(e.target.value))}
        >
          {Array.from({ length: 8 }, (_, days) => (
            <option key={days} value={days}>
              {days === 0
                ? "No spare days"
                : `${days} spare ${days === 1 ? "day" : "days"}`}
            </option>
          ))}
        </SelectField>
      </div>

      <CutoffSheet
        open={sheet.kind === "edit"}
        openId={sheet.openId}
        cutoff={sheet.item}
        onClose={sheet.close}
      />
    </>
  );
}

function Rules({
  onProblem,
}: {
  onProblem: (error: string | null) => void;
}) {
  const { state, usableAccounts, updateAllocationRule, moveAllocationRule } =
    useFinance();
  const { money } = useFormat();
  const { cutoffs } = state.paySchedule;
  const sheet = useSheet<"edit", AllocationRule>();
  const rules = sortRulesByPriority(state.allocationRules);

  const describe = (rule: AllocationRule) => {
    switch (rule.mode) {
      case "bills_sum":
        return "Exactly what that cutoff's bills need";
      case "fixed":
        return money(rule.amountCents ?? 0);
      case "percent_of_net":
        return `${rule.percentage}% of the payout`;
      case "percent_of_remaining":
        return `${rule.percentage}% of what is left`;
      case "remainder":
        return "Everything left over";
    }
  };
  const canSwap = (from: number, to: number) =>
    to >= 0 &&
    to < rules.length &&
    (rules[from].mode === "remainder") === (rules[to].mode === "remainder");

  return (
    <>
      <GroupedList
        title="Rules, in order"
        footer={
          rules.length > 0
            ? "The payout goes down this list. When it runs out, later rules get less or nothing."
            : undefined
        }
      >
        {rules.length === 0 ? (
          <EmptyState
            title="No rules yet"
            description="Rules decide where each payout goes. Put savings first to pay yourself first."
            action={
              usableAccounts.length > 0 && (
                <Button size="sm" onClick={() => sheet.open("edit", null)}>
                  Add Rule
                </Button>
              )
            }
          />
        ) : (
          <>
            <ol>
              {rules.map((rule, index) => {
                const target = state.accounts.find(
                  (a) => a.id === rule.targetAccountId
                );
                const name = target
                  ? getAccountLabel(target, state.accounts)
                  : "Deleted account";
                const cutoff = cutoffs.find((c) => c.id === rule.cutoffId);
                return (
                  <li
                    key={rule.id}
                    className="relative flex flex-wrap items-center gap-x-3 px-4 py-3 after:absolute after:bottom-0 after:left-4 after:right-0 after:h-px after:bg-[var(--apple-divider)]"
                  >
                    <span className="w-4 self-start pt-0.5 text-right text-xs tabular-nums text-[var(--apple-text-secondary)]">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1 basis-40">
                      <div
                        className={`break-words text-[15px] font-medium ${
                          rule.enabled
                            ? ""
                            : "text-[var(--apple-text-secondary)]"
                        }`}
                      >
                        {name}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
                        {describe(rule)}
                        {cutoff && ` · ${cutoff.label} only`}
                        {!rule.enabled && " · Off"}
                        {target?.archived && " · Archived, so it is skipped"}
                      </div>
                    </div>
                    <div className="-mr-2 flex w-full items-center justify-end sm:ml-auto sm:w-auto">
                      <IconButton
                        label={`Move ${name} up`}
                        disabled={!canSwap(index, index - 1)}
                        onClick={() => {
                          const result = moveAllocationRule(rule.id, "up");
                          onProblem(result.ok ? null : result.error);
                        }}
                      >
                        <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
                      </IconButton>
                      <IconButton
                        label={`Move ${name} down`}
                        disabled={!canSwap(index, index + 1)}
                        onClick={() => {
                          const result = moveAllocationRule(rule.id, "down");
                          onProblem(result.ok ? null : result.error);
                        }}
                      >
                        <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
                      </IconButton>
                      <IconButton
                        label={`Edit rule for ${name}`}
                        onClick={() => sheet.open("edit", rule)}
                      >
                        <Pencil className="h-4 w-4" strokeWidth={1.75} />
                      </IconButton>
                      <Switch
                        checked={rule.enabled}
                        onChange={(enabled) => {
                          const result = updateAllocationRule(rule.id, {
                            enabled,
                          });
                          onProblem(result.ok ? null : result.error);
                        }}
                        label={`Rule for ${name} is on`}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="p-2">
              <Button
                size="sm"
                variant="plain"
                icon={plusIcon}
                onClick={() => sheet.open("edit", null)}
              >
                Add Rule
              </Button>
            </div>
          </>
        )}
      </GroupedList>
      {usableAccounts.length === 0 && (
        <InlineAlert tone="info">
          Add accounts on the Dashboard before you add rules.
        </InlineAlert>
      )}
      <RuleSheet
        open={sheet.kind === "edit"}
        openId={sheet.openId}
        rule={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
    </>
  );
}
