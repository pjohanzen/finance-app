"use client";

import React, { useRef, useState } from "react";
import { Download, Upload, RotateCcw, Check, Copy } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { DEFAULT_EMAIL_REGEX } from "@/types/finance";
import { SheetModal } from "@/components/ui/SheetModal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const {
    state,
    updateSettings,
    exportStateJson,
    importStateJson,
    resetAllData,
  } = useFinance();

  const [currencySymbol, setCurrencySymbol] = useState(
    state.settings.currencySymbol
  );
  const [locale, setLocale] = useState(state.settings.locale);
  const [minPaceInput, setMinPaceInput] = useState(
    centsToInputValue(state.settings.minDailyPaceCents)
  );
  const [regexInput, setRegexInput] = useState(
    state.settings.emailRegexPattern
  );
  const [importText, setImportText] = useState("");
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const minCents = parseAmountToCents(minPaceInput);
    updateSettings({
      currencySymbol: currencySymbol.trim() || "₱",
      locale: locale.trim() || "en-PH",
      minDailyPaceCents: Math.max(0, minCents ?? 0),
      emailRegexPattern: regexInput.trim() || DEFAULT_EMAIL_REGEX,
    });
    setStatusMsg({ type: "ok", text: "Preferences saved." });
  };

  const handleDownloadJson = () => {
    const json = exportStateJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payday-router-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg({ type: "ok", text: "JSON backup downloaded." });
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportStateJson());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMsg({ type: "err", text: "Could not copy to clipboard." });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? "");
      const res = importStateJson(content);
      if (res.ok) {
        setStatusMsg({ type: "ok", text: "Backup restored successfully." });
        setImportText("");
      } else {
        setStatusMsg({ type: "err", text: res.error ?? "Import failed." });
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleImportPaste = () => {
    if (!importText.trim()) return;
    const res = importStateJson(importText);
    if (res.ok) {
      setStatusMsg({ type: "ok", text: "Backup restored successfully." });
      setImportText("");
    } else {
      setStatusMsg({ type: "err", text: res.error ?? "Import failed." });
    }
  };

  const handleReset = () => {
    resetAllData();
    setConfirmReset(false);
    setStatusMsg({ type: "ok", text: "All local data wiped to blank state." });
  };

  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title="Settings & Data"
      subtitle={`Local browser storage · Schema v${state.schemaVersion}`}
      maxWidthClass="sm:max-w-xl"
    >
      <div className="space-y-5">
        {statusMsg && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
              statusMsg.type === "ok"
                ? "bg-[var(--apple-green-subtle)] text-[var(--apple-green)]"
                : "bg-[var(--apple-red-subtle)] text-[var(--apple-red)]"
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {/* Appearance */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-[var(--apple-text)]">
              Appearance
            </div>
            <div className="text-xs text-[var(--apple-text-secondary)]">
              Switch between Light and Dark mode
            </div>
          </div>
          <SegmentedControl
            layoutId="settings-theme-toggle"
            label="Theme"
            size="sm"
            value={state.settings.theme}
            onChange={(val) => updateSettings({ theme: val })}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </div>

        <div className="border-t border-[var(--apple-divider)]" />

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                Currency Symbol
              </label>
              <input
                type="text"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                placeholder="₱"
                className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                Number Locale
              </label>
              <input
                type="text"
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                placeholder="en-PH"
                className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm focus:border-[var(--apple-blue)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--apple-text-secondary)]">
                Min Daily Guardrail
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={minPaceInput}
                onChange={(e) => setMinPaceInput(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 text-sm tabular-nums focus:border-[var(--apple-blue)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs text-[var(--apple-text-secondary)]">
                Payroll Email Amount Regex
              </label>
              <button
                type="button"
                onClick={() => setRegexInput(DEFAULT_EMAIL_REGEX)}
                className="text-xs font-medium text-[var(--apple-blue)] hover:opacity-80"
              >
                Reset default
              </button>
            </div>
            <input
              type="text"
              value={regexInput}
              onChange={(e) => setRegexInput(e.target.value)}
              className="min-h-[40px] w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3 font-mono text-xs focus:border-[var(--apple-blue)] focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="min-h-[38px] rounded-xl bg-[var(--apple-blue)] px-4 text-xs font-medium text-white hover:bg-[var(--apple-blue-hover)] active:scale-95"
            >
              Save Preferences
            </button>
          </div>
        </form>

        <div className="border-t border-[var(--apple-divider)]" />

        <div className="space-y-3">
          <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
            JSON Backup &amp; Restore
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--apple-fill-subtle)] px-3.5 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-95"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Export JSON
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--apple-fill-subtle)] px-3.5 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-95"
            >
              {copied ? (
                <Check
                  className="h-3.5 w-3.5 text-[var(--apple-green)]"
                  strokeWidth={2}
                />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {copied ? "Copied" : "Copy JSON"}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--apple-fill-subtle)] px-3.5 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-95"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              Import File
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>

          <div className="space-y-2">
            <textarea
              rows={3}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='Or paste exported JSON here: {"schemaVersion": 1, ...}'
              className="w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-3 font-mono text-xs focus:border-[var(--apple-blue)] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleImportPaste}
              disabled={!importText.trim()}
              className="min-h-[36px] rounded-xl bg-[var(--apple-fill-subtle)] px-3.5 text-xs font-medium text-[var(--apple-text)] disabled:opacity-40"
            >
              Import Pasted JSON
            </button>
          </div>
        </div>

        <div className="border-t border-[var(--apple-divider)]" />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium text-[var(--apple-red)]">
              Reset All Data
            </div>
            <p className="text-xs text-[var(--apple-text-secondary)]">
              Wipes accounts, bills, rules, transactions, and inflows back to
              blank.
            </p>
          </div>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--apple-red-subtle)] px-3.5 text-xs font-medium text-[var(--apple-red)] transition active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              Reset App
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[36px] rounded-xl bg-[var(--apple-red)] px-3.5 text-xs font-medium text-white active:scale-95"
              >
                Confirm Wipe
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[36px] rounded-xl bg-[var(--apple-fill-subtle)] px-3 text-xs font-medium text-[var(--apple-text)]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </SheetModal>
  );
}
