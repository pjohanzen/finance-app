"use client";

import React, { useRef, useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { getAccountLabel, getOutflowRisk } from "@/lib/accounts";
import { getBillStatus } from "@/lib/bills";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { isValidISODate, parseISODate } from "@/lib/dates";
import { Bill } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { AccountField, DateField, MoneyField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

export function PayBillSheet({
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
      title={bill ? `Pay ${bill.name}` : "Pay bill"}
      maxWidthClass="sm:max-w-md"
    >
      {bill && (
        <PayBillForm
          key={openId}
          bill={bill}
          onClose={onClose}
          onProblem={onProblem}
        />
      )}
    </SheetModal>
  );
}

function PayBillForm({
  bill,
  onClose,
  onProblem,
}: {
  bill: Bill;
  onClose: () => void;
  onProblem: (error: string | null) => void;
}) {
  const {
    state,
    today,
    usableAccounts,
    payBill,
    skipBillPeriod,
    updateBill,
    deleteTransactions,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { money, date: formatDate } = useFormat();
  const { errors, setErrors, clearError } = useFieldErrors();
  const [amount, setAmount] = useState(centsToInputValue(bill.amountCents));
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(
    (usableAccounts.find((a) => a.role === "bills") ?? usableAccounts[0])?.id ??
      ""
  );
  const [formError, setFormError] = useState<string | null>(null);
  const saved = useRef(false);

  if (usableAccounts.length === 0) {
    return (
      <EmptyState
        title="No accounts yet"
        description="Add the account you pay bills from on the Dashboard."
      />
    );
  }

  const { nextDueDate } = getBillStatus(bill, {
    transactions: state.transactions,
    cutoffs: state.paySchedule.cutoffs,
    today: parseISODate(today) ?? undefined,
  });
  const amountCents = parseAmountToCents(amount) ?? 0;
  const account = usableAccounts.find((a) => a.id === accountId);
  const accountLabel = account
    ? getAccountLabel(account, state.accounts)
    : "";
  const risk = account ? getOutflowRisk(account, amountCents) : "none";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const found = {
      accountId: account ? undefined : "Choose an active account.",
      amount: amountCents > 0 ? undefined : "Enter an amount greater than 0.",
      date: isValidISODate(date) ? undefined : "Enter a valid date.",
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const result = payBill({ billId: bill.id, accountId, date, amountCents });
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    showToast({
      message: `Paid ${money(amountCents)} for ${bill.name}`,
      onUndo: () => {
        const undone = deleteTransactions([result.value.id]);
        onProblem(undone.ok ? null : undone.error);
      },
    });
    onClose();
  };

  const handleSkip = () => {
    if (saved.current) return;
    const result = skipBillPeriod(bill.id);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    saved.current = true;
    const { skipped, previous } = result.value;
    showToast({
      message: `Skipped ${bill.name} for ${formatDate(skipped)}`,
      onUndo: () => {
        const restored = updateBill(bill.id, { settledThrough: previous });
        onProblem(restored.ok ? null : restored.error);
      },
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {nextDueDate && (
        <p className="text-sm text-[var(--apple-text-secondary)]">
          For {formatDate(nextDueDate)}. Already settled elsewhere?{" "}
          <button
            type="button"
            onClick={handleSkip}
            className="font-medium text-[var(--apple-blue-text)]"
          >
            Skip this due date
          </button>
        </p>
      )}
      <AccountField
        label="From"
        value={accountId}
        error={errors.accountId}
        onChange={(e) => {
          setAccountId(e.target.value);
          clearError("accountId");
          setFormError(null);
        }}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <MoneyField
          label="Amount"
          value={amount}
          error={errors.amount}
          onChange={(e) => {
            setAmount(e.target.value);
            clearError("amount");
            setFormError(null);
          }}
        />
        <DateField
          label="Date"
          value={date}
          error={errors.date}
          onChange={(e) => {
            setDate(e.target.value);
            clearError("date");
            setFormError(null);
          }}
        />
      </div>
      {account && risk !== "none" && (
        <InlineAlert tone="warning">
          {risk === "goes_negative"
            ? `${accountLabel} holds ${money(account.balanceCents)}, so this overdraws it.`
            : `This takes ${accountLabel} below its ${money(account.floorCents ?? 0)} floor.`}
        </InlineAlert>
      )}
      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">
          {risk === "none" ? "Record Payment" : "Record Anyway"}
        </Button>
      </div>
    </form>
  );
}
