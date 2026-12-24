import { describe, expect, it } from "vitest";
import { revertPurchase, revertReceipt } from "@/components/planned/undo";
import * as stateOps from "@/lib/stateOps";
import { twoAccountState, unwrap } from "@/lib/__tests__/helpers";
import { FinanceState, OpResult } from "@/types/finance";

/** Applies operations one after another, the way FinanceContext does. */
function workspace(initial: FinanceState) {
  let current = initial;
  const run = <T>(
    op: (state: FinanceState) => stateOps.StateResult<T>
  ): OpResult<T> => {
    const result = op(current);
    if (!result.ok) return result;
    current = result.state;
    return { ok: true, value: result.value };
  };
  return {
    read: () => current,
    run,
    ops: {
      undoPlannedPurchase: (id: string) =>
        run((s) => stateOps.undoPlannedPurchase(s, id)),
      updatePlannedPurchase: (
        id: string,
        patch: Parameters<typeof stateOps.updatePlannedPurchase>[2]
      ) => run((s) => stateOps.updatePlannedPurchase(s, id, patch)),
      undoReceivedInflow: (id: string) =>
        run((s) => stateOps.undoReceivedInflow(s, id)),
      updatePendingInflow: (
        id: string,
        patch: Parameters<typeof stateOps.updatePendingInflow>[2]
      ) => run((s) => stateOps.updatePendingInflow(s, id, patch)),
    },
  };
}

function setUp(
  purchaseStatus: "PLANNED" | "WAITING",
  inflowStatus: "PLANNED" | "WAITING ON EXTERNAL PARTY"
) {
  const accounts = twoAccountState();
  const first = unwrap(
    stateOps.addPlannedPurchase(accounts.state, {
      name: "Keyboard",
      amountCents: 60_000,
      status: purchaseStatus,
    })
  );
  const second = unwrap(
    stateOps.addPlannedPurchase(first.state, {
      name: "Lamp",
      amountCents: 12_345,
    })
  );
  const third = unwrap(
    stateOps.addPendingInflow(second.state, {
      source: "Client",
      amountCents: 70_000,
      expectedDate: "2026-12-20",
      note: "Invoice 4",
      status: inflowStatus,
    })
  );
  return {
    ...accounts,
    state: third.state,
    items: [first.value, second.value],
    inflow: third.value,
  };
}

describe("undo", () => {
  it.each(["PLANNED", "WAITING"] as const)(
    "returns a %s purchase and its split payment to how they were",
    (status) => {
      const { state, items, alpha, beta } = setUp(status, "PLANNED");
      const app = workspace(state);
      const bought = app.run((s) =>
        stateOps.buyPlannedPurchase(s, {
          id: items[0].id,
          payments: [
            { accountId: beta, amountCents: 50_000 },
            { accountId: alpha, amountCents: 10_000 },
          ],
          date: "2026-12-24",
        })
      );
      expect(bought.ok).toBe(true);
      expect(app.read()).not.toEqual(state);
      expect(revertPurchase(app.ops, items[0])).toBeNull();
      expect(app.read()).toEqual(state);
    }
  );

  it.each([
    ["PLANNED", "WAITING ON EXTERNAL PARTY"],
    ["WAITING", "PLANNED"],
  ] as const)(
    "returns a receipt with purchases (%s, %s) to how it was",
    (purchaseStatus, inflowStatus) => {
      const { state, items, inflow, alpha, beta } = setUp(
        purchaseStatus,
        inflowStatus
      );
      const app = workspace(state);
      const received = app.run((s) =>
        stateOps.receivePendingInflow(s, {
          id: inflow.id,
          receivedCents: 68_000,
          splits: [
            { accountId: alpha, amountCents: 60_000 },
            { accountId: beta, amountCents: 8_000 },
          ],
          purchases: [
            { purchaseId: items[0].id, accountId: alpha },
            { purchaseId: items[1].id, accountId: beta },
          ],
          date: "2026-12-24",
        })
      );
      expect(received.ok).toBe(true);
      expect(app.read().transactions).toHaveLength(4);
      expect(revertReceipt(app.ops, inflow, items)).toBeNull();
      expect(app.read()).toEqual(state);
    }
  );

  it("reports a problem and still takes the cash back", () => {
    const { state, items, inflow, alpha } = setUp("PLANNED", "PLANNED");
    const app = workspace(state);
    app.run((s) =>
      stateOps.receivePendingInflow(s, {
        id: inflow.id,
        receivedCents: 70_000,
        splits: [{ accountId: alpha, amountCents: 70_000 }],
      })
    );
    const missing = { ...items[0], id: "gone" };
    expect(revertReceipt(app.ops, inflow, [missing])).toMatch(/no longer/);
    expect(app.read()).toEqual(state);
  });
});
