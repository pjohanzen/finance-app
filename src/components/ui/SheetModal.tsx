"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

interface SheetModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  maxWidthClass?: string;
  headerLeft?: React.ReactNode;
  children: React.ReactNode;
}

export function SheetModal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = "sm:max-w-lg",
  headerLeft,
  children,
}: SheetModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45"
          />

          {/* Responsive Sheet (Bottom Sheet on mobile, Centered Sheet on desktop) */}
          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={APPLE_SPRING}
            role="dialog"
            aria-modal="true"
            className={`relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] backdrop-blur-xl saturate-180 sm:rounded-2xl ${maxWidthClass}`}
          >
            {/* Mobile grabber handle */}
            <div className="flex justify-center pt-2.5 sm:hidden">
              <span className="h-1 w-9 rounded-full bg-[var(--apple-fill)]" />
            </div>

            {/* Sheet Header */}
            {(title || headerLeft) && (
              <div className="flex items-center justify-between gap-3 border-b border-[var(--apple-divider)] px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  {headerLeft ? (
                    headerLeft
                  ) : (
                    <>
                      <h2 className="truncate text-base font-semibold tracking-tight text-[var(--apple-text)]">
                        {title}
                      </h2>
                      {subtitle && (
                        <p className="mt-0.5 truncate text-xs text-[var(--apple-text-secondary)]">
                          {subtitle}
                        </p>
                      )}
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close sheet"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--apple-fill-subtle)] text-[var(--apple-text-secondary)] transition hover:text-[var(--apple-text)] active:scale-95"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {/* Sheet Body */}
            <div className="overflow-y-auto px-5 py-4">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
