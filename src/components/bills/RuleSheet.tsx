"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { AllocationRule, AllocationRuleMode } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import {
  AccountField,
  MoneyField,
  SelectField,
  TextField,
} from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";

const MODES: Array<{ value: AllocationRuleMode; label: string; hint: string }> = [
  {
    value: "fixed",
    label: "A fixed amount",
    hint: "The same amount every payday.",
  },
  {
    value: "bills_sum",
    label: "That cutoff's bills",
    hint: "The exact total of the active monthly bills on the cutoff.",
  },
  {
    value: "percent_of_net",
    label: "A share of the whole payout",
    hint: "Counted on the full payout, before other rules.",
  },
  {
    value: "percent_of_remaining",
    label: "A share of what is left",
    hint: "Counted after the rules above it. Several in a row share the same base.",
  },
  {
    value: "remainder",
    label: "Everything left over",
    hint: "Always runs last, whatever its place in the list.",
  },
];

export function RuleSheet({
  open,
  rule,
  onClose,
}: {
  open: boolean;
  rule: AllocationRule | null;
  onClose: () => void;
}) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={rule ? "Edit rule" : "Add rule"}
      maxWidthClass="sm:max-w-md"
    >
      <RuleForm rule={rule} onClose={onClose} />
    </SheetModal>
  );
}

function RuleForm({
  rule,
  onClose,
}: {
  rule: AllocationRule | null;
  onClose: () => void;
}) {
  const {
    state,
    addAllocationRules,
    updateAllocationRule,
    deleteAllocationRule,
  } = useFinance();
  const { showToast } = useUndoToast();
  const [targetAccountId, setTargetAccountId] = useState(
    rule?.targetAccountId ?? ""
  );
  const [cutoffId, setCutoffId] = useState(rule?.cutoffId ?? "all");
  const [mode, setMode] = useState<AllocationRuleMode>(rule?.mode ?? "fixed");
  const [amount, setAmount] = useState(
    rule?.amountCents ? centsToInputValue(rule.amountCents) : ""
  );
  const [percentage, setPercentage] = useState(
    rule?.percentage?.toString() ?? ""
  );
  const [error, setError] = useState<string | null>(null);
  const isShare = mode === "percent_of_net" || mode === "percent_of_remaining";

  const edit =
    (set: (value: string) => void) => (e: { target: { value: string } }) => {
      set(e.target.value);
      setError(null);
    };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isShare && !/^\d{1,3}(\.\d{1,2})?$/.test(percentage.trim())) {
      setError("Enter a percentage with up to 2 decimals.");
      return;
    }
    const input = {
      targetAccountId,
      cutoffId,
      mode,
      amountCents:
        mode === "fixed" ? (parseAmountToCents(amount) ?? -1) : undefined,
      percentage: isShare ? Number(percentage) : undefined,
    };
    const result = rule
      ? updateAllocationRule(rule.id, input)
      : addAllocationRules([{ ...input, enabled: true }]);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
  };

  const handleDelete = () => {
    if (!rule) return;
    const { id: _id, ...rest } = rule;
    void _id;
    deleteAllocationRule(rule.id);
    showToast({
      message: "Deleted the rule",
      onUndo: () => addAllocationRules([rest]),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <AccountField
        label="Send to"
        placeholder="Choose an account"
        value={targetAccountId}
        onChange={edit(setTargetAccountId)}
      />
      <SelectField
        label="How much"
        hint={MODES.find((m) => m.value === mode)?.hint}
        value={mode}
        onChange={edit((value) => setMode(value as AllocationRuleMode))}
      >
        {MODES.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </SelectField>
      {mode === "fixed" && (
        <MoneyField label="Amount" value={amount} onChange={edit(setAmount)} />
      )}
      {isShare && (
        <TextField
          label="Percentage"
          inputMode="decimal"
          value={percentage}
          onChange={edit(setPercentage)}
        />
      )}
      <SelectField label="When" value={cutoffId} onChange={edit(setCutoffId)}>
        <option value="all">Every payday</option>
        {state.paySchedule.cutoffs.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label} only
          </option>
        ))}
      </SelectField>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <div className="flex items-center gap-2">
        {rule && (
          <Button variant="danger" onClick={handleDelete}>
            Delete
          </Button>
        )}
        <Button variant="plain" onClick={onClose} className="ml-auto">
          Cancel
        </Button>
        <Button type="submit">{rule ? "Save Changes" : "Add Rule"}</Button>
      </div>
    </form>
  );
}
