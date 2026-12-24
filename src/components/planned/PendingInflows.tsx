"use client";

import React, { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { InflowInput } from "@/lib/stateOps";
import { PendingInflow } from "@/types/finance";
import {
  describeExpectedDate,
  sortByExpectedDate,
} from "@/components/planned/expectedDate";
import { HistoryItem, HistoryList } from "@/components/planned/HistoryList";
import { InflowSheet } from "@/components/planned/InflowSheet";
import { ItemRow } from "@/components/planned/ItemRow";
import { ReceiveSheet } from "@/components/planned/ReceiveSheet";
import { getError } from "@/components/planned/undo";
import { useSheet } from "@/components/planned/useSheet";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Feedback";
import { GroupedList } from "@/components/ui/GroupedList";
import { Money } from "@/components/ui/Money";

type OpenStatus = NonNullable<InflowInput["status"]>;

/** Each group, and what its one-tap button does. */
const GROUPS: Array<{
  status: OpenStatus;
  title: string;
  next: OpenStatus;
  action: string;
  moved: string;
}> = [
  {
    status: "PLANNED",
    title: "Planned",
    next: "WAITING ON EXTERNAL PARTY",
    action: "Mark Waiting",
    moved: "is now waiting",
  },
  {
    status: "WAITING ON EXTERNAL PARTY",
    title: "Waiting on external party",
    next: "PLANNED",
    action: "Mark Planned",
    moved: "is now planned",
  },
];

export function PendingInflows({
  onProblem,
}: {
  onProblem: (error: string | null) => void;
}) {
  const {
    state,
    today,
    pendingInflowsTotalCents,
    updatePendingInflow,
    undoReceivedInflow,
  } = useFinance();
  const { date, money } = useFormat();
  const { showToast } = useUndoToast();
  const sheet = useSheet<"edit" | "receive", PendingInflow>();
  // A moved row is built again in the other group, so its button takes focus back.
  const [movedId, setMovedId] = useState<string | null>(null);

  const pending = sortByExpectedDate(
    state.pendingInflows.filter((i) => i.status !== "COMPLETED")
  );
  const received = state.pendingInflows.filter((i) => i.status === "COMPLETED");

  const move = (inflow: PendingInflow, group: (typeof GROUPS)[number]) => {
    const result = updatePendingInflow(inflow.id, { status: group.next });
    onProblem(getError(result));
    if (!result.ok) return;
    setMovedId(inflow.id);
    showToast({
      message: `${inflow.source} ${group.moved}`,
      onUndo: () =>
        onProblem(
          getError(updatePendingInflow(inflow.id, { status: group.status }))
        ),
    });
  };

  const handleUndo = ({ id, name }: HistoryItem) => {
    const result = undoReceivedInflow(id);
    onProblem(getError(result));
    if (result.ok) showToast({ message: `${name} is pending again` });
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button
          onClick={() => sheet.open("edit", null)}
          icon={<Plus className="h-4 w-4" strokeWidth={1.75} />}
        >
          Add Inflow
        </Button>
      </div>

      {pending.length === 0 ? (
        <GroupedList>
          <EmptyState
            title="No money on the way"
            description="Add money you expect from someone else. It stays out of your cash until you receive it."
          />
        </GroupedList>
      ) : (
        <section className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-5">
          <h2 className="text-xs font-medium text-[var(--apple-text-secondary)]">
            On the way
          </h2>
          <div className="mt-2">
            <Money cents={pendingInflowsTotalCents} size="hero" animate />
          </div>
          <p className="mt-3 text-xs text-[var(--apple-text-secondary)]">
            Not counted as cash. It joins your balances only when you receive it.
          </p>
        </section>
      )}

      {GROUPS.map((group) => {
        const inflows = pending.filter((i) => i.status === group.status);
        if (inflows.length === 0) return null;
        return (
          <GroupedList
            key={group.status}
            title={group.title}
            headerRight={
              <Money
                cents={inflows.reduce((sum, i) => sum + i.amountCents, 0)}
                size="sm"
                tone="muted"
              />
            }
          >
            <ul>
              {inflows.map((inflow) => {
                const expected = describeExpectedDate(
                  inflow.expectedDate,
                  today,
                  date
                );
                return (
                  <ItemRow
                    key={inflow.id}
                    title={inflow.source}
                    cents={inflow.amountCents}
                    actions={
                      <>
                        <Button
                          size="sm"
                          variant="plain"
                          aria-label={`${group.action}: ${inflow.source}`}
                          autoFocus={movedId === inflow.id}
                          onClick={() => move(inflow, group)}
                        >
                          {group.action}
                        </Button>
                        <Button
                          size="sm"
                          variant="tinted"
                          aria-label={`Receive from ${inflow.source}`}
                          onClick={() => sheet.open("receive", inflow)}
                        >
                          Receive
                        </Button>
                        <IconButton
                          label={`Edit ${inflow.source}`}
                          onClick={() => sheet.open("edit", inflow)}
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.75} />
                        </IconButton>
                      </>
                    }
                  >
                    <div
                      className={`mt-0.5 text-xs ${
                        expected.isLate
                          ? "font-medium text-[var(--apple-red-text)]"
                          : "text-[var(--apple-text-secondary)]"
                      }`}
                    >
                      {expected.text}
                    </div>
                    {inflow.note && (
                      <div className="mt-0.5 break-words text-xs text-[var(--apple-text-secondary)]">
                        {inflow.note}
                      </div>
                    )}
                  </ItemRow>
                );
              })}
            </ul>
          </GroupedList>
        );
      })}

      <HistoryList
        title="Received"
        direction="in"
        footer="Undo takes the money back out of your accounts. Items you bought with it stay bought."
        undoLabel={(name) => `Undo receiving from ${name}`}
        onUndo={handleUndo}
        items={received.map((i) => {
          const cents = i.receivedCents ?? i.amountCents;
          return {
            id: i.id,
            name: i.source,
            cents,
            transactionIds: i.transactionIds,
            note:
              cents === i.amountCents
                ? i.note
                : [`Expected ${money(i.amountCents)}`, i.note]
                    .filter(Boolean)
                    .join(" · "),
          };
        })}
      />

      <InflowSheet
        open={sheet.kind === "edit"}
        openId={sheet.openId}
        inflow={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
      <ReceiveSheet
        open={sheet.kind === "receive"}
        openId={sheet.openId}
        inflow={sheet.item}
        onClose={sheet.close}
        onProblem={onProblem}
      />
    </div>
  );
}
