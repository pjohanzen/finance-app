"use client";

import React, { useRef, useState } from "react";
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
import { useFieldErrors } from "@/components/ui/useFieldErrors";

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
  openId,
  rule,
  onClose,
  onProblem,
}: {
  open: boolean;
  openId: number;
  rule: AllocationRule | null;
  onClose: () => void;
  onProblem: (error: string | null) => void;
}) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={rule ? "Edit rule" : "Add rule"}
      maxWidthClass="sm:max-w-md"
    >
      <RuleForm
        key={openId}
        rule={rule}
        onClose={onClose}
        onProblem={onProblem}
      />
    </SheetModal>
  );
}

function RuleForm({
  rule,
  onClose,
  onProblem,
}: {
  rule: AllocationRule | null;
  onClose: () => void;
  onProblem: (error: string | null) => void;
}) {
  const {
    state,
    usableAccounts,
    addAllocationRules,
    updateAllocationRule,
    deleteAllocationRule,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [targetAccountId, setTargetAccountId] = useState(
    rule?.targetAccountId ?? ""
  );
  const [cutoffId, setCutoffId] = useState(rule?.cutoffId ?? "all");
  const [mode, setMode] = useState<AllocationRuleMode>(rule?.mode ?? "fixed");
  const [amount, setAmount] = useState(
    rule?.amountCents !== undefined ? centsToInputValue(rule.amountCents) : ""
  );
  const [percentage, setPercentage] = useState(
    rule?.percentage?.toString() ?? ""
  );
  const [formError, setFormError] = useState<string | null>(null);
  const saved = useRef(false);
  const isShare = mode === "percent_of_net" || mode === "percent_of_remaining";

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
    const hasAccount = usableAccounts.some((a) => a.id === targetAccountId);
    const parsedAmount = mode === "fixed" ? parseAmountToCents(amount) : null;
    const validAmount =
      mode !== "fixed" || (parsedAmount !== null && parsedAmount >= 0);

    let percentageError: string | undefined;
    if (isShare) {
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(percentage.trim())) {
        percentageError = "Enter a percentage with up to 2 decimals.";
      } else {
        const pct = Number(percentage);
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
          percentageError = "Enter a percentage from 0.01 to 100.";
        }
      }
    }

    const found = {
      targetAccountId: hasAccount
        ? undefined
        : "Choose an active destination account.",
      amount: validAmount ? undefined : "Enter a valid amount.",
      percentage: percentageError,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const input = {
      targetAccountId,
      cutoffId,
      mode,
      amountCents: mode === "fixed" ? (parsedAmount ?? -1) : undefined,
      percentage: isShare ? Number(percentage) : undefined,
    };
    const result = rule
      ? updateAllocationRule(rule.id, input)
      : addAllocationRules([{ ...input, enabled: true }]);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    onClose();
  };

  const handleDelete = () => {
    if (!rule || saved.current) return;
    saved.current = true;
    const { id: _id, ...rest } = rule;
    void _id;
    deleteAllocationRule(rule.id);
    showToast({
      message: "Deleted the rule",
      onUndo: () => {
        const restored = addAllocationRules([rest]);
        onProblem(restored.ok ? null : restored.error);
      },
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <AccountField
        label="Send to"
        placeholder="Choose an account"
        value={targetAccountId}
        error={errors.targetAccountId}
        onChange={edit("targetAccountId", setTargetAccountId)}
      />
      <SelectField
        label="How much"
        hint={MODES.find((m) => m.value === mode)?.hint}
        value={mode}
        onChange={(e) => {
          setMode(e.target.value as AllocationRuleMode);
          clearError("amount");
          clearError("percentage");
          setFormError(null);
        }}
      >
        {MODES.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </SelectField>
      {mode === "fixed" && (
        <MoneyField
          label="Amount"
          value={amount}
          error={errors.amount}
          onChange={edit("amount", setAmount)}
        />
      )}
      {isShare && (
        <TextField
          label="Percentage"
          inputMode="decimal"
          value={percentage}
          error={errors.percentage}
          onChange={edit("percentage", setPercentage)}
        />
      )}
      <SelectField
        label="When"
        value={cutoffId}
        onChange={edit("cutoffId", setCutoffId)}
      >
        <option value="all">Every payday</option>
        {state.paySchedule.cutoffs.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label} only
          </option>
        ))}
      </SelectField>
      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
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
