"use client";

import React from "react";

export type BadgeVariant =
  | "neutral"
  | "positive"
  | "negative"
  | "warning"
  | "accent";

interface StatusBadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  dot?: boolean;
  className?: string;
}

const PILL_STYLES: Record<BadgeVariant, string> = {
  neutral:
    "bg-[var(--apple-fill-subtle)] text-[var(--apple-text-secondary)]",
  positive: "bg-[var(--apple-green-subtle)] text-[var(--apple-green-text)]",
  negative: "bg-[var(--apple-red-subtle)] text-[var(--apple-red-text)]",
  warning: "bg-[var(--apple-orange-subtle)] text-[var(--apple-orange-text)]",
  accent: "bg-[var(--apple-blue-subtle)] text-[var(--apple-blue-text)]",
};

const DOT_COLORS: Record<BadgeVariant, string> = {
  neutral: "bg-[var(--apple-text-secondary)]",
  positive: "bg-[var(--apple-green)]",
  negative: "bg-[var(--apple-red)]",
  warning: "bg-[var(--apple-orange)]",
  accent: "bg-[var(--apple-blue)]",
};

export function StatusBadge({
  children,
  variant = "neutral",
  dot = false,
  className = "",
}: StatusBadgeProps) {
  if (dot) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs text-[var(--apple-text-secondary)] ${className}`}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_COLORS[variant]}`}
        />
        <span>{children}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-tight ${PILL_STYLES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
