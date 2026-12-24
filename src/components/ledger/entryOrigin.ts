import { FinanceState, Transaction } from "@/types/finance";

/** Says where an entry came from when it was not logged by hand. */
export function describeOrigin(
  tx: Transaction,
  { paydayRuns, bills }: Pick<FinanceState, "paydayRuns" | "bills">,
  date: (iso: string) => string
): string[] {
  const origin: string[] = [];
  if (tx.paydayRunId) {
    const run = paydayRuns.find((r) => r.id === tx.paydayRunId);
    origin.push(
      run
        ? `From the ${run.cutoffLabel} payday run of ${date(run.payoutDate)}.`
        : "From a payday run."
    );
  }
  if (tx.type === "bill_paid") {
    const bill = bills.find((b) => b.id === tx.billId);
    const due = tx.billPeriod ? `, due ${date(tx.billPeriod)}` : "";
    origin.push(
      bill
        ? `Payment for ${bill.name}${due}.`
        : `Payment for a bill that is no longer listed${due}.`
    );
  }
  return origin;
}
