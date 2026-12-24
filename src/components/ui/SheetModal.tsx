"use client";

import React, { Fragment, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui/Button";
import { recoverFocus } from "@/components/ui/focusRecovery";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

interface SheetModalProps {
  open: boolean;
  onClose: () => void;
  /** Names the dialog. Also shown in the header unless headerLeft replaces it. */
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  headerLeft?: React.ReactNode;
  children: React.ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusable(container: Element | null): Element[] {
  return [
    ...(container?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
  ].filter((el) => el.offsetParent !== null);
}

/**
 * Keeps keyboard focus inside an open dialog and the toast above it, closes the dialog
 * on Escape, stops the page behind from scrolling, and returns focus to where it was
 * on close. Returns how many times it has opened.
 */
export function useDialogBehavior(
  open: boolean,
  onClose: () => void,
  ref: React.RefObject<HTMLElement | null>
) {
  // Noted while rendering: by the time an effect runs, a field with autoFocus has
  // taken focus, and closing would try to return it to that field.
  const [opener, setOpener] = useState<Element | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setOpener(document.activeElement);
      setOpenCount(openCount + 1);
    }
  }

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // A field with autoFocus has already taken focus by now. Leave it there.
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !ref.current) return;
      const inPanel = getFocusable(ref.current);
      const inToast = getFocusable(document.querySelector("[data-toast]"));
      const active = document.activeElement;
      const isInToast = active !== null && inToast.includes(active);
      const isLost = !isInToast && !ref.current.contains(active);
      const here = isInToast ? inToast : inPanel;
      const other = isInToast || inToast.length === 0 ? inPanel : inToast;
      // Moves by hand only at the ends. In between the browser knows best: a date
      // field, for one, has several stops of its own.
      const isAtEnd = e.shiftKey
        ? active === here[0] || active === ref.current
        : active === here.at(-1);
      if (!isAtEnd && !isLost) return;
      const next = e.shiftKey ? other.at(-1) : isLost ? inPanel[0] : other[0];
      if (!(next instanceof HTMLElement)) return;
      e.preventDefault();
      next.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      else recoverFocus();
    };
  }, [open, opener, ref]);

  return openCount;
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
  const panelRef = useRef<HTMLDivElement>(null);
  const openCount = useDialogBehavior(open, onClose, panelRef);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45"
          />

          {/* Bottom sheet on phones, centered dialog from sm up */}
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            initial={{ opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            // A second click while it closes must not submit the form again.
            exit={{ opacity: 0, y: 24, scale: 0.98, pointerEvents: "none" }}
            transition={APPLE_SPRING}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface-sheet)] outline-none backdrop-blur-xl backdrop-saturate-180 sm:rounded-2xl ${maxWidthClass}`}
          >
            <div className="flex justify-center pt-2.5 sm:hidden">
              <span className="h-1 w-9 rounded-full bg-[var(--apple-fill)]" />
            </div>

            <div className="flex items-center justify-between gap-3 border-b border-[var(--apple-divider)] px-5 py-3">
              <div className="min-w-0 flex-1">
                {headerLeft ?? (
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
              <IconButton
                label="Close"
                onClick={onClose}
                className="bg-[var(--apple-fill-subtle)]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </IconButton>
            </div>

            <div className="overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {/* The key clears a form that is reopened while it still slides away. */}
              <Fragment key={openCount}>{children}</Fragment>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
