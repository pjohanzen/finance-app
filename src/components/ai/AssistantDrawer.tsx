"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCheck, Loader2, Send, Trash2, X } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { buildFinanceContextSnapshot } from "@/lib/ai/contextBuilder";
import { ProposedAction } from "@/lib/ai/types";
import { EXTERNAL_ACCOUNT_ID } from "@/lib/accounts";
import { formatMoney } from "@/lib/currency";
import { Button, IconButton } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";
import { useDialogBehavior } from "@/components/ui/SheetModal";
import { AccessCodeForm } from "@/components/ai/AccessCodeForm";
import { readAccessCode, saveAccessCode } from "@/lib/ai/accessCode";
import { OpResult } from "@/types/finance";
import {
  ActionProposalCard,
  ProposalStatus,
} from "@/components/ai/ActionProposalCard";

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
}

interface UIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposedActions?: ProposedAction[];
}

/** For an undo that cannot be refused. */
const UNDONE: OpResult<null> = { ok: true, value: null };

const STARTER_PROMPTS = [
  "Summarize my daily pace and upcoming bills",
  "Which bills does my next payday need to cover?",
  "How much can I spend without touching protected money?",
];

type Setup =
  | "checking"
  | "ready"
  | "needs_code"
  | "missing_key"
  | "locked"
  | "unreachable";

const SETUP_HELP: Partial<Record<Setup, string>> = {
  missing_key:
    "To turn on the assistant, set GEMINI_API_KEY on the server and restart it. The rest of the app works without it.",
  locked:
    "The assistant is off on this deployment, so nobody else can use your Gemini key. Set ASSISTANT_ACCESS_CODE on the server to turn it on.",
  unreachable:
    "The assistant needs a connection to the server. The rest of the app works offline.",
};

export function AssistantDrawer({ open, onClose }: AssistantDrawerProps) {
  const {
    state,
    dailyPace,
    addTransaction,
    deleteTransactions,
    addPlannedPurchase,
    deletePlannedPurchase,
    addPendingInflow,
    deletePendingInflow,
  } = useFinance();
  const { showToast } = useUndoToast();
  const { currencySymbol, locale } = state.settings;

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [actionStatuses, setActionStatuses] = useState<
    Record<string, ProposalStatus>
  >({});
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [setup, setSetup] = useState<Setup>("checking");
  const [model, setModel] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useDialogBehavior(open, onClose, panelRef);
  /** Goes up when the thread is cleared, so a late answer to it is dropped. */
  const threadRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/assistant")
      .then((res) => res.json())
      .then((data: { configured?: boolean; access?: string; model?: string }) => {
        if (cancelled) return;
        setModel(data.model ?? "");
        setSetup(
          data.access === "locked"
            ? "locked"
            : !data.configured
              ? "missing_key"
              : data.access === "code" && !readAccessCode()
                ? "needs_code"
                : "ready"
        );
      })
      .catch(() => {
        if (!cancelled) setSetup("unreachable");
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (open && setup === "ready") inputRef.current?.focus();
  }, [open, setup]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  /** Applies one confirmed proposal. Returns how to undo it, or the reason it failed. */
  const applyAction = (
    action: ProposedAction
  ): { undo: () => OpResult<unknown>; message: string } | { error: string } => {
    const amount = formatMoney(action.amountCents, currencySymbol, locale);
    switch (action.type) {
      case "LOG_EXPENSE": {
        const result = addTransaction({
          type: "expense",
          amountCents: action.amountCents,
          accountId: action.accountId,
          category: action.category,
          note: action.note,
          date: action.date,
        });
        return result.ok
          ? {
              undo: () => deleteTransactions([result.value.id]),
              message: `Logged −${amount} from ${action.accountName}`,
            }
          : result;
      }
      case "LOG_TRANSFER": {
        const result = addTransaction({
          type: "transfer",
          amountCents: action.amountCents,
          accountId: action.fromAccountId,
          toAccountId: action.toAccountId,
          ...(action.fromAccountId === EXTERNAL_ACCOUNT_ID
            ? { externalSourceLabel: action.fromAccountName }
            : {}),
          category: "Transfer",
          note: action.note,
          date: action.date,
        });
        return result.ok
          ? {
              undo: () => deleteTransactions([result.value.id]),
              message: `Transferred ${amount} to ${action.toAccountName}`,
            }
          : result;
      }
      case "ADD_PLANNED_PURCHASE": {
        const result = addPlannedPurchase({
          name: action.name,
          amountCents: action.amountCents,
          status: action.status,
          note: action.note || undefined,
        });
        return result.ok
          ? {
              undo: () => {
                deletePlannedPurchase(result.value.id);
                return UNDONE;
              },
              message: `Added "${action.name}" to planned items`,
            }
          : result;
      }
      case "ADD_PENDING_INFLOW": {
        const result = addPendingInflow({
          source: action.source,
          amountCents: action.amountCents,
          expectedDate: action.expectedDate,
          note: action.note || undefined,
        });
        return result.ok
          ? {
              undo: () => {
                deletePendingInflow(result.value.id);
                return UNDONE;
              },
              message: `Tracking ${amount} from ${action.source}`,
            }
          : result;
      }
    }
  };

  /** One toast covers every action confirmed together, so Undo reverses all of them. */
  const confirmActions = (actions: ProposedAction[]) => {
    const applied: Array<{
      id: string;
      undo: () => OpResult<unknown>;
      message: string;
    }> = [];
    let failure: string | null = null;
    for (const action of actions) {
      if ((actionStatuses[action.id] ?? "pending") !== "pending") continue;
      const outcome = applyAction(action);
      if ("error" in outcome) failure = outcome.error;
      else applied.push({ id: action.id, ...outcome });
    }
    setErrorMsg(failure);
    if (applied.length === 0) return;

    const setStatus = (ids: string[], status: ProposalStatus) =>
      setActionStatuses((prev) => ({
        ...prev,
        ...Object.fromEntries(ids.map((id) => [id, status])),
      }));
    setStatus(
      applied.map((a) => a.id),
      "confirmed"
    );
    showToast({
      message:
        applied.length === 1
          ? applied[0].message
          : `Confirmed ${applied.length} actions`,
      onUndo: () => {
        // Newest first, so money goes back the way it came. What is still logged
        // stays confirmed, or it could be logged a second time.
        const results = [...applied]
          .reverse()
          .map(({ id, undo }) => ({ id, result: undo() }));
        setStatus(
          results.filter((r) => r.result.ok).map((r) => r.id),
          "pending"
        );
        return results.find((r) => !r.result.ok)?.result;
      },
    });
  };

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || loading || setup !== "ready") return;
    const thread = threadRef.current;

    setErrorMsg(null);
    const userMsg: UIMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textOverride) setInput("");
    setLoading(true);

    try {
      const snapshot = buildFinanceContextSnapshot(state, dailyPace);
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          snapshot,
          accessCode: readAccessCode(),
        }),
      });

      const data = await res.json();
      if (thread !== threadRef.current) return;
      if (!res.ok) {
        // Put the question back, so it can be sent again without retyping.
        setMessages(messages);
        setInput(content);
        if (data.error === "WRONG_ACCESS_CODE") {
          saveAccessCode("");
          setSetup("needs_code");
        }
        setErrorMsg(data.message || "Gemini did not answer. Try again.");
        return;
      }

      const assistantMsg: UIMessage = {
        id: `a_${Date.now()}`,
        role: "assistant",
        content: data.reply || "Done.",
        proposedActions: Array.isArray(data.proposedActions)
          ? data.proposedActions
          : [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      if (thread !== threadRef.current) return;
      setMessages(messages);
      setInput(content);
      setErrorMsg("Could not reach the server. Check your connection.");
    } finally {
      if (thread === threadRef.current) setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // While an input method is composing, Enter picks a word.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40"
          />

          {/* Slide-over Right Drawer (desktop) / Bottom Sheet (mobile) */}
          <motion.aside
            initial={{ opacity: 0, x: 32, y: 24 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 32, y: 24 }}
            transition={APPLE_SPRING}
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Assistant"
            className="relative z-10 flex h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[var(--apple-divider)] bg-[var(--apple-surface-sheet)] outline-none backdrop-blur-xl backdrop-saturate-180 sm:h-dvh sm:max-w-md sm:rounded-none sm:border-l sm:border-t-0"
          >
            {/* Mobile grabber */}
            <div className="flex justify-center pt-2.5 sm:hidden">
              <span className="h-1 w-9 rounded-full bg-[var(--apple-fill)]" />
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-[var(--apple-divider)] px-5 py-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight text-[var(--apple-text)]">
                  Assistant
                </h2>
                {setup === "ready" && (
                  <div className="truncate text-xs text-[var(--apple-text-secondary)]">
                    {model}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {messages.length > 0 && (
                  <IconButton
                    label="Clear conversation"
                    onClick={() => {
                      threadRef.current += 1;
                      setMessages([]);
                      setActionStatuses({});
                      setErrorMsg(null);
                      setLoading(false);
                    }}
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </IconButton>
                )}
                <IconButton
                  label="Close"
                  onClick={onClose}
                  className="bg-[var(--apple-fill-subtle)]"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </IconButton>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
              {SETUP_HELP[setup] && (
                <InlineAlert tone="info">{SETUP_HELP[setup]}</InlineAlert>
              )}
              {setup === "needs_code" && (
                <AccessCodeForm
                  onSaved={() => {
                    setErrorMsg(null);
                    setSetup("ready");
                  }}
                />
              )}

              {messages.length === 0 && setup === "ready" && (
                <div className="space-y-4 py-2">
                  <div>
                    <p className="text-sm font-medium text-[var(--apple-text)]">
                      Ask about your money, or describe what to log
                    </p>
                    <p className="mt-1 text-xs text-[var(--apple-text-secondary)]">
                      Each message sends your account names, balances, bills, and
                      planned items to Google Gemini. Nothing changes until you
                      confirm it.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={loading}
                        onClick={() => sendMessage(prompt)}
                        className="min-h-[44px] rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-hover)] active:scale-[0.98] sm:min-h-0"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Message Thread */}
              {messages.map((msg) => {
                const pendingCount = (msg.proposedActions ?? []).filter(
                  (a) => (actionStatuses[a.id] ?? "pending") === "pending"
                ).length;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-2 ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        msg.role === "user"
                          ? "bg-[var(--apple-blue-fill)] text-white"
                          : "border border-[var(--apple-divider)] bg-[var(--apple-surface)] text-[var(--apple-text)]"
                      }`}
                    >
                      {msg.content}
                    </div>

                    {msg.proposedActions && msg.proposedActions.length > 0 && (
                      <div className="w-full space-y-2 pt-1">
                        {pendingCount > 1 && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              variant="tinted"
                              icon={
                                <CheckCheck
                                  className="h-4 w-4"
                                  strokeWidth={1.75}
                                />
                              }
                              onClick={() =>
                                confirmActions(msg.proposedActions!)
                              }
                            >
                              Confirm All {pendingCount}
                            </Button>
                          </div>
                        )}
                        {msg.proposedActions.map((act) => (
                          <ActionProposalCard
                            key={act.id}
                            action={act}
                            status={actionStatuses[act.id] ?? "pending"}
                            onConfirm={() => confirmActions([act])}
                            onDismiss={() =>
                              setActionStatuses((prev) => ({
                                ...prev,
                                [act.id]: "dismissed",
                              }))
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div
                  role="status"
                  className="inline-flex items-center gap-2 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3.5 py-2.5 text-xs text-[var(--apple-text-secondary)]"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Thinking…</span>
                </div>
              )}

              {errorMsg && <InlineAlert tone="error">{errorMsg}</InlineAlert>}

              <div ref={scrollEndRef} />
            </div>

            <div className="border-t border-[var(--apple-divider)] p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
              <div className="flex items-end gap-2 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-2 focus-within:border-[var(--apple-blue)]">
                <textarea
                  ref={inputRef}
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={setup !== "ready"}
                  aria-label="Message"
                  placeholder="Ask, or paste a receipt"
                  className="max-h-28 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm !outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={setup !== "ready" || loading || !input.trim()}
                  onClick={() => sendMessage()}
                  aria-label="Send message"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--apple-blue-fill)] text-white transition hover:bg-[var(--apple-blue-fill-hover)] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
                >
                  <Send className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
