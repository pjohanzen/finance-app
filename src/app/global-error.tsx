"use client";

import { useEffect } from "react";
import "./globals.css";
import { CrashScreen } from "@/components/shell/CrashScreen";

/** Replaces the whole document when the root layout itself fails. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="en" className="dark">
      <body className="bg-[var(--apple-canvas)] text-[var(--apple-text)]">
        <title>Payday Router</title>
        <CrashScreen reset={reset} />
      </body>
    </html>
  );
}
