"use client";

import React from "react";
import { useFinance } from "@/context/FinanceContext";
import { downloadFile } from "@/lib/download";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";

/** Warnings about the saved data itself. Empty in normal use. */
export function DataSafetyBanners() {
  const { recovery, dismissRecovery, saveFailed, exportStateJson, today } =
    useFinance();
  if (!recovery && !saveFailed) return null;

  return (
    <div className="mb-6 space-y-3">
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
