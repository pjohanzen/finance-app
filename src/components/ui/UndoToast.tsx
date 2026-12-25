"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { RotateCcw, X } from "lucide-react";
import { IconButton } from "@/components/ui/Button";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

export interface ToastState {
  id: number;
  message: string;
  onUndo?: () => unknown;
  durationMs: number;
}

interface UndoToastProps {
  toast: ToastState | null;
  onUndo: (toast: ToastState) => void;
  onDismiss: (id: number) => void;
}

/** An open sheet lets Tab reach the buttons here: see useDialogBehavior. */
export function UndoToast({ toast, onUndo, onDismiss }: UndoToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-toast
      className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4 md:bottom-6"
    >
      <AnimatePresence mode="wait">
        {toast && (
          <ToastCard
            key={toast.id}
            toast={toast}
            onUndo={onUndo}
            onDismiss={onDismiss}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function ToastCard({
  toast,
  onUndo,
  onDismiss,
}: UndoToastProps & { toast: ToastState }) {
  const { id, durationMs } = toast;
  const [isPointed, setIsPointed] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isPresent = useIsPresent();
  // It must not leave under the user's hand. Afterwards it gets its full time again.
  const isHeld = isPointed || isFocused;

  useEffect(() => {
    if (isHeld || !isPresent) return;
    const timer = setTimeout(() => onDismiss(id), durationMs);
    return () => clearTimeout(timer);
  }, [id, durationMs, isHeld, isPresent, onDismiss]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.96, pointerEvents: "none" }}
      transition={APPLE_SPRING}
      onPointerEnter={() => setIsPointed(true)}
      onPointerLeave={() => setIsPointed(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setIsFocused(false);
      }}
      className="pointer-events-auto flex items-center gap-2 rounded-3xl border border-[var(--apple-divider)] bg-[var(--apple-surface-sheet)] py-1 pl-4 pr-1.5 backdrop-blur-xl backdrop-saturate-180 shadow-[0_6px_24px_rgba(0,0,0,0.14)]"
    >
      <span className="min-w-0 break-words text-xs font-medium text-[var(--apple-text)] sm:text-[13px]">
        {toast.message}
      </span>
      {toast.onUndo && (
        <button
          type="button"
          onClick={() => onUndo(toast)}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-[var(--apple-blue-subtle)] px-3.5 text-xs font-semibold text-[var(--apple-blue-text)] transition hover:opacity-85 active:scale-95 sm:min-h-[32px]"
        >
          <RotateCcw className="h-3 w-3" strokeWidth={2} />
          Undo
        </button>
      )}
      <IconButton label="Dismiss notification" onClick={() => onDismiss(id)}>
        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
      </IconButton>
    </motion.div>
  );
}
