import type { useFinance } from "@/context/FinanceContext";
import { OpResult, PendingInflow, PlannedPurchase } from "@/types/finance";

type Finance = ReturnType<typeof useFinance>;
type PurchaseOps = Pick<Finance, "undoPlannedPurchase">;
type InflowOps = Pick<Finance, "undoReceivedInflow">;

/**
 * Takes back a received inflow and everything bought with it. The purchases go
 * first, because undoing the inflow alone leaves them bought.
 * Returns the error to show, or null.
 */
export function revertReceipt(
  ops: PurchaseOps & InflowOps,
  inflow: PendingInflow,
  bought: PlannedPurchase[]
): string | null {
  const results = [
    ...bought.map((item) => ops.undoPlannedPurchase(item.id)),
    ops.undoReceivedInflow(inflow.id),
  ];
  return results.map(getError).find((error) => error !== null) ?? null;
}

export function getError(result: OpResult<unknown>): string | null {
  return result.ok ? null : result.error;
}
