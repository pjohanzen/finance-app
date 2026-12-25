"use client";

import React from "react";
import { motion } from "framer-motion";
import { APPLE_SPRING } from "@/components/ui/MotionProvider";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  size?: "sm" | "md";
  fullWidth?: boolean;
  className?: string;
  /** Says what the options choose between, for screen readers. */
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = "md",
  fullWidth = false,
  className = "",
  label,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`relative inline-flex max-w-full flex-wrap items-center rounded-[10px] bg-[var(--apple-fill-subtle)] p-[3px] ${
        fullWidth ? "w-full" : ""
      } ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          // The ::before stretches the touch area over the padding, to 44px on phones.
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 flex max-w-full items-center justify-center rounded-[8px] before:absolute before:inset-x-0 before:-inset-y-[3px] sm:before:hidden font-medium transition-colors active:scale-[0.98] ${
              fullWidth ? "flex-1" : ""
            } ${
              size === "sm"
                ? "min-h-[38px] px-2.5 text-xs sm:min-h-[30px]"
                : "min-h-[38px] px-2.5 text-xs sm:min-h-[34px] sm:px-3.5 sm:text-[13px]"
            } ${
              active
                ? "text-[var(--apple-text)]"
                : "text-[var(--apple-text-secondary)] hover:text-[var(--apple-text)]"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={APPLE_SPRING}
                className="absolute inset-0 -z-10 rounded-[8px] bg-[var(--apple-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
              />
            )}
            <span className="text-center leading-tight">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
