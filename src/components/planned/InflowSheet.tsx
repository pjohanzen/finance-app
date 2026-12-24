"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { isValidISODate } from "@/lib/dates";
import { InflowInput } from "@/lib/stateOps";
import { PendingInflow } from "@/types/finance";
import { getError } from "@/components/planned/undo";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { DateField, MoneyField, TextField } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

type OpenStatus = NonNullable<InflowInput["status"]>;

interface FormProps {
  inflow: PendingInflow | null;
  onClose: () => void;
  /** Shows an error from an Undo, which happens after the sheet is gone. */
  onProblem: (error: string | null) => void;
}

export function InflowSheet({
  open,
  openId,
  ...form
}: FormProps & { open: boolean; openId: number }) {
  return (
    <SheetModal
      open={open}
      onClose={form.onClose}
      title={form.inflow ? "Edit inflow" : "Add inflow"}
      maxWidthClass="sm:max-w-md"
    >
      <InflowForm key={openId} {...form} />
    </SheetModal>
  );
}

/** The parts of an inflow that the form edits, and that Undo puts back. */
function getFields(inflow: PendingInflow): InflowInput {
  const { source, amountCents, expectedDate, note, status } = inflow;
  return {
    source,
    amountCents,
    expectedDate,
    note,
    status: status === "PLANNED" ? "PLANNED" : "WAITING ON EXTERNAL PARTY",
  };
}

function InflowForm({ inflow, onClose, onProblem }: FormProps) {
  const {
    addPendingInflow,
    updatePendingInflow,
    deletePendingInflow,
    restorePendingInflow,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);
  const [source, setSource] = useState(inflow?.source ?? "");
  const [amount, setAmount] = useState(
    inflow ? centsToInputValue(inflow.amountCents) : ""
  );
  const [expectedDate, setExpectedDate] = useState(inflow?.expectedDate ?? "");
  const [status, setStatus] = useState<OpenStatus>(
    inflow?.status === "PLANNED" ? "PLANNED" : "WAITING ON EXTERNAL PARTY"
  );
  const [note, setNote] = useState(inflow?.note ?? "");
  const dateRef = useRef<HTMLInputElement>(null);
  // The button stays clickable while the sheet slides away.
  const saved = useRef(false);

  const edit =
    (field: string, set: (value: string) => void) =>
    (e: { target: { value: string } }) => {
      set(e.target.value);
      clearError(field);
      setFormError(null);
    };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const amountCents = parseAmountToCents(amount) ?? 0;
    // A half-typed date reads as "", so ask the control whether it holds one.
    const badDate = expectedDate
      ? !isValidISODate(expectedDate)
      : dateRef.current?.validity.badInput;
    const found = {
      source: source.trim() ? undefined : "Enter who this is coming from.",
      amount: amountCents > 0 ? undefined : "Enter an amount greater than 0.",
      expectedDate: badDate ? "Enter a full date, or clear it." : undefined,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const input: InflowInput = {
      source: source.trim(),
      amountCents,
      expectedDate: expectedDate || undefined,
      note: note.trim() || undefined,
      status,
    };
    const result = inflow
      ? updatePendingInflow(inflow.id, input)
      : addPendingInflow(input);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    const { id } = result.value;
    showToast({
      message: inflow ? `Saved ${input.source}` : `Added ${input.source}`,
      onUndo: () => {
        if (inflow) onProblem(getError(updatePendingInflow(id, getFields(inflow))));
        else deletePendingInflow(id);
      },
    });
    onClose();
  };

  const handleDelete = () => {
    if (!inflow || saved.current) return;
    saved.current = true;
    deletePendingInflow(inflow.id);
    showToast({
      message: `Deleted ${inflow.source}`,
      onUndo: () => onProblem(getError(restorePendingInflow(inflow))),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Coming from"
          value={source}
          error={errors.source}
          autoFocus={!inflow}
          onChange={edit("source", setSource)}
        />
        <MoneyField
          label="Amount"
          value={amount}
          error={errors.amount}
          onChange={edit("amount", setAmount)}
        />
        <DateField
          ref={dateRef}
          label="Expected date (optional)"
          value={expectedDate}
          error={errors.expectedDate}
          onChange={edit("expectedDate", setExpectedDate)}
        />
        <TextField
          label="Note (optional)"
          value={note}
          onChange={edit("note", setNote)}
        />
      </div>
      <SegmentedControl
        layoutId="inflow-status"
        label="Status"
        fullWidth
        value={status}
        onChange={setStatus}
        options={[
          { value: "PLANNED", label: "Planned" },
          { value: "WAITING ON EXTERNAL PARTY", label: "Waiting on them" },
        ]}
      />
      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
      <div className="flex items-center gap-2">
        {inflow && (
          <Button variant="danger" onClick={handleDelete}>
            Delete
          </Button>
        )}
        <Button variant="plain" onClick={onClose} className="ml-auto">
          Cancel
        </Button>
        <Button type="submit">{inflow ? "Save Changes" : "Add Inflow"}</Button>
      </div>
    </form>
  );
}
