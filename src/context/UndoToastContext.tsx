"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { UndoToast } from "@/components/ui/UndoToast";

export interface UndoToastOptions {
  message: string;
  onUndo?: () => void;
  durationMs?: number;
}

interface ToastState {
  id: number;
  message: string;
  onUndo?: () => void;
}

interface UndoToastContextValue {
  showToast: (options: UndoToastOptions) => void;
  dismissToast: () => void;
}

const UndoToastContext = createContext<UndoToastContextValue | null>(null);

export function UndoToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counterRef = useRef(0);

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    ({ message, onUndo, durationMs = 5000 }: UndoToastOptions) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      const id = ++counterRef.current;
      setToast({ id, message, onUndo });
      timerRef.current = setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleUndo = useCallback(() => {
    if (toast?.onUndo) {
      toast.onUndo();
    }
    dismissToast();
  }, [toast, dismissToast]);

  return (
    <UndoToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <UndoToast
        toast={toast}
        onUndo={handleUndo}
        onDismiss={dismissToast}
      />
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
