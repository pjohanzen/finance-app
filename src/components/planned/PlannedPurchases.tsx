"use client";

import React from "react";
import { Pencil, Plus } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { PlannedPurchase } from "@/types/finance";
import { BuySheet } from "@/components/planned/BuySheet";
import { HistoryItem, HistoryList } from "@/components/planned/HistoryList";
import { ItemRow } from "@/components/planned/ItemRow";
import { PurchaseSheet } from "@/components/planned/PurchaseSheet";
import { usePurchaseCheck } from "@/components/planned/usePurchaseCheck";
import { useSheet } from "@/components/planned/useSheet";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Feedback";
import { GroupedList } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function PlannedPurchases({
  onProblem,
}: {
  onProblem: (error: string | null) => void;
}) {
  const { state, undoPlannedPurchase } = useFinance();
  const { showToast } = useUndoToast();
  const check = usePurchaseCheck();
  const sheet = useSheet<"edit" | "buy", PlannedPurchase>();

  const open = state.plannedPurchases.filter((p) => p.status !== "PURCHASED");
  const bought = state.plannedPurchases.filter((p) => p.status === "PURCHASED");
  const totalCents = open.reduce((sum, p) => sum + p.amountCents, 0);

  const handleUndo = ({ id, name }: HistoryItem) => {
    const result = undoPlannedPurchase(id);
    onProblem(result.ok ? null : result.error);
    if (result.ok) showToast({ message: `${name} is planned again` });
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button
          onClick={() => sheet.open("edit", null)}
          icon={<Plus className="h-4 w-4" strokeWidth={1.75} />}
        >
          Add Item
        </Button>
      </div>

      <GroupedList
        title="Planned purchases"
        headerRight={
          open.length > 0 && (
            <span className="text-xs text-[var(--apple-text-secondary)]">
              <Money cents={totalCents} size="sm" /> in total
            </span>
          )
        }
        footer={
          open.length > 0 &&
          "Each item is checked on its own against wants and daily money above your floors. Pending inflows are not counted."
        }
      >
        {open.length === 0 ? (
          <EmptyState
            title="Nothing planned yet"
            description="Add something you want to buy to see whether your money covers it today."
          />
        ) : (
          <ul>
            {open.map((item) => {
              const { verdict } = check(item.amountCents);
              return (
                <ItemRow
                  key={item.id}
                  title={item.name}
                  badge={
                    item.status === "WAITING" && (
                      <StatusBadge>Waiting</StatusBadge>
                    )
                  }
                  cents={item.amountCents}
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="tinted"
                        aria-label={`Buy ${item.name}`}
                        onClick={() => sheet.open("buy", item)}
                      >
                        Buy
                      </Button>
                      <IconButton
                        label={`Edit ${item.name}`}
                        onClick={() => sheet.open("edit", item)}
                      >
                        <Pencil className="h-4 w-4" strokeWidth={1.75} />
                      </IconButton>
                    </>
                  }
                >
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--apple-text-secondary)]">
                    <StatusBadge variant={verdict.tone}>
                      {verdict.label}
                    </StatusBadge>
                    <span className="min-w-0">{verdict.reason}</span>
                  </div>
                  {item.note && (
                    <div className="mt-1 break-words text-xs text-[var(--apple-text-secondary)]">
                      {item.note}
                    </div>
                  )}
                </ItemRow>
              );
            })}
          </ul>
        )}
      </GroupedList>

      <HistoryList
        title="Bought"
        direction="out"
        footer="Undo removes the ledger entries and puts the money back."
        undoLabel={(name) => `Undo buying ${name}`}
        onUndo={handleUndo}
        items={bought.map((p) => ({
          id: p.id,
          name: p.name,
          cents: p.amountCents,
          transactionIds: p.transactionIds,
          note: p.note,
        }))}
      />

      <PurchaseSheet
        open={sheet.kind === "edit"}
        openId={sheet.openId}
        item={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
      <BuySheet
        open={sheet.kind === "buy"}
        openId={sheet.openId}
        item={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
    </div>
  );
}
