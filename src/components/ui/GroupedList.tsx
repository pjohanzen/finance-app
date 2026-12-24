"use client";

import React from "react";

interface GroupedListProps {
  title?: string;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function GroupedList({
  title,
  headerRight,
  footer,
  children,
  className = "",
}: GroupedListProps) {
  return (
    <section className={className}>
      {(title || headerRight) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-4">
          {title ? (
            <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--apple-text-secondary)]">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {headerRight}
        </div>
      )}
      <div className="overflow-hidden rounded-2xl border border-[var(--apple-divider)] bg-[var(--apple-surface)]">
        {children}
      </div>
      {footer && (
        <p className="mt-2 px-4 text-xs text-[var(--apple-text-secondary)]">
          {footer}
        </p>
      )}
    </section>
  );
}

interface GroupedRowProps {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  /** For a row that toggles on and off. */
  pressed?: boolean;
  insetDivider?: boolean;
  className?: string;
}

export function GroupedRow({
  children,
  onClick,
  disabled = false,
  pressed,
  insetDivider = true,
  className = "",
}: GroupedRowProps) {
  const dividerClass = insetDivider
    ? "relative after:pointer-events-none after:absolute after:bottom-0 after:left-4 after:right-0 after:h-[1px] after:bg-[var(--apple-divider)] last:after:hidden"
    : "border-b border-[var(--apple-divider)] last:border-b-0";

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={pressed}
        className={`flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[var(--apple-hover)] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 ${dividerClass} ${className}`}
      >
        {children}
      </button>
    );
  }

  return (
    <div
      className={`flex min-h-[48px] items-center justify-between gap-3 px-4 py-3 ${dividerClass} ${className}`}
    >
      {children}
    </div>
  );
}
