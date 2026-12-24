"use client";

import { useMemo } from "react";
import { useFinance } from "@/context/FinanceContext";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/dates";

/** Money and dates in the user's currency and locale, for use inside sentences. */
export function useFormat() {
  const { currencySymbol, locale } = useFinance().state.settings;
  return useMemo(
    () => ({
      money: (cents: number) => formatMoney(cents, currencySymbol, locale),
      date: (iso: string, options?: { weekday?: boolean }) =>
        formatDate(iso, locale, options),
    }),
    [currencySymbol, locale]
  );
}
