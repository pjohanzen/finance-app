"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { getOutflowRisk } from "@/lib/accounts";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { Bill } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { AccountField, DateField, MoneyField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";

export function PayBillSheet({
  open,
  bill,
  onClose,
}: {
  open: boolean;
  bill: Bill | null;
  onClose: () => void;
}) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title={bill ? `Pay ${bill.name}` : "Pay bill"}
      maxWidthClass="sm:max-w-md"
    >
      {bill && <PayBillForm bill={bill} onClose={onClose} />}
    </SheetModal>
  );
}

function PayBillForm({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const { today, usableAccounts, payBill, deleteTransactions } = useFinance();
  const { showToast } = useUndoToast();
  const { money } = useFormat();
  const [amount, setAmount] = useState(centsToInputValue(bill.amountCents));
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(
    (usableAccounts.find((a) => a.role === "bills") ?? usableAccounts[0])?.id ??
      ""
  );
  const [error, setError] = useState<string | null>(null);

  if (usableAccounts.length === 0) {
    return (
      <EmptyState
        title="No accounts yet"
        description="Add the account you pay bills from on the Dashboard."
      />
    );
  }

  const amountCents = parseAmountToCents(amount) ?? 0;
  const account = usableAccounts.find((a) => a.id === accountId);
  const risk = account ? getOutflowRisk(account, amountCents) : "none";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = payBill({ billId: bill.id, accountId, date, amountCents });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    showToast({
      message: `Paid ${money(amountCents)} for ${bill.name}`,
      onUndo: () => deleteTransactions([result.value.id]),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <AccountField
        label="From"
        value={accountId}
        onChange={(e) => setAccountId(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <MoneyField
          label="Amount"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
        />
        <DateField
          label="Date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setError(null);
          }}
        />
      </div>
      {account && risk !== "none" && (
        <InlineAlert tone="warning">
          {risk === "goes_negative"
            ? `${account.name} holds ${money(account.balanceCents)}, so this overdraws it.`
            : `This takes ${account.name} below its ${money(account.floorCents ?? 0)} floor.`}
        </InlineAlert>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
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
