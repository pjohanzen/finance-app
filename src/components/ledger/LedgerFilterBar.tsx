"use client";

import React, { useId, useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel } from "@/lib/accounts";
import { TransactionType } from "@/types/finance";
import {
  countFilters,
  LedgerFilters,
  NO_CUTOFF,
} from "@/components/ledger/ledgerFilters";
import {
  getPartyLabel,
  TYPE_LABELS,
} from "@/components/ledger/TransactionSummary";
import { Button } from "@/components/ui/Button";
import { DateField, SelectField, TextField } from "@/components/ui/Field";

/** Search stays in view. The other filters open on demand, so the list stays near the top. */
export function LedgerFilterBar({
  filters,
  onChange,
  onClear,
}: {
  filters: LedgerFilters;
  onChange: (patch: Partial<LedgerFilters>) => void;
  onClear: () => void;
}) {
  const { state } = useFinance();
  const { date } = useFormat();
  const { cutoffs } = state.paySchedule;
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const categories = useMemo(() => {
    // The chosen one stays listed even after its last entry is deleted.
    const names = new Set([
      ...state.transactions.map((tx) => tx.category),
      filters.category,
    ]);
    return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [state.transactions, filters.category]);

  const count = countFilters(filters);
  const active = [
    filters.query.trim() && `“${filters.query.trim()}”`,
    filters.type && TYPE_LABELS[filters.type],
    filters.accountId && getPartyLabel(filters.accountId, state.accounts),
    filters.category,
    filters.cutoffId &&
      (cutoffs.find((c) => c.id === filters.cutoffId)?.label ?? "No cutoff"),
    filters.from && `from ${date(filters.from)}`,
    filters.to && `to ${date(filters.to)}`,
  ].filter(Boolean);

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          label="Search"
          type="search"
          placeholder="Note, account, or bill"
          value={filters.query}
          onChange={(e) => onChange({ query: e.target.value })}
        />
        <Button
          variant="secondary"
          className="shrink-0"
          aria-expanded={open}
          aria-controls={panelId}
          icon={<SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />}
          onClick={() => setOpen(!open)}
        >
          Filters
        </Button>
      </div>

      <div
        id={panelId}
        role="group"
        aria-label="Filters"
        className={open ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "hidden"}
      >
        <SelectField
          label="Type"
          value={filters.type}
          onChange={(e) =>
            onChange({ type: e.target.value as TransactionType | "" })
          }
        >
          <option value="">All types</option>
          {Object.entries(TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Account"
          value={filters.accountId}
          onChange={(e) => onChange({ accountId: e.target.value })}
        >
          <option value="">All accounts</option>
          {state.accounts
            .filter((a) => !a.isGroup)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {getAccountLabel(a, state.accounts)}
                {a.archived ? " (archived)" : ""}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="Category"
          value={filters.category}
          onChange={(e) => onChange({ category: e.target.value })}
        >
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Cutoff"
          value={filters.cutoffId}
          onChange={(e) => onChange({ cutoffId: e.target.value })}
        >
          <option value="">All cutoffs</option>
          {cutoffs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
          <option value={NO_CUTOFF}>No cutoff</option>
        </SelectField>
        <DateField
          label="From"
          className="col-span-2 sm:col-span-1"
          value={filters.from}
          onChange={(e) => onChange({ from: e.target.value })}
        />
        <DateField
          label="To"
          className="col-span-2 sm:col-span-1"
          value={filters.to}
          error={
            filters.from && filters.to && filters.to < filters.from
              ? "This is before the From date."
              : undefined
          }
          onChange={(e) => onChange({ to: e.target.value })}
        />
      </div>

      {count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 pl-4">
          <p
            role="status"
            className="min-w-0 flex-1 break-words text-xs text-[var(--apple-text-secondary)]"
          >
            <span className="font-medium text-[var(--apple-text)]">
              {count} {count === 1 ? "filter" : "filters"} on
            </span>
            : {active.join(", ")}
          </p>
          <Button size="sm" variant="plain" onClick={onClear}>
            Clear Filters
          </Button>
        </div>
      )}
    </div>
  );
}
