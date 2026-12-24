"use client";

import React, { useEffect, useState } from "react";
import {
  useMotionValue,
  useReducedMotion,
  useSpring,
  useMotionValueEvent,
} from "framer-motion";
import { useFinance } from "@/context/FinanceContext";

export type MoneySize = "hero" | "lg" | "md" | "sm" | "xs";
export type MoneyTone =
  | "default"
  | "muted"
  | "positive"
  | "negative"
  | "warning"
  | "accent";
export type MoneySign = "auto" | "minus" | "plus" | "none";

interface MoneyProps {
  cents: number;
  currencySymbol?: string;
  locale?: string;
  size?: MoneySize;
  tone?: MoneyTone;
  sign?: MoneySign;
  animate?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<MoneySize, string> = {
  hero: "text-[2.375rem] sm:text-[2.75rem] font-semibold tracking-[-0.025em] leading-none",
  lg: "text-2xl font-semibold tracking-[-0.025em] leading-tight",
  md: "text-base font-semibold tracking-[-0.015em] leading-tight",
  sm: "text-sm font-medium leading-tight",
  xs: "text-xs font-medium leading-tight",
};

const TONE_CLASSES: Record<MoneyTone, string> = {
  default: "text-[var(--apple-text)]",
  muted: "text-[var(--apple-text-secondary)]",
  positive: "text-[var(--apple-green-text)]",
  negative: "text-[var(--apple-red-text)]",
  warning: "text-[var(--apple-orange-text)]",
  accent: "text-[var(--apple-blue-text)]",
};

export function Money({
  cents,
  currencySymbol,
  locale,
  size = "sm",
  tone = "default",
  sign = "auto",
  animate = false,
  className = "",
}: MoneyProps) {
  const { state } = useFinance();
  const prefersReducedMotion = useReducedMotion();
  const sym = currencySymbol ?? state.settings.currencySymbol ?? "₱";
  const loc = locale ?? state.settings.locale ?? "en-PH";

  const shouldAnimate = animate && !prefersReducedMotion;
  const mv = useMotionValue(cents);
  const spring = useSpring(mv, { stiffness: 320, damping: 32, mass: 0.7 });
  const [displayCents, setDisplayCents] = useState(cents);

  useEffect(() => {
    if (shouldAnimate) {
      mv.set(cents);
    } else {
      mv.jump(cents);
      setDisplayCents(cents);
    }
  }, [cents, shouldAnimate, mv]);

  useMotionValueEvent(spring, "change", (latest) => {
    if (shouldAnimate) {
      setDisplayCents(Math.round(latest));
    }
  });

  const valueToRender = shouldAnimate ? displayCents : cents;
  const isNegative = valueToRender < 0;
  const absAmount = Math.abs(valueToRender) / 100;

  let wholePart: string;
  let fracPart: string;
  try {
    const parts = new Intl.NumberFormat(loc, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).formatToParts(absAmount);
    const decimalAt = parts.findIndex((p) => p.type === "decimal");
    wholePart = parts.slice(0, decimalAt).map((p) => p.value).join("");
    fracPart = parts.slice(decimalAt).map((p) => p.value).join("");
  } catch {
    [wholePart, fracPart] = absAmount.toFixed(2).split(".");
    fracPart = `.${fracPart}`;
  }

  let prefix = "";
  if (sign === "minus") {
    prefix = "−";
  } else if (sign === "plus") {
    prefix = "+";
  } else if (sign === "auto" && isNegative) {
    prefix = "−";
  }

  return (
    <span
      className={`inline-flex items-baseline tabular-nums ${SIZE_CLASSES[size]} ${TONE_CLASSES[tone]} ${className}`}
    >
      {prefix && <span className="mr-[0.04em]">{prefix}</span>}
      <span>{sym}</span>
      <span>{wholePart}</span>
      <span className="text-[0.72em] font-normal text-[var(--apple-text-secondary)]">
        {fracPart}
      </span>
    </span>
  );
}
