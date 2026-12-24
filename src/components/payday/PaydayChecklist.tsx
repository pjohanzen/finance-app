"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Check } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useFormat } from "@/context/useFormat";
import { useUndoToast } from "@/context/UndoToastContext";
import { getAccountLabel, getOutflowRisk } from "@/lib/accounts";
import { getConfirmedItems } from "@/lib/stateOps";
import { PaydayRun, PaydayRunItem } from "@/types/finance";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";
import { Money } from "@/components/ui/Money";

const GROUPS: Array<{ kind: PaydayRunItem["kind"]; title: string }> = [
  { kind: "income", title: "Payout" },
  { kind: "transfer", title: "Transfers" },
  { kind: "bill", title: "Bills" },
];

function CheckMark({ checked }: { checked: boolean }) {
  return (
    <motion.span
      aria-hidden
      initial={false}
      animate={{ scale: checked ? [1, 1.15, 1] : 1 }}
      transition={{ duration: 0.25 }}
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] ${
        checked
          ? "border-[var(--apple-green)] bg-[var(--apple-green)]"
          : "border-[var(--apple-text-secondary)]"
      }`}
    >
      {checked && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
    </motion.span>
  );
}

export function PaydayChecklist({ run }: { run: PaydayRun }) {
  const {
    state,
    confirmPaydayItems,
    unconfirmPaydayItems,
    closePaydayRun,
    reopenPaydayRun,
    discardPaydayRun,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { money, date } = useFormat();
  const [error, setError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const confirmed = getConfirmedItems(run, state.transactions);
  const doneCount = run.items.filter((i) => confirmed.has(i.key)).length;
  const openCount = run.items.length - doneCount;
  const loggedCount = [...confirmed.values()].filter(
    (t) => !t.paidSeparately
  ).length;
  const openTransfers = run.items.filter(
    (i) => i.kind !== "bill" && !confirmed.has(i.key)
  );
  const accountName = (id: string | null | undefined) => {
    const account = state.accounts.find((a) => a.id === id);
    return account ? getAccountLabel(account, state.accounts) : "Deleted account";
  };

  const toggle = (item: PaydayRunItem) => {
    const wasConfirmed = confirmed.has(item.key);
    const result = wasConfirmed
      ? unconfirmPaydayItems(run.id, [item.key])
      : confirmPaydayItems(run.id, [item.key]);
    setError(result.ok ? null : result.error);
    if (!result.ok || wasConfirmed) return;
    const logged = result.value.flatMap((t) => t.paydayItemKey ?? []);
    showToast({
      message:
        item.kind === "bill"
          ? `Paid ${item.label}`
          : `Logged ${money(item.amountCents)}`,
      onUndo: () => unconfirmPaydayItems(run.id, logged),
    });
  };

  const confirmTransfers = () => {
    const result = confirmPaydayItems(
      run.id,
      openTransfers.map((i) => i.key)
    );
    setError(result.ok ? null : result.error);
    if (!result.ok) return;
    const logged = result.value.flatMap((t) => t.paydayItemKey ?? []);
    showToast({
      message: "Logged the remaining transfers",
      onUndo: () => unconfirmPaydayItems(run.id, logged),
    });
  };

  const finish = () => {
    closePaydayRun(run.id);
    showToast({
      message:
        openCount === 0
          ? "Payday finished"
          : `Payday finished with ${openCount} ${openCount === 1 ? "item" : "items"} not done`,
      onUndo: () => reopenPaydayRun(run.id),
    });
  };

  const discard = () => {
    const result = discardPaydayRun(run.id);
    if (!result.ok) setError(result.error);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xs font-medium text-[var(--apple-text-secondary)]">
              {run.cutoffLabel} payout · {date(run.payoutDate)}
            </h2>
            <div className="mt-2">
              <Money cents={run.payoutCents} size="hero" />
            </div>
            <p className="mt-2 text-xs text-[var(--apple-text-secondary)]">
              {doneCount} of {run.items.length} done
              {run.stayingCents > 0 &&
                ` · ${money(run.stayingCents)} stays in ${accountName(run.sourceAccountId)}`}
            </p>
          </div>
          <Button
            variant={openTransfers.length === 0 ? "primary" : "secondary"}
            size="sm"
            onClick={finish}
          >
            Finish Payday
          </Button>
        </div>
        <div
          role="progressbar"
          aria-label="Checklist progress"
          aria-valuenow={doneCount}
          aria-valuemin={0}
          aria-valuemax={run.items.length}
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-[var(--apple-fill-subtle)]"
        >
          <motion.div
            className="h-full rounded-full bg-[var(--apple-green)]"
            initial={false}
            animate={{ width: `${(doneCount / run.items.length) * 100}%` }}
            transition={APPLE_SPRING}
          />
        </div>
      </section>

      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      {GROUPS.map(({ kind, title }) => {
        const items = run.items.filter((i) => i.kind === kind);
        if (items.length === 0) return null;
        return (
          <GroupedList
            key={kind}
            title={title}
            headerRight={
              kind === "transfer" && openTransfers.length > 1 ? (
                <button
                  type="button"
                  onClick={confirmTransfers}
                  className="text-xs font-medium text-[var(--apple-blue-text)]"
                >
                  Confirm all
                </button>
              ) : undefined
            }
          >
            {items.map((item) => {
              const isDone = confirmed.has(item.key);
              const payer = state.accounts.find((a) => a.id === item.accountId);
              const risk =
                item.kind === "bill" && !isDone && payer
                  ? getOutflowRisk(payer, item.amountCents)
                  : "none";
              return (
                <GroupedRow
                  key={item.key}
                  onClick={() => toggle(item)}
                  pressed={isDone}
                >
                  <span className="flex min-w-0 items-start gap-3">
                    <CheckMark checked={isDone} />
                    <span className="min-w-0">
                      <span
                        className={`block text-[15px] font-medium ${
                          isDone
                            ? "text-[var(--apple-text-secondary)] line-through"
                            : "text-[var(--apple-text)]"
                        }`}
                      >
                        {item.kind === "transfer"
                          ? accountName(item.toAccountId)
                          : item.label}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--apple-text-secondary)]">
                        <span>
                          {item.billPeriod
                            ? `Due ${date(item.billPeriod)}`
                            : item.detail}
                        </span>
                        <span aria-hidden>·</span>
                        {item.kind === "transfer" ? (
                          <span className="inline-flex items-center gap-1">
                            {accountName(item.accountId)}
                            <ArrowRight
                              className="h-3 w-3"
                              strokeWidth={1.75}
                              aria-label="to"
                            />
                            {accountName(item.toAccountId)}
                          </span>
                        ) : (
                          <span>
                            {item.kind === "bill" ? "From" : "Into"}{" "}
                            {accountName(item.accountId)}
                          </span>
                        )}
                      </span>
                      {risk !== "none" && (
                        <span className="mt-0.5 block text-xs font-medium text-[var(--apple-orange-text)]">
                          {risk === "goes_negative"
                            ? "This account does not hold enough yet"
                            : "This goes below the protected floor"}
                        </span>
                      )}
                    </span>
                  </span>
                  <Money
                    cents={item.amountCents}
                    size="md"
                    tone={
                      isDone
                        ? "muted"
                        : item.kind === "income"
                          ? "positive"
                          : "default"
                    }
                    sign={
                      item.kind === "income"
                        ? "plus"
                        : item.kind === "bill"
                          ? "minus"
                          : "none"
                    }
                  />
                </GroupedRow>
              );
            })}
          </GroupedList>
        );
      })}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {confirmingDiscard ? (
          <>
            <p className="mr-auto text-xs text-[var(--apple-text-secondary)]">
              This removes the{" "}
              {loggedCount === 1 ? "entry" : `${loggedCount} entries`} it logged
              and restores your balances.
            </p>
            <Button
              variant="plain"
              size="sm"
              onClick={() => setConfirmingDiscard(false)}
            >
              Keep It
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={discard}
            >
              Discard Payday
            </Button>
          </>
        ) : (
          <Button
            variant="plain"
            size="sm"
            onClick={() =>
              loggedCount === 0 ? discard() : setConfirmingDiscard(true)
            }
          >
            Discard Payday
          </Button>
        )}
      </div>
    </div>
  );
}
