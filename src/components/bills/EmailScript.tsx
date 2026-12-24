"use client";

import React, { useMemo, useState } from "react";
import { Copy, Download } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { downloadFile } from "@/lib/download";
import { generateGoogleAppsScript } from "@/lib/gasGenerator";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { TextField } from "@/components/ui/Field";

/** Builds a Google Apps Script the user can run in their own Google account. */
export function EmailScript() {
  const { state, updateSettings } = useFinance();
  const { gasEmailKeywords, gasRecipientEmail } = state.settings;
  const [copyResult, setCopyResult] = useState<"copied" | "blocked" | null>(null);
  const script = useMemo(
    () =>
      generateGoogleAppsScript(state, {
        emailKeywords: gasEmailKeywords,
        recipientEmail: gasRecipientEmail,
      }),
    [state, gasEmailKeywords, gasRecipientEmail]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(script);
      setCopyResult("copied");
    } catch {
      setCopyResult("blocked");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--apple-text-secondary)]">
        Optional. This script reads your payroll email in Gmail and sends you the
        split for that payday. It runs in your own Google account, and this app
        never sees your mail. Copy it again whenever your bills or rules change.
      </p>
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-4 sm:grid-cols-2">
        <TextField
          label="Gmail search for your payroll email"
          placeholder='from:payroll@example.com subject:"payslip"'
          value={gasEmailKeywords}
          onChange={(e) => {
            updateSettings({ gasEmailKeywords: e.target.value });
            setCopyResult(null);
          }}
        />
        <TextField
          label="Send the split to"
          type="email"
          placeholder="Your own Google address"
          value={gasRecipientEmail}
          onChange={(e) => {
            updateSettings({ gasRecipientEmail: e.target.value });
            setCopyResult(null);
          }}
        />
      </div>
      <pre
        tabIndex={0}
        aria-label="Script"
        className="max-h-[50vh] overflow-auto rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-4 font-mono text-xs leading-relaxed"
      >
        {script}
      </pre>
      {copyResult === "blocked" && (
        <InlineAlert tone="error">
          The browser blocked copying. Download the file instead.
        </InlineAlert>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span
          role="status"
          className="mr-2 text-xs font-medium text-[var(--apple-green-text)]"
        >
          {copyResult === "copied" && "Copied"}
        </span>
        <Button
          variant="secondary"
          icon={<Download className="h-4 w-4" strokeWidth={1.75} />}
          onClick={() =>
            downloadFile("payday-router.gs", script, "text/plain;charset=utf-8")
          }
        >
          Download
        </Button>
        <Button
          icon={<Copy className="h-4 w-4" strokeWidth={1.75} />}
          onClick={handleCopy}
        >
          Copy Script
        </Button>
      </div>
    </div>
  );
}
