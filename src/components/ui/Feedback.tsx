"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";

export type AlertTone = "error" | "warning" | "success" | "info";

const TONES: Record<AlertTone, string> = {
  error: "bg-[var(--apple-red-subtle)] text-[var(--apple-red-text)]",
  warning: "bg-[var(--apple-orange-subtle)] text-[var(--apple-orange-text)]",
  success: "bg-[var(--apple-green-subtle)] text-[var(--apple-green-text)]",
  info: "bg-[var(--apple-blue-subtle)] text-[var(--apple-blue-text)]",
};

const ICONS = {
  error: AlertTriangle,
  warning: AlertTriangle,
  success: CheckCircle2,
  info: Info,
};

export function InlineAlert({
  tone,
  children,
  action,
}: {
  tone: AlertTone;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const Icon = ICONS[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-3.5 py-2.5 text-xs font-medium ${TONES[tone]}`}
    >
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0">{children}</span>
      </span>
      {action}
    </div>
  );
}

/** Empty list or first-run placeholder. Sits inside a GroupedList or on its own. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <p className="text-sm font-medium text-[var(--apple-text)]">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-[var(--apple-text-secondary)]">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
