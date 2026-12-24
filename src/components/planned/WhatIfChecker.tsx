"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { usePurchaseCheck } from "@/components/planned/usePurchaseCheck";
import { Verdict } from "@/components/planned/verdict";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { MoneyField } from "@/components/ui/Field";
import { GroupedList } from "@/components/ui/GroupedList";
import { Money, MoneyTone } from "@/components/ui/Money";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

const SLIDER_STEP_CENTS = 5_000;
const SLIDER_MIN_RANGE_CENTS = 1_000_000;

const RING_COLORS: Record<Verdict["tone"], string> = {
  positive: "var(--apple-green)",
  warning: "var(--apple-orange)",
  negative: "var(--apple-red)",
};
const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const openView = (view: string) => {
  window.location.hash = view;
};

/** Blank means no minimum. Null when the text is not an amount. */
function readMinimum(text: string): number | null {
  if (!text.trim()) return 0;
  const cents = parseAmountToCents(text);
  return cents !== null && cents >= 0 ? cents : null;
}

/** The share of today's daily amount that is left after buying. */
function PaceRing({
  share,
  color,
  label,
  cents,
}: {
  share: number;
  color: string;
  label: string;
  cents: number;
}) {
  return (
    <div className="relative mx-auto h-36 w-36 shrink-0">
      <svg aria-hidden className="h-36 w-36 -rotate-90" viewBox="0 0 110 110">
        <circle
          cx="55"
          cy="55"
          r={RADIUS}
          fill="none"
          stroke="var(--apple-fill-subtle)"
          strokeWidth="8"
        />
        {share > 0 && (
          <circle
            cx="55"
            cy="55"
            r={RADIUS}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - share)}
            className="duration-200 motion-safe:transition-[stroke-dashoffset,stroke]"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-center text-[11px] text-[var(--apple-text-secondary)]">
        <span>{label}</span>
        <Money cents={cents} size="sm" />
        <span>a day</span>
      </div>
    </div>
  );
}

function Line({
  label,
  cents,
  tone,
}: {
  label: string;
  cents: number;
  tone?: MoneyTone;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-[var(--apple-text-secondary)]">{label}</dt>
      <dd className="shrink-0">
        <Money cents={cents} size="xs" tone={tone} />
      </dd>
    </div>
  );
}

export function WhatIfChecker() {
  const { usableAccounts } = useFinance();
  const canCheck = usableAccounts.some(
    (a) => a.role === "discretionary" || a.role === "daily_expense"
  );
  return (
    <GroupedList
      title="Can I buy it?"
      footer={
        canCheck
          ? "Counts only wants and daily money above your floors. Savings and pending inflows are left out."
          : undefined
      }
    >
      {canCheck ? (
        <Checker />
      ) : (
        <EmptyState
          title="No spending money to check yet"
          description="Add an account for wants or daily expenses, then try a price here."
          action={
            <Button
              size="sm"
              variant="tinted"
              onClick={() => openView("dashboard")}
            >
              Open Dashboard
            </Button>
          }
        />
      )}
    </GroupedList>
  );
}

function Checker() {
  const { state, cash, dailyPace, updateSettings } = useFinance();
  const { money } = useFormat();
  const check = usePurchaseCheck();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [price, setPrice] = useState("");
  // Null while not being edited, so a change made in Settings shows up here.
  const [minimumDraft, setMinimumDraft] = useState<string | null>(null);

  const { minDailyPaceCents } = state.settings;
  const minimum =
    minimumDraft ??
    (minDailyPaceCents > 0 ? centsToInputValue(minDailyPaceCents) : "");
  const priceCents = Math.max(0, parseAmountToCents(price) ?? 0);
  const { evaluation, verdict } = check(priceCents);
  const hasPrice = priceCents > 0;
  const { hasSchedule } = dailyPace;
  const { currentDailyPaceCents, newDailyPaceCents } = evaluation;

  // A quarter more than can be spent, so the slider also reaches a hold.
  const sliderMaxCents = Math.max(
    SLIDER_MIN_RANGE_CENTS,
    Math.ceil((cash.unlockedCents * 5) / 4 / SLIDER_STEP_CENTS) *
      SLIDER_STEP_CENTS
  );

  const handleMinimum = (text: string) => {
    setMinimumDraft(text);
    clearError("minimum");
    const cents = readMinimum(text);
    if (cents !== null) updateSettings({ minDailyPaceCents: cents });
  };

  return (
    <div className="flex flex-col gap-5 p-5 lg:flex-row lg:items-center lg:gap-8">
      {hasSchedule && (
        <PaceRing
          share={
            currentDailyPaceCents > 0
              ? Math.min(1, newDailyPaceCents / currentDailyPaceCents)
              : 0
          }
          color={hasPrice ? RING_COLORS[verdict.tone] : "var(--apple-blue)"}
          label={hasPrice ? "Leaves you" : "You have"}
          cents={newDailyPaceCents}
        />
      )}
      <div className="min-w-0 flex-1 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <MoneyField
            label="Price"
            value={price}
            error={errors.price}
            onChange={(e) => {
              setPrice(e.target.value);
              clearError("price");
            }}
            onBlur={() => {
              const cents = parseAmountToCents(price);
              if (price.trim() && (cents === null || cents < 0)) {
                setErrors((prev) => ({
                  ...prev,
                  price: "Enter a price, such as 1,500.",
                }));
              }
            }}
          />
          <MoneyField
            label="Minimum per day"
            hint="Going below this is a hold. Blank means no minimum."
            value={minimum}
            error={errors.minimum}
            onChange={(e) => handleMinimum(e.target.value)}
            onBlur={() => {
              if (readMinimum(minimum) !== null) setMinimumDraft(null);
              else {
                setErrors((prev) => ({
                  ...prev,
                  minimum: "Enter an amount, or leave it blank.",
                }));
              }
            }}
          />
        </div>
        <input
          type="range"
          aria-label="Price slider"
          aria-valuetext={money(priceCents)}
          min={0}
          max={sliderMaxCents}
          step={SLIDER_STEP_CENTS}
          value={Math.min(priceCents, sliderMaxCents)}
          onChange={(e) => {
            const cents = Number(e.target.value);
            setPrice(cents > 0 ? centsToInputValue(cents) : "");
            clearError("price");
          }}
          className="apple-slider block h-11 w-full"
        />

        <div
          role="status"
          className="flex min-h-[1.5rem] flex-wrap items-center gap-x-2 gap-y-1 text-xs"
        >
          {hasPrice ? (
            <>
              <StatusBadge variant={verdict.tone}>{verdict.label}</StatusBadge>
              <span className="min-w-0">{verdict.reason}</span>
            </>
          ) : (
            <span className="text-[var(--apple-text-secondary)]">
              Enter a price or move the slider to see what it does.
            </span>
          )}
        </div>

        <dl className="space-y-2 border-t border-[var(--apple-divider)] pt-4 text-xs">
          <Line
            label="From wants money"
            cents={evaluation.coveredByDiscretionaryCents}
          />
          <Line
            label="From daily money"
            cents={evaluation.shortfallFromDailyCents}
          />
          {evaluation.shortfallBeyondSpendableCents > 0 && (
            <Line
              label="Not covered"
              cents={evaluation.shortfallBeyondSpendableCents}
              tone="negative"
            />
          )}
          {hasSchedule && (
            <>
              <Line label="Per day now" cents={currentDailyPaceCents} />
              <Line label="Per day after buying" cents={newDailyPaceCents} />
            </>
          )}
        </dl>
        {!hasSchedule && (
          <InlineAlert
            tone="info"
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openView("bills")}
              >
                Set Pay Dates
              </Button>
            }
          >
            Set your pay dates to see how a price changes your daily amount.
          </InlineAlert>
        )}
      </div>
    </div>
  );
}
