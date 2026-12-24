"use client";

import { useState } from "react";

/**
 * Which sheet is open, and for which item. Use `openId` as the key of the form
 * inside: a sheet stays mounted while it slides away, so without a new key a quick
 * second opening would show the previous text.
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
    // The item stays, so the sheet keeps its content while it closes.
    close: () => setCurrent((prev) => ({ ...prev, kind: null })),
  };
}
