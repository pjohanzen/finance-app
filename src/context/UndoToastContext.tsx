"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import { ToastState, UndoToast } from "@/components/ui/UndoToast";

export interface UndoToastOptions {
  message: string;
  /** When it returns a refused operation, the toast shows why. */
  onUndo?: () => unknown;
  durationMs?: number;
}

function getRefusal(result: unknown): string | null {
  if (typeof result !== "object" || result === null) return null;
  const { ok, error } = result as { ok?: unknown; error?: unknown };
  return ok === false && typeof error === "string" ? error : null;
}

interface UndoToastContextValue {
  showToast: (options: UndoToastOptions) => void;
  dismissToast: () => void;
}

const UndoToastContext = createContext<UndoToastContextValue | null>(null);

export function UndoToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const lastId = useRef(0);
  // The toast that can still act. One that is sliding away no longer can.
  const activeId = useRef<number | null>(null);

  const showToast = useCallback(
    ({ message, onUndo, durationMs = 5000 }: UndoToastOptions) => {
      const id = ++lastId.current;
      activeId.current = id;
      setToast({ id, message, onUndo, durationMs });
    },
    []
  );

  const dismissToast = useCallback(() => {
    activeId.current = null;
    setToast(null);
  }, []);

  const handleDismiss = useCallback(
    (id: number) => {
      if (id === activeId.current) dismissToast();
    },
    [dismissToast]
  );

  // A second click must not undo twice: it would report a problem that is not there.
  const handleUndo = ({ id, onUndo }: ToastState) => {
    if (id !== activeId.current) return;
    dismissToast();
    const refusal = getRefusal(onUndo?.());
    if (refusal) showToast({ message: refusal, durationMs: 8000 });
  };

  return (
    <UndoToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <UndoToast toast={toast} onUndo={handleUndo} onDismiss={handleDismiss} />
    </UndoToastContext.Provider>
  );
}

export function useUndoToast() {
  const ctx = useContext(UndoToastContext);
  if (!ctx) {
    throw new Error("useUndoToast must be used within UndoToastProvider");
  }
  return ctx;
}
