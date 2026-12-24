"use client";

import React from "react";
import { Money } from "@/components/ui/Money";

/** A planned item or an inflow. Its buttons move to their own line on phones. */
export function ItemRow({
  title,
  badge,
  cents,
  actions,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  cents: number;
  actions: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="relative flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 after:absolute after:bottom-0 after:left-4 after:right-0 after:h-px after:bg-[var(--apple-divider)] last:after:hidden">
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-[15px] font-medium text-[var(--apple-text)]">
            {title}
          </span>
          {badge}
        </div>
        {children}
      </div>
      <Money cents={cents} size="md" className="shrink-0" />
      <div className="-mr-2 flex w-full items-center justify-end gap-1 sm:ml-auto sm:w-auto">
        {actions}
      </div>
    </li>
  );
}
