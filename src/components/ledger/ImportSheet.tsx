"use client";

import React, { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import {
  decodeCsv,
  importSizeError,
  ImportPlan,
  ImportProblem,
  planLedgerImport,
} from "@/lib/ledgerCsv";
import { getPartyLabel } from "@/components/ledger/TransactionSummary";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { Money } from "@/components/ui/Money";
import { SheetModal } from "@/components/ui/SheetModal";

const PROBLEMS_SHOWN = 50;

const countEntries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

interface ImportFormProps {
  onClose: () => void;
  onUndoFailed: (error: string) => void;
}

export function ImportSheet({
  open,
  ...form
}: ImportFormProps & { open: boolean }) {
  return (
    <SheetModal
      open={open}
      onClose={form.onClose}
      title="Import entries"
      maxWidthClass="sm:max-w-md"
    >
      <ImportForm {...form} />
    </SheetModal>
  );
}

function ImportForm({ onClose, onUndoFailed }: ImportFormProps) {
  const { state, importTransactions, deleteTransactions } = useFinance();
  const { showToast } = useUndoToast();
  const [filename, setFilename] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [problems, setProblems] = useState<ImportProblem[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const newestFile = useRef<File | null>(null);

  const showProblem = (message: string) => setProblems([{ row: null, message }]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    newestFile.current = file;
    setFilename(file.name);
    setPlan(null);
    setProblems([]);
    const sizeError = importSizeError(file.size);
    if (sizeError) {
      showProblem(sizeError);
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      // Another file was chosen while this one was read.
      if (newestFile.current !== file) return;
      const text = decodeCsv(bytes);
      if (!text.ok) {
        showProblem(text.error);
        return;
      }
      const result = planLedgerImport(text.value, state);
      if (result.ok) setPlan(result.value);
      else setProblems(result.problems);
    } catch {
      showProblem("That file could not be opened.");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan) return;
    const result = importTransactions(plan.toAdd);
    if (!result.ok) {
      setPlan(null);
      showProblem(result.error);
      return;
    }
    const { added } = result.value;
    showToast({
      message: `Added ${countEntries(added.length)}`,
      durationMs: 15_000,
      onUndo: () => {
        const undone = deleteTransactions(added.map((tx) => tx.id));
        if (!undone.ok) onUndoFailed(undone.error);
      },
    });
    onClose();
  };

  const canAdd = plan !== null && plan.toAdd.length > 0;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <p className="text-xs text-[var(--apple-text-secondary)]">
        Choose a CSV file that you exported from this ledger. You see what it
        changes before anything is added.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={canAdd ? "secondary" : "primary"}
          icon={<Upload className="h-4 w-4" strokeWidth={1.75} />}
          onClick={() => fileRef.current?.click()}
        >
          {filename ? "Choose Another File" : "Choose File"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          onChange={handleFile}
          className="hidden"
          aria-label="CSV file"
        />
        {filename && (
          <span className="min-w-0 break-words text-xs text-[var(--apple-text-secondary)]">
            {filename}
          </span>
        )}
      </div>

      {problems.length > 0 && <Problems problems={problems} />}
      {plan && <Preview plan={plan} />}

      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          {plan && !canAdd ? "Done" : "Cancel"}
        </Button>
        {canAdd && (
          <Button type="submit">
            {plan.toAdd.length === 1
              ? "Add 1 Entry"
              : `Add ${plan.toAdd.length} Entries`}
          </Button>
        )}
      </div>
    </form>
  );
}

function Problems({ problems }: { problems: ImportProblem[] }) {
  const hidden = problems.length - PROBLEMS_SHOWN;
  return (
    <div className="space-y-2">
      <InlineAlert tone="error">
        Nothing was imported. Fix{" "}
        {problems.length === 1 ? "this problem" : `these ${problems.length} problems`}
        , then choose the file again.
      </InlineAlert>
      <ul className="space-y-1.5 px-3.5 text-xs">
        {problems.slice(0, PROBLEMS_SHOWN).map(({ row, message }, i) => (
          <li key={i} className="break-words">
            {row !== null && <span className="font-medium">Row {row}: </span>}
            {message}
          </li>
        ))}
        {hidden > 0 && (
          <li className="text-[var(--apple-text-secondary)]">
            And {hidden} more.
          </li>
        )}
      </ul>
    </div>
  );
}

function Preview({ plan }: { plan: ImportPlan }) {
  const { accounts } = useFinance().state;
  const { money } = useFormat();
  const { toAdd, skipped, changed, balances, installmentMonths } = plan;

  return (
    <div className="space-y-4">
      {toAdd.length === 0 && (
        <InlineAlert tone="info">
          Every entry in this file is already in your ledger. There is nothing to
          add.
        </InlineAlert>
      )}
      <dl className="space-y-1.5 text-sm">
        <div className="flex justify-between gap-3">
          <dt>Entries to add</dt>
          <dd className="font-medium tabular-nums">{toAdd.length}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Already in your ledger, skipped</dt>
          <dd className="font-medium tabular-nums">{skipped}</dd>
        </div>
      </dl>
      {changed > 0 && (
        <InlineAlert tone="warning">
          {changed === 1
            ? "1 skipped entry is different in the file."
            : `${changed} skipped entries are different in the file.`}{" "}
          Your ledger keeps its own version.
        </InlineAlert>
      )}
      {toAdd.length > 0 && (
        <div>
          <h3 className="text-xs font-medium text-[var(--apple-text-secondary)]">
            Account balances
          </h3>
          {balances.length === 0 && (
            <p className="mt-1.5 text-xs">No balance changes.</p>
          )}
          <ul className="mt-1.5 divide-y divide-[var(--apple-divider)]">
            {balances.map(({ accountId, beforeCents, afterCents }) => {
              const change = afterCents - beforeCents;
              return (
                <li
                  key={accountId}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-medium">
                      {getPartyLabel(accountId, accounts)}
                    </span>
                    <span className="mt-0.5 block text-xs tabular-nums text-[var(--apple-text-secondary)]">
                      {money(beforeCents)} → {money(afterCents)}
                    </span>
                  </span>
                  <Money
                    cents={change}
                    size="sm"
                    className="shrink-0"
                    sign={change < 0 ? "minus" : "plus"}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {installmentMonths > 0 && (
        <InlineAlert tone="info">
          Installment payments in this file also use up {installmentMonths}{" "}
          {installmentMonths === 1 ? "month" : "months"} on your bills.
        </InlineAlert>
      )}
    </div>
  );
}
