"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { getAccountLabel, getFloorStatus } from "@/lib/accounts";
import { AlertTone, InlineAlert } from "@/components/ui/Feedback";

/** Overdrawn accounts and floors that are broken or close to it. Empty when all is well. */
export function AccountAlerts() {
  const { state, usableAccounts } = useFinance();
  const { money } = useFormat();

  const alerts = usableAccounts.flatMap(
    (account): Array<{ id: string; tone: AlertTone; text: string }> => {
      const name = getAccountLabel(account, state.accounts);
      const floor = getFloorStatus(account);
      if (account.balanceCents < 0) {
        return [
          {
            id: account.id,
            tone: "error",
            text: `${name} is overdrawn by ${money(-account.balanceCents)}.`,
          },
        ];
      }
      if (floor.state === "breached") {
        return [
          {
            id: account.id,
            tone: "error",
            text: `${name} is ${money(-floor.headroomCents)} below its ${money(floor.floorCents)} floor.`,
          },
        ];
      }
      if (floor.state === "low") {
        return [
          {
            id: account.id,
            tone: "warning",
            text: `${name} is only ${money(floor.headroomCents)} above its ${money(floor.floorCents)} floor.`,
          },
        ];
      }
      return [];
    }
  );
  if (alerts.length === 0) return null;

  return (
    <div className="space-y-2">
      {alerts.map((a) => (
        <InlineAlert key={a.id} tone={a.tone}>
          {a.text}
        </InlineAlert>
      ))}
    </div>
  );
}
