"use client";

import React from "react";
import { MotionConfig } from "framer-motion";

export const APPLE_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
};

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={APPLE_SPRING}>
      {children}
    </MotionConfig>
  );
}
