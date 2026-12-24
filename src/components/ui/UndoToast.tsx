"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { RotateCcw, X } from "lucide-react";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

interface UndoToastProps {
  toast: { id: number; message: string; onUndo?: () => void } | null;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({ toast, onUndo, onDismiss }: UndoToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4 md:bottom-6">
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={APPLE_SPRING}
            className="pointer-events-auto flex items-center gap-3 rounded-full border border-[var(--apple-divider)] bg-[var(--apple-surface-sheet)] py-2.5 pl-4 pr-3 backdrop-blur-xl backdrop-saturate-180 shadow-[0_6px_24px_rgba(0,0,0,0.14)]"
          >
            <span className="text-xs font-medium text-[var(--apple-text)] sm:text-[13px]">
              {toast.message}
            </span>
            {toast.onUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--apple-blue-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--apple-blue-text)] transition hover:opacity-85 active:scale-95"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={2} />
                Undo
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="rounded-full p-1 text-[var(--apple-text-secondary)] hover:text-[var(--apple-text)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
