"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { getAccountLabel } from "@/lib/accounts";
import { downloadFile } from "@/lib/download";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";

/** Warnings about the saved data itself. Empty in normal use. */
export function DataSafetyBanners() {
  const {
    recovery,
    dismissRecovery,
    saveFailed,
    balanceDrift,
    repairBalanceDrift,
    acceptBalanceDrift,
    undoBalanceDriftFix,
    state,
    exportStateJson,
    today,
  } = useFinance();
  const { money } = useFormat();
  const { showToast } = useUndoToast();

  const handleRepair = () => {
    const result = repairBalanceDrift();
    if (result.ok) {
      showToast({
        message: "Balances now match their entries",
        onUndo: () => undoBalanceDriftFix(result.value.previous),
      });
    } else {
      showToast({ message: result.error, durationMs: 8000 });
    }
  };

  const handleKeep = () => {
    const result = acceptBalanceDrift();
    if (result.ok) {
      showToast({
        message: "Kept the saved balances",
        onUndo: () => undoBalanceDriftFix(result.value.previous),
      });
    } else {
      showToast({ message: result.error, durationMs: 8000 });
    }
  };

  const driftItems = balanceDrift.map(({ accountId, driftCents }) => {
    const account = state.accounts.find((a) => a.id === accountId);
    const label = account
      ? getAccountLabel(account, state.accounts)
      : "An account";
    const amount = money(Math.abs(driftCents));
    const direction = driftCents < 0 ? "less" : "more";
    return { accountId, label, amount, direction };
  });

  if (!recovery && !saveFailed && driftItems.length === 0) return null;

  return (
    <div className="mb-6 space-y-3">
      {driftItems.length > 0 && (
        <InlineAlert
          tone="warning"
          action={
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={handleRepair}>
                Use Entries
              </Button>
              <Button size="sm" variant="plain" onClick={handleKeep}>
                Keep Balances
              </Button>
            </span>
          }
        >
          {driftItems.length === 1 ? (
            <p>
              The saved balance of {driftItems[0].label} is{" "}
              <span className="tabular-nums">{driftItems[0].amount}</span>{" "}
              {driftItems[0].direction} than its entries add up to.
            </p>
          ) : (
            <>
              <p>
                Saved balances of {driftItems.length} accounts do not match
                their entries:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {driftItems.map((item) => (
                  <li key={item.accountId}>
                    {item.label} is{" "}
                    <span className="tabular-nums">{item.amount}</span>{" "}
                    {item.direction} than its entries add up to.
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-1">
            Use Entries sets each balance to what its entries add up to. Keep
            Balances treats the saved balance as correct.
          </p>
        </InlineAlert>
      )}
      {saveFailed && (
        <InlineAlert
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                downloadFile(
                  `payday-router-backup-${today}.json`,
                  exportStateJson(),
                  "application/json"
                )
              }
            >
              Download Backup
            </Button>
          }
        >
          Your browser is not saving changes. Its storage may be full or blocked.
          Download a backup before you close this tab.
        </InlineAlert>
      )}
      {recovery && (
        <InlineAlert
          tone="error"
          action={
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadFile(
                    "payday-router-unreadable-data.json",
                    recovery.rawText,
                    "application/json"
                  )
                }
              >
                Download It
              </Button>
              <Button size="sm" variant="plain" onClick={dismissRecovery}>
                {recovery.stored ? "Dismiss" : "Start Empty"}
              </Button>
            </span>
          }
        >
          Your saved data could not be read, so this workspace is empty.{" "}
          {recovery.stored
            ? "The original is kept, and you can also get it later in Settings."
            : "Storage is full, so there is no second copy. Download it now: Start Empty replaces it, and until then nothing here is saved."}{" "}
          Reason: {recovery.reason}
        </InlineAlert>
      )}
    </div>
  );
}
