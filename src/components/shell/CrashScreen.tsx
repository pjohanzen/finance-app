"use client";

import React from "react";
import { Download, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { downloadFile } from "@/lib/download";
import { STORAGE_KEY } from "@/lib/storage";

/**
 * Shown when a page fails to render. It reads the saved text directly, because the
 * data itself may be what broke the page.
 */
export function CrashScreen({ reset }: { reset: () => void }) {
  const saveCopy = () => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      // Storage is blocked. The empty file below would be useless, so stop.
    }
    if (raw) downloadFile("payday-router-data.json", raw, "application/json");
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <title>Something went wrong · Payday Router</title>
      <h1 className="text-2xl font-semibold tracking-[-0.025em]">
        This page stopped working
      </h1>
      <p className="mt-2 text-sm text-[var(--apple-text-secondary)]">
        Your data is still saved in this browser. Try again, and download a copy
        first if you want to be safe.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button
          variant="secondary"
          onClick={saveCopy}
          icon={<Download className="h-4 w-4" strokeWidth={1.75} />}
        >
          Download My Data
        </Button>
        <Button
          onClick={reset}
          icon={<RotateCcw className="h-4 w-4" strokeWidth={1.75} />}
        >
          Try Again
        </Button>
      </div>
    </main>
  );
}
