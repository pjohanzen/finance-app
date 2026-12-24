"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { PayCutoff } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { TextField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";

export function CutoffSheet({
  open,
  cutoff,
  onClose,
}: {
  open: boolean;
  cutoff: PayCutoff | null;
  onClose: () => void;
}) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={cutoff ? "Edit pay date" : "Add pay date"}
      maxWidthClass="sm:max-w-md"
    >
      <CutoffForm cutoff={cutoff} onClose={onClose} />
    </SheetModal>
  );
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function CutoffForm({
  cutoff,
  onClose,
}: {
  cutoff: PayCutoff | null;
  onClose: () => void;
}) {
  const { state, addCutoffs, updateCutoff, deleteCutoff } = useFinance();
  const { showToast } = useUndoToast();
  const [label, setLabel] = useState(cutoff?.label ?? "");
  const [day, setDay] = useState(cutoff?.dayOfMonth.toString() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const bills = state.bills.filter((b) => b.cutoffId === cutoff?.id).length;
  const rules = state.allocationRules.filter(
    (r) => r.cutoffId === cutoff?.id
  ).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = {
      label,
      dayOfMonth: /^\d+$/.test(day.trim()) ? Number(day) : NaN,
    };
    const result = cutoff
      ? updateCutoff(cutoff.id, input)
      : addCutoffs([input]);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
  };

  const handleDelete = () => {
    if (!cutoff) return;
    const result = deleteCutoff(cutoff.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    showToast({ message: `Deleted ${cutoff.label}` });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Name"
          value={label}
          autoFocus={!cutoff}
          onChange={(e) => {
            setLabel(e.target.value);
            setError(null);
          }}
        />
        <TextField
          label="Day of the month"
          inputMode="numeric"
          value={day}
          onChange={(e) => {
            setDay(e.target.value);
            setError(null);
          }}
        />
      </div>
      <p className="text-xs text-[var(--apple-text-secondary)]">
        In shorter months, day 29 to 31 falls on the last day.
      </p>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {confirming && (
        <InlineAlert tone="warning">
          {bills > 0 && `${count(bills, "bill")} will be unassigned. `}
          {rules > 0 && `${count(rules, "rule")} will be deleted. `}
          This cannot be undone.
        </InlineAlert>
      )}
      <div className="flex items-center gap-2">
        {cutoff && (
          <Button
            variant="danger"
            onClick={() => (confirming ? handleDelete() : setConfirming(true))}
          >
            {confirming ? "Yes, Delete" : "Delete"}
          </Button>
        )}
        <Button variant="plain" onClick={onClose} className="ml-auto">
          Cancel
        </Button>
        <Button type="submit">{cutoff ? "Save Changes" : "Add Pay Date"}</Button>
      </div>
    </form>
  );
}
