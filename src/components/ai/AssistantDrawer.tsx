"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Sparkles,
  X,
  Send,
  Trash2,
  KeyRound,
  CheckCheck,
  Loader2,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { useUndoToast } from "@/context/UndoToastContext";
import { buildFinanceContextSnapshot } from "@/lib/ai/contextBuilder";
import { ProposedAction } from "@/lib/ai/types";
import { EXTERNAL_ACCOUNT_ID } from "@/lib/accounts";
import { formatMoney } from "@/lib/currency";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";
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

const STARTER_PROMPTS = [
  "Summarize my daily spending pace and upcoming bills",
  "Log 250 for lunch from Daily Expense",
  "Can I afford a 2,500 purchase without hurting my daily pace?",
];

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
  const [apiStatus, setApiStatus] = useState<{
    checked: boolean;
    configured: boolean;
    model: string;
  }>({ checked: false, configured: true, model: "gemini-4-hydrogen" });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/assistant")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setApiStatus({
          checked: true,
          configured: Boolean(data.configured),
          model: data.model || "gemini-4-hydrogen",
        });
      })
      .catch(() => {
        if (cancelled) return;
        setApiStatus((prev) => ({ ...prev, checked: true, configured: false }));
      });

    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  /** Applies one confirmed proposal. Returns how to undo it, or the reason it failed. */
  const applyAction = (
    action: ProposedAction
  ): { undo: () => void; message: string } | { error: string } => {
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
              undo: () => deletePlannedPurchase(result.value.id),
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
              undo: () => deletePendingInflow(result.value.id),
              message: `Tracking ${amount} from ${action.source}`,
            }
          : result;
      }
    }
  };

  /** One toast covers every action confirmed together, so Undo reverses all of them. */
  const confirmActions = (actions: ProposedAction[]) => {
    const applied: Array<{ id: string; undo: () => void; message: string }> = [];
    let failure: string | null = null;
    for (const action of actions) {
      if ((actionStatuses[action.id] ?? "pending") !== "pending") continue;
      const outcome = applyAction(action);
      if ("error" in outcome) failure = outcome.error;
      else applied.push({ id: action.id, ...outcome });
    }
    setErrorMsg(failure);
    if (applied.length === 0) return;

    const setAll = (status: ProposalStatus) =>
      setActionStatuses((prev) => ({
        ...prev,
        ...Object.fromEntries(applied.map((a) => [a.id, status])),
      }));
    setAll("confirmed");
    showToast({
      message:
        applied.length === 1
          ? applied[0].message
          : `Confirmed ${applied.length} actions`,
      onUndo: () => {
        for (const action of applied) action.undo();
        setAll("pending");
      },
    });
  };

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || loading) return;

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
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.error === "MISSING_API_KEY") {
          setApiStatus((prev) => ({ ...prev, checked: true, configured: false }));
          setErrorMsg(null);
        } else {
          setErrorMsg(data.message || "Could not reach Gemini right now.");
        }
        setLoading(false);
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
      setErrorMsg(
        "Unable to reach /api/assistant. Check your connection or local server."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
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
            role="dialog"
            aria-label="Gemini Finance Assistant"
            className="relative z-10 flex h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] backdrop-blur-xl backdrop-saturate-180 sm:h-screen sm:max-w-md sm:rounded-none sm:border-l sm:border-t-0"
          >
            {/* Mobile grabber */}
            <div className="flex justify-center pt-2.5 sm:hidden">
              <span className="h-1 w-9 rounded-full bg-[var(--apple-fill)]" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--apple-divider)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4 text-[var(--apple-blue)]"
                  strokeWidth={1.75}
                />
                <div>
                  <h2 className="text-sm font-semibold text-[var(--apple-text)]">
                    Gemini Assistant
                  </h2>
                  <div className="text-[11px] text-[var(--apple-text-secondary)]">
                    {apiStatus.configured
                      ? apiStatus.model
                      : "Offline · API key not set"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setActionStatuses({});
                      setErrorMsg(null);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--apple-fill-subtle)] px-2.5 text-xs font-medium text-[var(--apple-text-secondary)] hover:text-[var(--apple-text)] active:scale-95"
                    title="Clear conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close assistant"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--apple-fill-subtle)] text-[var(--apple-text-secondary)] hover:text-[var(--apple-text)] active:scale-95"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Missing API Key Setup Notice */}
              {apiStatus.checked && !apiStatus.configured && (
                <div className="rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--apple-orange)]">
                    <KeyRound className="h-4 w-4" strokeWidth={1.75} />
                    <span>Gemini API Key Required</span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--apple-text-secondary)]">
                    Your personal finance app works 100% offline. To enable
                    natural-language logging and balance-aware advice, add your
                    Google AI Studio key to{" "}
                    <code className="font-mono text-[var(--apple-text)]">
                      .env.local
                    </code>{" "}
                    and restart the dev server:
                  </p>
                  <pre className="overflow-x-auto rounded-xl bg-[var(--apple-canvas)] p-3 font-mono text-[11px] text-[var(--apple-text)]">
{`GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-4-hydrogen
GEMINI_THINKING_LEVEL=MEDIUM`}
                  </pre>
                </div>
              )}

              {/* Empty state with 3 Starter Prompt Chips */}
              {messages.length === 0 && (
                <div className="space-y-4 py-4">
                  <div>
                    <p className="text-sm font-medium text-[var(--apple-text)]">
                      Ask about your balances or log entries naturally
                    </p>
                    <p className="mt-1 text-xs text-[var(--apple-text-secondary)]">
                      Gemini sees a read-only snapshot of your active accounts,
                      daily pace, bills, and pending inflows. Every proposed
                      action requires your explicit confirmation.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
                      Try asking
                    </div>
                    <div className="flex flex-col gap-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          disabled={!apiStatus.configured || loading}
                          onClick={() => sendMessage(prompt)}
                          className="rounded-xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-hover)] active:scale-[0.98] disabled:opacity-50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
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
                          ? "bg-[var(--apple-blue)] text-white"
                          : "border border-[var(--apple-divider)] bg-[var(--apple-surface)] text-[var(--apple-text)]"
                      }`}
                    >
                      {msg.content}
                    </div>

                    {msg.proposedActions && msg.proposedActions.length > 0 && (
                      <div className="w-full space-y-2 pt-1">
                        {pendingCount > 1 && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                confirmActions(msg.proposedActions!)
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--apple-blue-subtle)] px-3 py-1 text-xs font-semibold text-[var(--apple-blue)] transition hover:opacity-85 active:scale-95"
                            >
                              <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
                              Confirm All ({pendingCount})
                            </button>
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
                <div className="inline-flex items-center gap-2 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] px-3.5 py-2.5 text-xs text-[var(--apple-text-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Thinking...</span>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl bg-[var(--apple-red-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--apple-red)]">
                  {errorMsg}
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Composer */}
            <div className="border-t border-[var(--apple-divider)] p-3.5">
              <div className="flex items-end gap-2 rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)] p-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={!apiStatus.configured || loading}
                  placeholder={
                    apiStatus.configured
                      ? "Log expenses, paste a receipt, or ask a question..."
                      : "Add GEMINI_API_KEY to .env.local to chat"
                  }
                  className="max-h-28 flex-1 resize-none bg-transparent px-2 py-1.5 text-xs focus:outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!apiStatus.configured || loading || !input.trim()}
                  onClick={() => sendMessage()}
                  aria-label="Send message"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--apple-blue)] text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-95 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </div>
              <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-[var(--apple-text-secondary)]">
                <span>Actions never mutate balances without confirmation</span>
                <span>⌘K / Ctrl+K</span>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
