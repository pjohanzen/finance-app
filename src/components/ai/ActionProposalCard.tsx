"use client";

import React from "react";
import {
  Check,
  ArrowRight,
  MinusCircle,
  ArrowLeftRight,
  ShoppingBag,
  Clock,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel } from "@/lib/accounts";
import { ProposedAction } from "@/lib/ai/types";
import { Money } from "@/components/ui/Money";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";

export type ProposalStatus = "pending" | "confirmed" | "dismissed";

interface ActionProposalCardProps {
  action: ProposedAction;
  status: ProposalStatus;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function ActionProposalCard({
  action,
  status,
  onConfirm,
  onDismiss,
}: ActionProposalCardProps) {
  const { accounts } = useFinance().state;
  const { date } = useFormat();
  /** Names the bank too: two banks can each have a "Savings". */
  const label = (id: string, name: string) => {
    const account = accounts.find((a) => a.id === id);
    return account ? getAccountLabel(account, accounts) : name;
  };
  const meta = (() => {
    switch (action.type) {
      case "LOG_EXPENSE":
        return {
          title: "Log Expense",
          icon: MinusCircle,
          moneySign: "minus" as const,
          moneyTone: "negative" as const,
          subtitle: `${label(action.accountId, action.accountName)} · ${action.category}${action.note ? ` · ${action.note}` : ""}`,
          detail: date(action.date),
        };
      case "LOG_TRANSFER":
        return {
          title: "Log Transfer",
          icon: ArrowLeftRight,
          moneySign: "none" as const,
          moneyTone: "default" as const,
          subtitle: "",
          detail: date(action.date),
        };
      case "ADD_PLANNED_PURCHASE":
        return {
          title: "Add Planned Purchase",
          icon: ShoppingBag,
          moneySign: "none" as const,
          moneyTone: "default" as const,
          subtitle: `${action.name}${action.note ? ` · ${action.note}` : ""}`,
          detail: action.status === "WAITING" ? "Waiting" : "Planned",
        };
      case "ADD_PENDING_INFLOW":
        return {
          title: "Track Pending Inflow",
          icon: Clock,
          moneySign: "plus" as const,
          moneyTone: "warning" as const,
          subtitle: `${action.source}${action.note ? ` · ${action.note}` : ""}`,
          detail: action.expectedDate
            ? `Expected ${date(action.expectedDate)} · Waiting on external party`
            : "Waiting on external party",
        };
    }
  })();

  const Icon = meta.icon;

  return (
    <div
      className={`rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-3.5 transition ${
        status === "dismissed" ? "opacity-50" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Icon
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--apple-text-secondary)]"
            strokeWidth={1.75}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--apple-text)]">
                {meta.title}
              </span>
              {status === "confirmed" && (
                <StatusBadge variant="positive">Confirmed</StatusBadge>
              )}
              {status === "dismissed" && (
                <StatusBadge variant="neutral">Dismissed</StatusBadge>
              )}
            </div>
            <div className="mt-0.5 text-xs text-[var(--apple-text)]">
              {action.type === "LOG_TRANSFER" ? (
                <span className="inline-flex flex-wrap items-center gap-1">
                  <span>{label(action.fromAccountId, action.fromAccountName)}</span>
                  <ArrowRight
                    className="h-3 w-3 text-[var(--apple-text-secondary)]"
                    strokeWidth={1.75}
                    aria-label="to"
                  />
                  <span>{label(action.toAccountId, action.toAccountName)}</span>
                  {action.note ? (
                    <span className="text-[var(--apple-text-secondary)]">
                      · {action.note}
                    </span>
                  ) : null}
                </span>
              ) : (
                meta.subtitle
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--apple-text-secondary)]">
              {meta.detail}
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <Money
            cents={action.amountCents}
            size="sm"
            sign={meta.moneySign}
            tone={meta.moneyTone}
          />
        </div>
      </div>

      {status === "pending" && (
        <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--apple-divider)] pt-2.5">
          <Button size="sm" variant="plain" onClick={onDismiss}>
            Dismiss
          </Button>
          <Button
            size="sm"
            onClick={onConfirm}
            icon={<Check className="h-4 w-4" strokeWidth={1.75} />}
          >
            Confirm
          </Button>
        </div>
      )}
    </div>
  );
}
