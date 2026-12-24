"use client";

import React from "react";
import { Pencil, Plus } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import {
  BillStatus,
  getAnnualBillsTotal,
  getBillStatus,
  getCutoffBillsTotal,
  isAnnualBill,
  isBillPayable,
} from "@/lib/bills";
import { parseISODate } from "@/lib/dates";
import { Bill } from "@/types/finance";
import { BillSheet } from "@/components/bills/BillSheet";
import { PayBillSheet } from "@/components/bills/PayBillSheet";
import { useSheet } from "@/components/bills/useSheet";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState, InlineAlert } from "@/components/ui/Feedback";
import { GroupedList } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";
import { Switch } from "@/components/ui/Switch";

function describeStatus(
  { state, nextDueDate, daysUntilDue }: BillStatus,
  date: (iso: string) => string
): { text: string; className: string } {
  const quiet = "text-[var(--apple-text-secondary)]";
  if (state === "paused") return { text: "Paused", className: quiet };
  if (state === "finished") return { text: "Fully paid", className: quiet };
  if (!nextDueDate || daysUntilDue === null) {
    return { text: "No due date", className: quiet };
  }
  if (state === "overdue") {
    return {
      text: `Overdue since ${date(nextDueDate)}`,
      className: "font-medium text-[var(--apple-red-text)]",
    };
  }
  const when =
    daysUntilDue === 0
      ? "Due today"
      : daysUntilDue === 1
        ? "Due tomorrow"
        : `Due ${date(nextDueDate)}, in ${daysUntilDue} days`;
  return {
    text: when,
    className:
      state === "due_soon"
        ? "font-medium text-[var(--apple-orange-text)]"
        : quiet,
  };
}

function BillRow({
  bill,
  onEdit,
  onPay,
  onProblem,
}: {
  bill: Bill;
  onEdit: () => void;
  onPay: () => void;
  onProblem: (error: string | null) => void;
}) {
  const { state, today, updateBill } = useFinance();
  const { date } = useFormat();
  const status = describeStatus(
    getBillStatus(bill, {
      transactions: state.transactions,
      cutoffs: state.paySchedule.cutoffs,
      today: parseISODate(today) ?? undefined,
    }),
    date
  );
  const extras = [
    bill.isInstallment && bill.remainingMonths
      ? `${bill.remainingMonths} ${bill.remainingMonths === 1 ? "month" : "months"} left`
      : null,
    bill.category,
    bill.notes,
  ].filter(Boolean);

  return (
    <li className="relative flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 after:absolute after:bottom-0 after:left-4 after:right-0 after:h-px after:bg-[var(--apple-divider)] last:after:hidden">
      <div className="min-w-0 flex-1 basis-40">
        <div
          className={`break-words text-[15px] font-medium ${
            bill.active
              ? "text-[var(--apple-text)]"
              : "text-[var(--apple-text-secondary)]"
          }`}
        >
          {bill.name}
        </div>
        <div className={`mt-0.5 text-xs ${status.className}`}>{status.text}</div>
        {extras.length > 0 && (
          <div className="mt-0.5 break-words text-xs text-[var(--apple-text-secondary)]">
            {extras.join(" · ")}
          </div>
        )}
      </div>
      <Money
        cents={bill.amountCents}
        size="md"
        tone={bill.active ? "default" : "muted"}
        className="shrink-0"
      />
      <div className="-mr-2 flex w-full items-center justify-end gap-1 sm:ml-auto sm:w-auto">
        <Button
          size="sm"
          variant="tinted"
          disabled={!isBillPayable(bill)}
          aria-label={`Pay ${bill.name}`}
          onClick={onPay}
        >
          Pay
        </Button>
        <IconButton label={`Edit ${bill.name}`} onClick={onEdit}>
          <Pencil className="h-4 w-4" strokeWidth={1.75} />
        </IconButton>
        <Switch
          checked={bill.active}
          onChange={(active) => {
            const result = updateBill(bill.id, { active });
            onProblem(result.ok ? null : result.error);
          }}
          label={`${bill.name} is active`}
        />
      </div>
    </li>
  );
}

export function BillList({
  onSetPayDates,
  onProblem,
}: {
  onSetPayDates: () => void;
  onProblem: (error: string | null) => void;
}) {
  const { state } = useFinance();
  const { cutoffs } = state.paySchedule;
  const sheet = useSheet<"edit" | "pay", Bill>();

  if (cutoffs.length === 0 && state.bills.length === 0) {
    return (
      <GroupedList>
        <EmptyState
          title="Set your pay dates first"
          description="Each bill belongs to the payday that covers it."
          action={<Button onClick={onSetPayDates}>Set Pay Dates</Button>}
        />
      </GroupedList>
    );
  }

  const monthly = state.bills.filter((b) => !isAnnualBill(b));
  const annual = state.bills.filter(isAnnualBill);
  const cutoffIds = new Set(cutoffs.map((c) => c.id));
  const unassigned = monthly.filter((b) => !cutoffIds.has(b.cutoffId));

  const rows = (bills: Bill[]) => (
    <ul>
      {bills.map((bill) => (
        <BillRow
          key={bill.id}
          bill={bill}
          onEdit={() => sheet.open("edit", bill)}
          onPay={() => sheet.open("pay", bill)}
          onProblem={onProblem}
        />
      ))}
    </ul>
  );
  const total = (cents: number, unit: string) => (
    <span className="text-xs text-[var(--apple-text-secondary)]">
      <Money cents={cents} size="sm" /> {unit}
    </span>
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button
          onClick={() => sheet.open("edit", null)}
          icon={<Plus className="h-4 w-4" strokeWidth={1.75} />}
        >
          Add Bill
        </Button>
      </div>

      {unassigned.length > 0 && (
        <div className="space-y-3">
          <InlineAlert tone="warning">
            No payday sets money aside for the unassigned bills. Edit each one to
            choose a cutoff.
          </InlineAlert>
          <GroupedList title="Unassigned">{rows(unassigned)}</GroupedList>
        </div>
      )}

      {cutoffs.map((cutoff) => {
        const bills = monthly.filter((b) => b.cutoffId === cutoff.id);
        return (
          <GroupedList
            key={cutoff.id}
            title={cutoff.label}
            headerRight={total(
              getCutoffBillsTotal(state.bills, cutoff.id),
              "a month"
            )}
          >
            {bills.length > 0 ? (
              rows(bills)
            ) : (
              <p className="px-4 py-4 text-xs text-[var(--apple-text-secondary)]">
                No bills on this cutoff yet.
              </p>
            )}
          </GroupedList>
        );
      })}

      {annual.length > 0 && (
        <GroupedList
          title="Annual renewals"
          headerRight={total(getAnnualBillsTotal(state.bills), "a year")}
          footer="Not part of any cutoff total. Set money aside for these separately."
        >
          {rows(annual)}
        </GroupedList>
      )}

      <BillSheet
        open={sheet.kind === "edit"}
        openId={sheet.openId}
        bill={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
      <PayBillSheet
        open={sheet.kind === "pay"}
        openId={sheet.openId}
        bill={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
    </div>
  );
}
