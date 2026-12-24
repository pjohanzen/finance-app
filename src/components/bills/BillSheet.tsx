"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { BillInput } from "@/lib/stateOps";
import { Bill, BillFrequency } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { MoneyField, SelectField, TextField } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SheetModal } from "@/components/ui/SheetModal";
import { Switch } from "@/components/ui/Switch";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleString("en", { month: "long" })
);

/** A whole number in range, or null. */
function readInt(text: string, min: number, max: number): number | null {
  const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  return value >= min && value <= max ? value : null;
}

export function BillSheet({
  open,
  openId,
  bill,
  onClose,
  onProblem,
}: {
  open: boolean;
  openId: number;
  bill: Bill | null;
  onClose: () => void;
  onProblem: (error: string | null) => void;
}) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={bill ? "Edit bill" : "Add bill"}
    >
      <BillForm key={openId} bill={bill} onClose={onClose} onProblem={onProblem} />
    </SheetModal>
  );
}

function BillForm({
  bill,
  onClose,
  onProblem,
}: {
  bill: Bill | null;
  onClose: () => void;
  onProblem: (error: string | null) => void;
}) {
  const { state, addBill, updateBill, deleteBill, restoreBill } = useFinance();
  const { showToast } = useUndoToast();
  const { cutoffs } = state.paySchedule;
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);

  const [frequency, setFrequency] = useState<BillFrequency>(
    bill?.frequency ?? "monthly"
  );
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(
    bill ? centsToInputValue(bill.amountCents) : ""
  );
  const [cutoffId, setCutoffId] = useState(
    cutoffs.some((c) => c.id === bill?.cutoffId) ? bill!.cutoffId : ""
  );
  const [dueDay, setDueDay] = useState(bill?.dueDay?.toString() ?? "");
  const [dueMonth, setDueMonth] = useState(bill?.dueMonth?.toString() ?? "");
  const [isInstallment, setIsInstallment] = useState(
    bill?.isInstallment ?? false
  );
  const [months, setMonths] = useState(bill?.remainingMonths?.toString() ?? "");
  const [category, setCategory] = useState(bill?.category ?? "");
  const [notes, setNotes] = useState(bill?.notes ?? "");
  // Prevent a second click while the sheet animates out.
  const saved = useRef(false);

  const annual = frequency === "annual";
  const cutoffDay = cutoffs.find((c) => c.id === cutoffId)?.dayOfMonth;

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
    const day = dueDay.trim() ? readInt(dueDay, 1, 31) : null;
    const monthsLeft = readInt(months, 0, 600);
    const found = {
      name: name.trim() ? undefined : "Enter a name.",
      amount: amountCents > 0 ? undefined : "Enter an amount greater than 0.",
      cutoffId: annual || cutoffId ? undefined : "Choose a cutoff.",
      dueMonth: !annual || dueMonth ? undefined : "Choose a month.",
      dueDay:
        (dueDay.trim() || annual) && day === null
          ? "Enter a day from 1 to 31."
          : undefined,
      months:
        !annual && isInstallment && monthsLeft === null
          ? "Enter the number of months."
          : undefined,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const input: BillInput = {
      name,
      amountCents,
      frequency,
      cutoffId: annual ? "" : cutoffId,
      dueDay: day,
      dueMonth: annual ? Number(dueMonth) : null,
      isInstallment: !annual && isInstallment,
      remainingMonths: !annual && isInstallment ? monthsLeft : null,
      category: category.trim() || undefined,
      notes: notes.trim() || undefined,
      active: bill?.active ?? true,
    };
    const result = bill ? updateBill(bill.id, input) : addBill(input);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    const savedBill = result.value;
    showToast({
      message: bill ? `Saved ${savedBill.name}` : `Added ${savedBill.name}`,
      onUndo: () => {
        const removed = deleteBill(savedBill.id);
        if (!removed.ok) {
          onProblem(removed.error);
          return;
        }
        if (bill) {
          const restored = restoreBill(bill);
          onProblem(restored.ok ? null : restored.error);
        } else {
          onProblem(null);
        }
      },
    });
    onClose();
  };

  const handleDelete = () => {
    if (!bill || saved.current) return;
    const result = deleteBill(bill.id);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    showToast({
      message: `Deleted ${bill.name}`,
      onUndo: () => {
        const restored = restoreBill(result.value);
        onProblem(restored.ok ? null : restored.error);
      },
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <SegmentedControl
        layoutId="bill-frequency"
        label="How often"
        fullWidth
        value={frequency}
        onChange={setFrequency}
        options={[
          { value: "monthly", label: "Monthly" },
          { value: "annual", label: "Annual" },
        ]}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Name"
          value={name}
          error={errors.name}
          autoFocus={!bill}
          onChange={edit("name", setName)}
        />
        <MoneyField
          label="Amount"
          value={amount}
          error={errors.amount}
          onChange={edit("amount", setAmount)}
        />
        {annual ? (
          <SelectField
            label="Renews in"
            value={dueMonth}
            error={errors.dueMonth}
            onChange={edit("dueMonth", setDueMonth)}
          >
            <option value="">Choose a month</option>
            {MONTHS.map((month, i) => (
              <option key={month} value={i + 1}>
                {month}
              </option>
            ))}
          </SelectField>
        ) : (
          <SelectField
            label="Paid from"
            value={cutoffId}
            error={errors.cutoffId}
            onChange={edit("cutoffId", setCutoffId)}
          >
            <option value="">Choose a cutoff</option>
            {cutoffs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label={annual ? "Day" : "Due day of the month"}
          inputMode="numeric"
          placeholder={!annual && cutoffDay ? String(cutoffDay) : undefined}
          hint={annual ? undefined : "Blank means the cutoff's own day."}
          value={dueDay}
          error={errors.dueDay}
          onChange={edit("dueDay", setDueDay)}
        />
      </div>

      {!annual && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm">Installment</div>
              <p className="text-xs text-[var(--apple-text-secondary)]">
                Stops by itself after the last payment.
              </p>
            </div>
            <Switch
              checked={isInstallment}
              onChange={setIsInstallment}
              label="Installment"
            />
          </div>
          {isInstallment && (
            <TextField
              label="Months left"
              inputMode="numeric"
              value={months}
              error={errors.months}
              onChange={edit("months", setMonths)}
            />
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Category (optional)"
          value={category}
          onChange={edit("category", setCategory)}
        />
        <TextField
          label="Notes (optional)"
          value={notes}
          onChange={edit("notes", setNotes)}
        />
      </div>

      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}

      <div className="flex items-center gap-2">
        {bill && (
          <Button variant="danger" onClick={handleDelete}>
            Delete
          </Button>
        )}
        <Button variant="plain" onClick={onClose} className="ml-auto">
          Cancel
        </Button>
        <Button type="submit">{bill ? "Save Changes" : "Add Bill"}</Button>
      </div>
    </form>
  );
}
