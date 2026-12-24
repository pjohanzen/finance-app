"use client";

import React from "react";

export type ButtonVariant = "primary" | "secondary" | "tinted" | "danger" | "plain";
export type ButtonSize = "md" | "sm";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ReactNode;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--apple-blue-fill)] text-white hover:bg-[var(--apple-blue-fill-hover)]",
  secondary:
    "bg-[var(--apple-fill-subtle)] text-[var(--apple-text)] hover:bg-[var(--apple-fill)]",
  tinted:
    "bg-[var(--apple-blue-subtle)] text-[var(--apple-blue-text)] hover:opacity-85",
  danger:
    "bg-[var(--apple-red-subtle)] text-[var(--apple-red-text)] hover:opacity-85",
  plain:
    "text-[var(--apple-text-secondary)] hover:bg-[var(--apple-hover)] hover:text-[var(--apple-text)]",
};

const SIZES: Record<ButtonSize, string> = {
  md: "min-h-[44px] px-5 text-sm sm:min-h-[40px]",
  sm: "min-h-[44px] px-3.5 text-xs sm:min-h-[36px]",
};

/** Defaults to type="button" so a button inside a form never submits by accident. */
export function Button({
  variant = "primary",
  size = "md",
  icon,
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

/** A link-like action next to a heading or inside a sentence. 44px tall to a finger. */
export function TextButton({
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`-mb-2 -mt-3.5 inline-flex min-h-[44px] items-center rounded-md text-xs font-medium text-[var(--apple-blue-text)] sm:my-0 sm:min-h-0 ${className}`}
      {...rest}
    />
  );
}

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Read by screen readers and shown as a tooltip. */
  label: string;
  tone?: "default" | "danger";
}

export function IconButton({
  label,
  tone = "default",
  type = "button",
  className = "",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--apple-text-secondary)] transition active:scale-95 disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:w-8 ${
        tone === "danger"
          ? "hover:bg-[var(--apple-red-subtle)] hover:text-[var(--apple-red-text)]"
          : "hover:bg-[var(--apple-fill-subtle)] hover:text-[var(--apple-text)]"
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
