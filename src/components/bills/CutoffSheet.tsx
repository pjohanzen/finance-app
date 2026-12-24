"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { PayCutoff } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { TextField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

export function CutoffSheet({
  open,
  openId,
  cutoff,
  onClose,
}: {
  open: boolean;
  openId: number;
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
      <CutoffForm key={openId} cutoff={cutoff} onClose={onClose} />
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
  const { errors, setErrors, clearError } = useFieldErrors();
  const [label, setLabel] = useState(cutoff?.label ?? "");
  const [day, setDay] = useState(cutoff?.dayOfMonth.toString() ?? "");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const saved = useRef(false);

  const bills = state.bills.filter((b) => b.cutoffId === cutoff?.id).length;
  const rules = state.allocationRules.filter(
    (r) => r.cutoffId === cutoff?.id
  ).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const dayOfMonth = /^\d+$/.test(day.trim()) ? Number(day) : NaN;
    const validDay =
      Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31;
    const clash =
      validDay &&
      state.paySchedule.cutoffs.some(
        (c) => c.id !== cutoff?.id && c.dayOfMonth === dayOfMonth
      );
    const found = {
      label: label.trim() ? undefined : "Enter a label.",
      day: !validDay
        ? "Enter a day from 1 to 31."
        : clash
          ? "Another cutoff already uses that day."
          : undefined,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const input = { label, dayOfMonth };
    const result = cutoff
      ? updateCutoff(cutoff.id, input)
      : addCutoffs([input]);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    onClose();
  };

  const handleDelete = () => {
    if (!cutoff || saved.current) return;
    const result = deleteCutoff(cutoff.id);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    const { unassignedBills, removedRules } = result.value;
    const details = [
      unassignedBills > 0 ? `${count(unassignedBills, "bill")} unassigned` : null,
      removedRules > 0 ? `${count(removedRules, "rule")} removed` : null,
    ].filter(Boolean);
    showToast({
      message:
        details.length > 0
          ? `Deleted ${cutoff.label} (${details.join(", ")})`
          : `Deleted ${cutoff.label}`,
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Name"
          value={label}
          error={errors.label}
          autoFocus={!cutoff}
          onChange={(e) => {
            setLabel(e.target.value);
            clearError("label");
            setFormError(null);
          }}
        />
        <TextField
          label="Day of the month"
          inputMode="numeric"
          value={day}
          error={errors.day}
          onChange={(e) => {
            setDay(e.target.value);
            clearError("day");
            setFormError(null);
          }}
        />
      </div>
      <p className="text-xs text-[var(--apple-text-secondary)]">
        In shorter months, day 29 to 31 falls on the last day.
      </p>
      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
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
