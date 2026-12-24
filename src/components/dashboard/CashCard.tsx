"use client";

import React from "react";
import { ChevronRight } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { Money } from "@/components/ui/Money";

export function CashCard({ onOpenPending }: { onOpenPending: () => void }) {
  const { state, cash, pendingInflowsTotalCents } = useFinance();
  const { money } = useFormat();
  const pendingCount = state.pendingInflows.filter(
    (i) => i.status !== "COMPLETED"
  ).length;

  // The parts add up to the total.
  const parts = [
    { label: "Free to spend", cents: cash.unlockedCents, bar: "bg-[var(--apple-blue)]" },
    {
      label: "Bills and payroll",
      cents: cash.heldCents,
      bar: "bg-[var(--apple-blue)] opacity-40",
    },
    { label: "Protected", cents: cash.protectedCents, bar: "bg-[var(--apple-fill-strong)]" },
    ...(cash.overdrawnCents > 0
      ? [
          {
            label: "Overdrawn accounts",
            cents: -cash.overdrawnCents,
            bar: "bg-[var(--apple-red)]",
          },
        ]
      : []),
  ];
  const drawn = parts.reduce((sum, p) => sum + Math.max(0, p.cents), 0);

  return (
    <section className="flex flex-col rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)]">
      <div className="flex-1 p-5">
        <h2 className="text-xs font-medium text-[var(--apple-text-secondary)]">
          Total active cash
        </h2>
        <div className="mt-2">
          <Money cents={cash.activeCents} size="hero" animate />
        </div>
        <div
          aria-hidden
          className="mt-5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-[var(--apple-fill-subtle)]"
        >
          {parts.map(
            (p) =>
              p.cents > 0 && (
                <div
                  key={p.label}
                  className={p.bar}
                  style={{ width: `${(p.cents / drawn) * 100}%` }}
                />
              )
          )}
        </div>
        <dl className="mt-3 space-y-1.5">
          {parts.map((p) => (
            <div key={p.label} className="flex items-center gap-2 text-xs">
              <span aria-hidden className={`h-2 w-2 rounded-full ${p.bar}`} />
              <dt className="flex-1 text-[var(--apple-text-secondary)]">
                {p.label}
              </dt>
              <dd>
                <Money cents={p.cents} size="xs" />
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <button
        type="button"
        onClick={onOpenPending}
        className="flex min-h-[48px] items-center gap-2 rounded-b-2xl border-t border-[var(--apple-divider)] px-5 py-2.5 text-left text-xs text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-hover)]"
      >
        <span className="flex-1">
          {pendingCount > 0 ? (
            <>
              <span className="font-medium text-[var(--apple-text)]">
                {money(pendingInflowsTotalCents)} on the way
              </span>
              , not counted above
            </>
          ) : (
            "No pending inflows"
          )}
        </span>
        <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
      </button>
    </section>
  );
}
