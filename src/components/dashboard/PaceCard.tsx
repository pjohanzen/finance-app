"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { toISODate } from "@/lib/dates";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Feedback";
import { Money } from "@/components/ui/Money";
import { StatusBadge } from "@/components/ui/StatusBadge";

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

export function PaceCard({
  onSetSchedule,
  onAddAccount,
}: {
  onSetSchedule: () => void;
  onAddAccount: () => void;
}) {
  const { state, usableAccounts, dailyPace, burnRate } = useFinance();
  const { money, date } = useFormat();
  const card =
    "rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)]";

  if (!dailyPace.hasSchedule || !dailyPace.nextPayDate) {
    return (
      <section className={card}>
        <EmptyState
          title="Set your pay dates to see a daily amount"
          description="Your daily money is spread over the days until the next payday."
          action={
            <Button size="sm" onClick={onSetSchedule}>
              Set Pay Dates
            </Button>
          }
        />
      </section>
    );
  }
  if (!usableAccounts.some((a) => a.role === "daily_expense")) {
    return (
      <section className={card}>
        <EmptyState
          title="No daily expense account"
          description="Give one account the Daily Expense role to see how much you can spend each day."
          action={
            <Button size="sm" onClick={onAddAccount}>
              Add Account
            </Button>
          }
        />
      </section>
    );
  }

  const buffer = state.paySchedule.delayBufferDays;
  const minimum = state.settings.minDailyPaceCents;
  const { dailyPaceCents, dailyBalanceCents, daysUntilNextPay } = dailyPace;
  const status =
    dailyBalanceCents <= 0
      ? { variant: "negative" as const, label: "Nothing left" }
      : burnRate?.runsOutBeforePay
        ? { variant: "warning" as const, label: "Spending too fast" }
        : dailyPaceCents < minimum
          ? { variant: "warning" as const, label: "Below your minimum" }
          : { variant: "positive" as const, label: "On pace" };

  return (
    <section className={`${card} p-5`}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xs font-medium text-[var(--apple-text-secondary)]">
          You can spend per day
        </h2>
        <StatusBadge variant={status.variant}>{status.label}</StatusBadge>
      </div>
      <div className="mt-2">
        <Money cents={dailyPaceCents} size="hero" animate />
      </div>
      <p className="mt-3 text-xs text-[var(--apple-text-secondary)]">
        {money(dailyBalanceCents)} for {plural(dailyPace.effectiveDays, "day")}
        {buffer > 0 && `, with ${plural(buffer, "day")} spare in case pay is late`}
        .
      </p>

      <dl className="mt-5 space-y-2 border-t border-[var(--apple-divider)] pt-4 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-[var(--apple-text-secondary)]">Next payday</dt>
          <dd className="text-right font-medium">
            {date(toISODate(dailyPace.nextPayDate), { weekday: true })}, in{" "}
            {plural(daysUntilNextPay, "day")}
          </dd>
        </div>
        {burnRate && (
          <div className="flex justify-between gap-3">
            <dt className="text-[var(--apple-text-secondary)]">
              Your average since {date(toISODate(burnRate.periodStart))}
            </dt>
            <dd className="shrink-0">
              <Money cents={burnRate.averagePerDayCents} size="xs" /> a day
            </dd>
          </div>
        )}
      </dl>
      {burnRate?.runsOutBeforePay && burnRate.runsOutOn && dailyBalanceCents > 0 && (
        <p className="mt-3 text-xs font-medium text-[var(--apple-orange-text)]">
          At this rate your daily money runs out on{" "}
          {date(toISODate(burnRate.runsOutOn), { weekday: true })}.
        </p>
      )}
    </section>
  );
}
