"use client";

import { useState } from "react";

/**
 * Tracks which sheet is open and for which item. Pass `openId` as the form's
 * React key so reopening a sheet while it closes never carries stale fields.
 */
export function useSheet<Kind extends string, Item>() {
  const [current, setCurrent] = useState<{
    kind: Kind | null;
    item: Item | null;
    openId: number;
  }>({ kind: null, item: null, openId: 0 });

  return {
    ...current,
    open: (kind: Kind, item: Item | null) =>
      setCurrent((prev) => ({ kind, item, openId: prev.openId + 1 })),
    // Keep the item mounted while the sheet animates out.
    close: () => setCurrent((prev) => ({ ...prev, kind: null })),
  };
}
