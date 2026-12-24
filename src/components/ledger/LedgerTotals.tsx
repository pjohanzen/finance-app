"use client";

import React, { useMemo } from "react";
import { getFlowTotals } from "@/lib/ledger";
import { Transaction } from "@/types/finance";
import { GroupedList } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";

export function LedgerTotals({
  entries,
  accountLabel,
  actions,
}: {
  entries: Transaction[];
  /** The account chosen in the filters, if any. */
  accountLabel?: string;
  actions: React.ReactNode;
}) {
  const { inCents, outCents } = useMemo(() => getFlowTotals(entries), [entries]);
  return (
    <GroupedList
      title={`${entries.length} ${entries.length === 1 ? "entry" : "entries"}`}
      headerRight={actions}
      footer={
        <>
          Transfers between your accounts and balance corrections count as
          neither in nor out.
          {accountLabel && ` In the list, each amount is its effect on ${accountLabel}.`}
        </>
      }
    >
      {/* Wraps instead of using fixed columns, so a large amount is never cut off. */}
      <dl className="flex flex-wrap gap-x-8 gap-y-3 px-4 py-3">
        <Total label="Money in">
          <Money cents={inCents} size="md" tone="positive" />
        </Total>
        <Total label="Money out">
          <Money cents={outCents} size="md" />
        </Total>
        <Total label="Net">
          <Money cents={inCents - outCents} size="md" />
        </Total>
      </dl>
    </GroupedList>
  );
}

function Total({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs text-[var(--apple-text-secondary)]">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
