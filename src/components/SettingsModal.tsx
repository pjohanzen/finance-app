"use client";

import React, { useRef, useState } from "react";
import { Copy, Download, RotateCcw, Upload } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { centsToInputValue, parseAmountToCents } from "@/lib/currency";
import { downloadFile } from "@/lib/download";
import { PRE_MIGRATION_KEY, UNREADABLE_KEY } from "@/lib/storage";
import { DEFAULT_EMAIL_REGEX } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { AlertTone, InlineAlert } from "@/components/ui/Feedback";
import { MoneyField, TextField } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  // Goes up when all data is replaced, so no old value stays in a field and is saved.
  const [replaced, setReplaced] = useState(0);
  const handleReplaced = () => setReplaced((n) => n + 1);
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title="Settings & Backup"
      maxWidthClass="sm:max-w-xl"
    >
      {/* Mounted on open, so the fields start from what is saved now. */}
      <div className="space-y-6 divide-y divide-[var(--apple-divider)] [&>*+*]:pt-6">
        <Appearance />
        <Preferences key={replaced} />
        <Backup onReplaced={handleReplaced} />
        <Reset onReplaced={handleReplaced} />
      </div>
    </SheetModal>
  );
}

function Appearance() {
  const { state, updateSettings } = useFinance();
  return (
    <section className="flex items-center justify-between gap-4">
      <h3 className="text-sm font-semibold">Appearance</h3>
      <SegmentedControl
        layoutId="settings-theme-toggle"
        label="Theme"
        size="sm"
        value={state.settings.theme}
        onChange={(theme) => updateSettings({ theme })}
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
      />
    </section>
  );
}

function regexProblem(pattern: string): string | null {
  try {
    // One extra empty alternative always matches, which exposes the group count.
    const groups = new RegExp(`${pattern}|`).exec("")!.length - 1;
    return groups > 0 ? null : "Put the amount in parentheses: ([0-9,.]+)";
  } catch {
    return "This is not a valid pattern.";
  }
}

function isLocale(value: string): boolean {
  try {
    return Intl.NumberFormat.supportedLocalesOf(value).length > 0;
  } catch {
    return false;
  }
}

function Preferences() {
  const { state, updateSettings } = useFinance();
  const { settings } = state;
  const [symbol, setSymbol] = useState(settings.currencySymbol);
  const [locale, setLocale] = useState(settings.locale);
  const [minPace, setMinPace] = useState(
    settings.minDailyPaceCents > 0
      ? centsToInputValue(settings.minDailyPaceCents)
      : ""
  );
  const [regex, setRegex] = useState(settings.emailRegexPattern);
  const { errors, setErrors, clearError } = useFieldErrors();
  const [saved, setSaved] = useState(false);

  const edit =
    (key: string, set: (value: string) => void) =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      set(e.target.value);
      setSaved(false);
      clearError(key);
    };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const minCents = minPace.trim() ? parseAmountToCents(minPace) : 0;
    const pattern = regex.trim() || DEFAULT_EMAIL_REGEX;
    const patternError = regexProblem(pattern);
    const found: Record<string, string> = {
      ...(symbol.trim() ? {} : { symbol: "Enter a symbol, such as ₱." }),
      ...(isLocale(locale.trim())
        ? {}
        : { locale: "Enter a locale code, such as en-PH." }),
      ...(minCents === null || minCents < 0
        ? { minPace: "Enter an amount, or leave it blank." }
        : {}),
      ...(patternError ? { regex: patternError } : {}),
    };
    setErrors(found);
    if (Object.keys(found).length > 0 || minCents === null) return;
    updateSettings({
      currencySymbol: symbol.trim(),
      locale: locale.trim(),
      minDailyPaceCents: minCents,
      emailRegexPattern: pattern,
    });
    setRegex(pattern);
    setSaved(true);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3">
      <h3 className="text-sm font-semibold">Preferences</h3>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Currency symbol"
          value={symbol}
          maxLength={4}
          error={errors.symbol}
          onChange={edit("symbol", setSymbol)}
        />
        <TextField
          label="Number format"
          value={locale}
          error={errors.locale}
          onChange={edit("locale", setLocale)}
        />
      </div>
      <MoneyField
        label="Minimum per day"
        hint="Purchases that push your daily money below this are marked as a hold."
        value={minPace}
        error={errors.minPace}
        onChange={edit("minPace", setMinPace)}
      />
      <TextField
        label="Payroll email pattern (regular expression)"
        hint="Finds the payout amount in an email you paste. Leave blank for the default."
        value={regex}
        error={errors.regex}
        spellCheck={false}
        autoComplete="off"
        onChange={edit("regex", setRegex)}
      />
      <div className="flex items-center justify-end gap-3">
        <span
          role="status"
          className="text-xs font-medium text-[var(--apple-green-text)]"
        >
          {saved && "Preferences saved"}
        </span>
        <Button type="submit" size="sm">
          Save Preferences
        </Button>
      </div>
    </form>
  );
}

/** Copies set aside by the app itself, when there are any. */
function readKeptCopies() {
  const read = (key: string) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  return [
    {
      label: "Data from before the last upgrade",
      filename: "payday-router-before-upgrade.json",
      text: read(PRE_MIGRATION_KEY),
    },
    {
      label: "Data that could not be read",
      filename: "payday-router-unreadable-data.json",
      text: read(UNREADABLE_KEY),
    },
  ].flatMap((copy) => (copy.text ? [{ ...copy, text: copy.text }] : []));
}

function Backup({ onReplaced }: { onReplaced: () => void }) {
  const { today, exportStateJson, importStateJson } = useFinance();
  const { showToast } = useUndoToast();
  const [pasted, setPasted] = useState("");
  const [message, setMessage] = useState<{
    tone: AlertTone;
    text: string;
  } | null>(null);
  const [keptCopies] = useState(readKeptCopies);
  const fileRef = useRef<HTMLInputElement>(null);

  const restore = (text: string) => {
    const previous = exportStateJson();
    const result = importStateJson(text);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      return;
    }
    onReplaced();
    setPasted("");
    setMessage({
      tone: "success",
      text: "Backup restored. It replaced what was here before.",
    });
    showToast({
      message: "Backup restored",
      durationMs: 15_000,
      onUndo: () => {
        const undone = importStateJson(previous);
        if (undone.ok) {
          onReplaced();
          setMessage(null);
        }
        return undone;
      },
    });
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      restore(await file.text());
    } catch {
      setMessage({ tone: "error", text: "That file could not be opened." });
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportStateJson());
      setMessage({ tone: "success", text: "Backup copied to the clipboard." });
    } catch {
      setMessage({
        tone: "error",
        text: "The browser blocked copying. Download the file instead.",
      });
    }
  };

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Backup</h3>
        <p className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
          Your data lives only in this browser. Clearing site data erases it, and
          some browsers do that after a few weeks without a visit. Keep a recent
          backup file somewhere safe.
        </p>
      </div>
      {message && <InlineAlert tone={message.tone}>{message.text}</InlineAlert>}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="tinted"
          icon={<Download className="h-4 w-4" strokeWidth={1.75} />}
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
        <Button
          size="sm"
          variant="secondary"
          icon={<Copy className="h-4 w-4" strokeWidth={1.75} />}
          onClick={handleCopy}
        >
          Copy
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Upload className="h-4 w-4" strokeWidth={1.75} />}
          onClick={() => fileRef.current?.click()}
        >
          Restore from File
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFile}
          className="hidden"
          aria-label="Backup file"
        />
      </div>
      <div>
        <label
          htmlFor="backup-text"
          className="mb-1 block text-xs text-[var(--apple-text-secondary)]"
        >
          Or paste a backup
        </label>
        <textarea
          id="backup-text"
          rows={2}
          value={pasted}
          spellCheck={false}
          onChange={(e) => setPasted(e.target.value)}
          className="w-full rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-3 font-mono text-xs focus:border-[var(--apple-blue)]"
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={!pasted.trim()}
          onClick={() => restore(pasted)}
          className="mt-1"
        >
          Restore Pasted Text
        </Button>
      </div>
      {keptCopies.map((copy) => (
        <div
          key={copy.filename}
          className="flex items-center justify-between gap-3 text-xs text-[var(--apple-text-secondary)]"
        >
          {copy.label}
          <Button
            size="sm"
            variant="plain"
            onClick={() =>
              downloadFile(copy.filename, copy.text, "application/json")
            }
          >
            Download
          </Button>
        </div>
      ))}
    </section>
  );
}

function Reset({ onReplaced }: { onReplaced: () => void }) {
  const { resetAllData, exportStateJson, importStateJson } = useFinance();
  const { showToast } = useUndoToast();
  const [confirming, setConfirming] = useState(false);

  const handleReset = () => {
    const previous = exportStateJson();
    resetAllData();
    onReplaced();
    setConfirming(false);
    showToast({
      message: "Everything erased",
      onUndo: () => {
        const undone = importStateJson(previous);
        if (undone.ok) onReplaced();
        return undone;
      },
      durationMs: 15_000,
    });
  };

  return (
    <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h3 className="text-sm font-semibold text-[var(--apple-red-text)]">
          Erase everything
        </h3>
        <p className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
          Removes every account, bill, rule, and entry from this browser.
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        {confirming ? (
          <>
            <Button
              size="sm"
              variant="plain"
              onClick={() => setConfirming(false)}
            >
              Keep My Data
            </Button>
            <Button size="sm" variant="danger" onClick={handleReset}>
              Yes, Erase
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="danger"
            icon={<RotateCcw className="h-4 w-4" strokeWidth={1.75} />}
            onClick={() => setConfirming(true)}
          >
            Erase
          </Button>
        )}
      </div>
    </section>
  );
}
