"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { PlannedPurchase } from "@/types/finance";
import { getError } from "@/components/planned/undo";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { MoneyField, TextField } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

type OpenStatus = "PLANNED" | "WAITING";

interface FormProps {
  item: PlannedPurchase | null;
  onClose: () => void;
  /** Shows an error from an Undo, which happens after the sheet is gone. */
  onProblem: (error: string | null) => void;
}

export function PurchaseSheet({
  open,
  openId,
  ...form
}: FormProps & { open: boolean; openId: number }) {
  return (
    <SheetModal
      open={open}
      onClose={form.onClose}
      title={form.item ? "Edit item" : "Add item"}
      maxWidthClass="sm:max-w-md"
    >
      <PurchaseForm key={openId} {...form} />
    </SheetModal>
  );
}

/** The parts of an item that the form edits, and that Undo puts back. */
function getFields({ name, amountCents, note, status }: PlannedPurchase) {
  const open: OpenStatus = status === "WAITING" ? "WAITING" : "PLANNED";
  return { name, amountCents, note, status: open };
}

function PurchaseForm({ item, onClose, onProblem }: FormProps) {
  const {
    addPlannedPurchase,
    updatePlannedPurchase,
    deletePlannedPurchase,
    restorePlannedPurchase,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);
  const [name, setName] = useState(item?.name ?? "");
  const [amount, setAmount] = useState(
    item ? centsToInputValue(item.amountCents) : ""
  );
  const [status, setStatus] = useState<OpenStatus>(
    item ? getFields(item).status : "PLANNED"
  );
  const [note, setNote] = useState(item?.note ?? "");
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
    const found = {
      name: name.trim() ? undefined : "Enter a name.",
      amount: amountCents > 0 ? undefined : "Enter an amount greater than 0.",
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const input = {
      name: name.trim(),
      amountCents,
      status,
      note: note.trim() || undefined,
    };
    const result = item
      ? updatePlannedPurchase(item.id, input)
      : addPlannedPurchase(input);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    const { id } = result.value;
    showToast({
      message: item ? `Saved ${input.name}` : `Added ${input.name}`,
      onUndo: () => {
        if (item) onProblem(getError(updatePlannedPurchase(id, getFields(item))));
        else deletePlannedPurchase(id);
      },
    });
    onClose();
  };

  const handleDelete = () => {
    if (!item || saved.current) return;
    saved.current = true;
    deletePlannedPurchase(item.id);
    showToast({
      message: `Deleted ${item.name}`,
      onUndo: () => onProblem(getError(restorePlannedPurchase(item))),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Name"
          value={name}
          error={errors.name}
          autoFocus={!item}
          onChange={edit("name", setName)}
        />
        <MoneyField
          label="Price"
          value={amount}
          error={errors.amount}
          onChange={edit("amount", setAmount)}
        />
      </div>
      <SegmentedControl
        layoutId="purchase-status"
        label="Status"
        fullWidth
        value={status}
        onChange={setStatus}
        options={[
          { value: "PLANNED", label: "Planned" },
          { value: "WAITING", label: "Waiting" },
        ]}
      />
      <TextField
        label="Note (optional)"
        value={note}
        onChange={edit("note", setNote)}
      />
      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
      <div className="flex items-center gap-2">
        {item && (
          <Button variant="danger" onClick={handleDelete}>
            Delete
          </Button>
        )}
        <Button variant="plain" onClick={onClose} className="ml-auto">
          Cancel
        </Button>
        <Button type="submit">{item ? "Save Changes" : "Add Item"}</Button>
      </div>
    </form>
  );
}
