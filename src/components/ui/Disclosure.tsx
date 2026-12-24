"use client";

import React, { useId, useState } from "react";
import { ChevronRight } from "lucide-react";

/** A section that starts closed, for history and archives. */
export function Disclosure({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium uppercase tracking-wider text-[var(--apple-text-secondary)] hover:text-[var(--apple-text)] sm:min-h-[32px]"
      >
        <ChevronRight
          className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`}
          strokeWidth={2}
          aria-hidden
        />
        {title}
      </button>
      <div id={id} hidden={!open} className="mt-1">
        {open && children}
      </div>
    </section>
  );
}
