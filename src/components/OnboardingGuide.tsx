"use client";

import React from "react";
import { ChevronRight, CheckCircle2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";

interface OnboardingGuideProps {
  onAddAccount: () => void;
  onGoToSchedule: () => void;
  onOpenImport: () => void;
}

export function OnboardingGuide({
  onAddAccount,
  onGoToSchedule,
  onOpenImport,
}: OnboardingGuideProps) {
  const { state } = useFinance();

  const hasAccounts = state.accounts.length > 0;
  const hasSchedule = state.paySchedule.cutoffs.length > 0;
  const hasBills = state.bills.length > 0;

  const steps = [
    {
      num: "1",
      title: "Add your accounts & stashes",
      description:
        "Create your banks or sub-stashes and assign roles like Payroll Source, Daily Expense, Bills, Savings, or Wants.",
      done: hasAccounts,
      onAction: onAddAccount,
    },
    {
      num: "2",
      title: "Set your pay schedule & rules",
      description:
        "Configure your monthly cutoff dates, payout delay buffer, and default routing rules.",
      done: hasSchedule,
      onAction: onGoToSchedule,
    },
    {
      num: "3",
      title: "Add recurring bills",
      description:
        "Assign bills and installments to cutoff waves for automatic payday routing.",
      done: hasBills,
      onAction: onGoToSchedule,
    },
  ];

  return (
    <div className="mx-auto max-w-xl space-y-5 py-2">
      <div className="px-1">
        <p className="text-sm text-[var(--apple-text-secondary)]">
          Your workspace starts completely empty and stays private in your
          browser. Follow these three steps to get started.
        </p>
      </div>

      <GroupedList
        title="Getting Started"
        footer="Zero pre-loaded accounts, bills, or transactions. All data is stored locally."
      >
        {steps.map((step) => (
          <GroupedRow key={step.num} onClick={step.onAction}>
            <div className="flex items-start gap-3.5 py-0.5">
              {step.done ? (
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-[var(--apple-green)]"
                  strokeWidth={2}
                />
              ) : (
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--apple-blue-subtle)] text-xs font-semibold text-[var(--apple-blue)]">
                  {step.num}
                </span>
              )}
              <div>
                <div className="text-[15px] font-medium text-[var(--apple-text)]">
                  {step.title}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--apple-text-secondary)]">
                  {step.description}
                </p>
              </div>
            </div>
            <ChevronRight
              className="h-4 w-4 shrink-0 text-[var(--apple-text-secondary)]"
              strokeWidth={2}
            />
          </GroupedRow>
        ))}
      </GroupedList>

      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <button
          onClick={onAddAccount}
          className="min-h-[42px] rounded-xl bg-[var(--apple-blue)] px-5 text-sm font-medium text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-[0.98]"
        >
          Add First Account
        </button>
        <button
          onClick={onOpenImport}
          className="text-sm font-medium text-[var(--apple-blue)] transition hover:opacity-80"
        >
          Restore from JSON backup
        </button>
      </div>
    </div>
  );
}
