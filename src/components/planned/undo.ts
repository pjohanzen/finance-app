import type { useFinance } from "@/context/FinanceContext";
import { OpResult, PendingInflow, PlannedPurchase } from "@/types/finance";

type Finance = ReturnType<typeof useFinance>;
type PurchaseOps = Pick<Finance, "undoPlannedPurchase" | "updatePlannedPurchase">;
type InflowOps = Pick<Finance, "undoReceivedInflow" | "updatePendingInflow">;

/**
 * Takes back a purchase. `before` is the item as it was: the operation always
 * returns it to PLANNED, so a WAITING one needs its status set again.
 * Returns the error to show, or null.
 */
export function revertPurchase(
  ops: PurchaseOps,
  before: PlannedPurchase
): string | null {
  const undone = ops.undoPlannedPurchase(before.id);
  if (!undone.ok) return undone.error;
  if (before.status !== "WAITING") return null;
  const updated = ops.updatePlannedPurchase(before.id, { status: "WAITING" });
  return updated.ok ? null : updated.error;
}

/**
 * Takes back a received inflow and everything bought with it. The purchases go
 * first, because undoing the inflow alone leaves them bought.
 */
export function revertReceipt(
  ops: PurchaseOps & InflowOps,
  before: PendingInflow,
  boughtBefore: PlannedPurchase[]
): string | null {
  const errors = boughtBefore.map((item) => revertPurchase(ops, item));
  const undone = ops.undoReceivedInflow(before.id);
  if (!undone.ok) errors.push(undone.error);
  else if (before.status === "PLANNED") {
    const updated = ops.updatePendingInflow(before.id, { status: "PLANNED" });
    if (!updated.ok) errors.push(updated.error);
  }
  return errors.find((error) => error !== null) ?? null;
}

export function getError(result: OpResult<unknown>): string | null {
  return result.ok ? null : result.error;
}
