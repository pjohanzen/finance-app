import { describe, expect, it } from "vitest";
import {
  decodeCsv,
  exportLedgerCsv,
  ImportPlan,
  importSizeError,
  MAX_IMPORT_BYTES,
  parseCsv,
  planLedgerImport,
} from "@/lib/ledgerCsv";
import { findBalanceDrift, getTransactionEffects } from "@/lib/ledger";
import * as ops from "@/lib/stateOps";
import { validateAndMigrateState } from "@/lib/storage";
import {
  Bill,
  FinanceState,
  Transaction,
  TransactionType,
} from "@/types/finance";
import {
  balanceOf,
  seededRandom,
  threeBankState,
  twoAccountState,
  unwrap,
} from "./helpers";

const CREATED = "2026-12-16T02:03:04.567Z";
const { state: base, alpha, beta } = twoAccountState();

const expense = (patch: Partial<Transaction> = {}): Transaction => ({
  id: "tx_1",
  type: "expense",
  amountCents: 12_345,
  date: "2026-12-16",
  accountId: alpha,
  category: "Food",
  note: "Lunch",
  cutoffId: null,
  createdAt: CREATED,
  ...patch,
});

const transfer = (patch: Partial<Transaction> = {}): Transaction =>
  expense({
    id: "tx_move",
    type: "transfer",
    toAccountId: beta,
    category: "Transfer",
    ...patch,
  });

function plan(csv: string, state: FinanceState = base): ImportPlan {
  const result = planLedgerImport(csv, state);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.value;
}

/** Each problem as "row: message", so a test can check both at once. */
function problems(csv: string, state: FinanceState = base): string[] {
  const result = planLedgerImport(csv, state);
  return result.ok
    ? []
    : result.problems.map((p) => `${p.row ?? "file"}: ${p.message}`);
}

const roundTrip = (transactions: Transaction[], state = base) =>
  plan(exportLedgerCsv(transactions, state.accounts), state).toAdd;

/** Replaces cells in one row of an exported file. Row 1 is the header. */
function editRow(csv: string, row: number, cells: Record<string, string>) {
  const { records } = parseCsv(csv);
  for (const [column, value] of Object.entries(cells)) {
    const at = records[0].indexOf(column);
    if (at < 0) throw new Error(`No column ${column}`);
    records[row - 1][at] = value;
  }
  return toCsv(records);
}

const toCsv = (records: string[][]) =>
  records
    .map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(","))
    .join("\n");

const column = (csv: string, name: string) => {
  const { records } = parseCsv(csv);
  const at = records[0].indexOf(name);
  return records.slice(1).map((r) => r[at]);
};

describe("CSV export", () => {
  const csv = exportLedgerCsv([transfer(), expense()], base.accounts);

  it("starts with a byte order mark and ends every line with CRLF", () => {
    expect(csv.startsWith("\uFEFFDate,Type,Side,")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });

  it("writes a transfer as a debit and a credit that share an id", () => {
    expect(column(csv, "Transaction ID")).toEqual([
      "tx_move",
      "tx_move",
      "tx_1",
    ]);
    expect(column(csv, "Side")).toEqual(["debit", "credit", "debit"]);
    expect(column(csv, "Amount")).toEqual(["-123.45", "123.45", "-123.45"]);
    expect(column(csv, "Account")).toEqual(["Alpha", "Beta", "Alpha"]);
    expect(column(csv, "Account ID")).toEqual([alpha, beta, alpha]);
  });

  it("writes amounts with two digits and no float noise", () => {
    const amounts = [1, 10, 100, 29, 57, 1_005, 99_999_999_999];
    const file = exportLedgerCsv(
      amounts.map((amountCents, i) =>
        expense({ id: `tx_${i}`, type: "income", amountCents })
      ),
      base.accounts
    );
    expect(column(file, "Amount")).toEqual([
      "0.01",
      "0.10",
      "1.00",
      "0.29",
      "0.57",
      "10.05",
      "999999999.99",
    ]);
  });

  it("names a stash with its bank", () => {
    const { state, byName } = threeBankState();
    const stash = state.accounts.find((a) => a.parentId)!;
    const bank = state.accounts.find((a) => a.id === stash.parentId)!;
    const file = exportLedgerCsv(
      [expense({ accountId: byName(stash.name).id })],
      state.accounts
    );
    expect(column(file, "Account")).toEqual([`${bank.name} · ${stash.name}`]);
  });

  it("defuses formulas in text cells but leaves negative amounts alone", () => {
    for (const lead of ["=", "+", "-", "@", "\t", "\r", "\n", "\uFF1D", "\uFF0B", "\uFF0D", "\uFF20"]) {
      const file = exportLedgerCsv(
        [expense({ note: `${lead}SUM(A1)`, category: `${lead}x` })],
        base.accounts
      );
      expect(column(file, "Note")).toEqual([`'${lead}SUM(A1)`]);
      expect(column(file, "Category")).toEqual([`'${lead}x`]);
      expect(column(file, "Amount")).toEqual(["-123.45"]);
    }
  });

  it("defuses values that already start with an apostrophe before a new trigger", () => {
    for (const text of ["'\nSUM(A1)", "''\nSUM(A1)", "'\uFF1D1+1", "''\uFF0D1"]) {
      const file = exportLedgerCsv(
        [expense({ note: text, category: text })],
        base.accounts
      );
      expect(column(file, "Note")).toEqual([`'${text}`]);
      expect(column(file, "Category")).toEqual([`'${text}`]);
      expect(roundTrip([expense({ note: text, category: text })])).toEqual([
        expense({ note: text, category: text }),
      ]);
    }
  });
});

describe("CSV round trip", () => {
  const samples: Record<string, Transaction> = {
    expense: expense(),
    income: expense({ type: "income", category: "Payroll" }),
    transfer: transfer(),
    "transfer from outside": transfer({
      accountId: "external",
      externalSourceLabel: "Credit card, BPI",
    }),
    "transfer from an unnamed outside source": transfer({
      accountId: "external",
    }),
    "bill payment": expense({
      type: "bill_paid",
      cutoffId: "cut_1",
      billId: "bill_1",
      billPeriod: "2026-12-20",
      installmentDecremented: true,
      paydayRunId: "run_1",
      paydayItemKey: "bill:bill_1",
    }),
    "correction upward": expense({ type: "adjustment", amountCents: 500 }),
    "correction downward": expense({ type: "adjustment", amountCents: -500 }),
    // Reconciling from the lowest to the highest balance goes past the usual limit.
    "correction above the entry limit": expense({
      type: "adjustment",
      amountCents: -199_999_999_998,
    }),
    "blank text": expense({ category: "", note: "" }),
  };

  it.each(Object.entries(samples))("keeps every field: %s", (_name, tx) => {
    expect(roundTrip([tx])).toEqual([tx]);
  });

  it.each([
    "rice, eggs, milk",
    'the "good" coffee',
    '"',
    "first line\nsecond line\r\nthird",
    "\rstarts with a return",
    "\ttab",
    "=1+1",
    "+63 917 000 0000",
    "-5 discount",
    "@home",
    "\nstarts with a line feed",
    "\n",
    "\uFF1D1+1",
    "\uFF0B1+1",
    "\uFF0D1+1",
    "\uFF20home",
    "'\nstarts with a quote and line feed",
    "''\nstarts with two quotes and a line feed",
    "'\uFF1D1+1",
    "''\uFF0D1+1",
    "'tis the season",
    "'=1+1",
    "''=1+1",
    "'",
    "''",
    "'\"quoted\"'",
    "₱500 kay Niño, Parañaque",
    " spaces around ",
    "\uFEFFmark",
    "",
  ])("keeps text exactly: %j", (text) => {
    const tx = transfer({
      accountId: "external",
      note: text,
      category: text,
      ...(text ? { externalSourceLabel: text } : {}),
    });
    expect(roundTrip([tx])).toEqual([tx]);
  });

  it("matches what storage loads for entries straight from the app", () => {
    // In memory a field can be null or missing. Saved data settles on one form.
    const { state } = unwrap(
      ops.addTransactions(base, [
        { ...expense(), billId: null, billPeriod: null, toAccountId: null },
        { ...transfer(), cutoffId: undefined },
      ])
    );
    const saved = validateAndMigrateState(JSON.parse(JSON.stringify(state)));
    expect(roundTrip(state.transactions)).toEqual(saved.transactions);
  });

  it("survives random ledgers", () => {
    const pieces = [
      "a", "ñ", "₱", ",", '"', "'", "=", "+", "-", "@", "\t", "\r", "\n", " ", "7",
      "\uFF1D", "\uFF0B", "\uFF0D", "\uFF20",
    ];
    const types: TransactionType[] = [
      "expense", "income", "transfer", "bill_paid", "adjustment",
    ];
    const failures: unknown[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const random = seededRandom(seed);
      const int = (max: number) => Math.floor(random() * max);
      const pick = <T,>(items: T[]) => items[int(items.length)];
      const text = () => Array.from({ length: int(7) }, () => pick(pieces)).join("");
      const id = () => `${pick(["", "=", "'"])}id_${int(1e9)}`;
      const day = () =>
        `2026-${String(1 + int(12)).padStart(2, "0")}-${String(1 + int(28)).padStart(2, "0")}`;

      const ledger = Array.from({ length: int(12) + 1 }, (_, i): Transaction => {
        const type = pick(types);
        const outside = type === "transfer" && random() < 0.4;
        const label = text();
        return {
          id: `${id()}_${i}`,
          type,
          amountCents:
            (1 + int(99_999_999_999)) *
            (type === "adjustment" && random() < 0.5 ? -1 : 1),
          date: day(),
          accountId: outside ? "external" : alpha,
          ...(type === "transfer" ? { toAccountId: beta } : {}),
          ...(outside && label ? { externalSourceLabel: label } : {}),
          category: text(),
          note: text(),
          cutoffId: random() < 0.5 ? id() : null,
          ...(type === "bill_paid" ? { billId: id(), billPeriod: day() } : {}),
          ...(type === "bill_paid" && random() < 0.5
            ? { installmentDecremented: true }
            : {}),
          ...(random() < 0.3 ? { paydayRunId: id(), paydayItemKey: id() } : {}),
          createdAt: new Date(1.79e12 + int(1e9)).toISOString(),
        };
      });
      const result = planLedgerImport(
        exportLedgerCsv(ledger, base.accounts),
        base
      );
      const same =
        result.ok &&
        JSON.stringify(sorted(result.value.toAdd)) === JSON.stringify(sorted(ledger));
      if (!same) failures.push({ seed, ledger, result });
    }
    expect(failures).toEqual([]);
  });
});

/** Key order is not part of a transaction, so compare with it fixed. */
function sorted(transactions: Transaction[]) {
  return transactions.map((tx) =>
    Object.entries(tx).sort(([a], [b]) => a.localeCompare(b))
  );
}

describe("CSV import", () => {
  const bill: Bill = {
    id: "bill_1",
    name: "Laptop",
    amountCents: 12_345,
    cutoffId: "",
    isInstallment: true,
    remainingMonths: 4,
    active: true,
  };
  const entries = [
    transfer(),
    expense({
      id: "tx_bill",
      type: "bill_paid",
      billId: bill.id,
      installmentDecremented: true,
    }),
    expense({ type: "income", amountCents: 1_000 }),
  ];
  const state: FinanceState = { ...base, bills: [bill] };
  const csv = exportLedgerCsv(entries, state.accounts);

  it("previews exactly what the import then does", () => {
    const preview = plan(csv, state);
    expect(preview.toAdd).toEqual(entries);
    expect(preview.skipped).toBe(0);
    expect(preview.installmentMonths).toBe(1);
    expect(preview.balances).toEqual([
      { accountId: alpha, beforeCents: 100_000, afterCents: 76_310 },
      { accountId: beta, beforeCents: 50_000, afterCents: 62_345 },
    ]);

    const after = unwrap(ops.importTransactions(state, preview.toAdd));
    for (const { accountId, afterCents } of preview.balances) {
      expect(balanceOf(after.state, accountId)).toBe(afterCents);
    }
    expect(findBalanceDrift(after.state.accounts, after.state.transactions)).toEqual([]);

    const undone = unwrap(
      ops.deleteTransactions(after.state, after.value.added.map((t) => t.id))
    );
    expect(undone.state).toEqual(state);
  });

  it("adds nothing when the same file is imported again", () => {
    const { state: after } = unwrap(
      ops.importTransactions(state, plan(csv, state).toAdd)
    );
    const again = plan(csv, after);
    expect(again).toMatchObject({
      toAdd: [],
      skipped: 3,
      changed: 0,
      balances: [],
      installmentMonths: 0,
    });
    expect(plan(exportLedgerCsv(after.transactions, after.accounts), after).toAdd).toEqual([]);
  });

  it("keeps the ledger's version of an entry that the file changed", () => {
    const { state: after } = unwrap(ops.importTransactions(state, entries));
    const edited = editRow(csv, 5, { Amount: "99.00" });
    expect(plan(edited, after)).toMatchObject({
      toAdd: [],
      skipped: 3,
      changed: 1,
      balances: [],
    });
  });

  it("skips entries already present even if their account is archived", () => {
    const { state: used } = unwrap(
      ops.importTransactions(base, [expense({ amountCents: 100_000 })])
    );
    const { state: archived } = unwrap(ops.setAccountArchived(used, alpha, true));
    const file = exportLedgerCsv(archived.transactions, archived.accounts);
    expect(plan(file, archived)).toMatchObject({ toAdd: [], skipped: 1 });

    const fresh = editRow(file, 2, { "Transaction ID": "tx_new" });
    expect(problems(fresh, archived)).toEqual([
      '2: "Alpha" is archived. Bring it back on the Dashboard first.',
    ]);
  });

  it("reads LF, CRLF, no byte order mark, moved columns, and blank lines", () => {
    const { records } = parseCsv(csv);
    const reversed = records.map((r) => [...r].reverse());
    const blank = records[0].map(() => "");
    const padded = [...reversed.slice(0, 2), blank, [""], ...reversed.slice(2)];
    const file = toCsv(padded);
    expect(plan(file, state).toAdd).toEqual(entries);
    expect(plan(`${file.replaceAll("\n", "\r\n")}\r\n`, state).toAdd).toEqual(entries);
  });

  it("reads amounts a spreadsheet has rewritten", () => {
    const amounts = { "1000": 100_000, "1,234.5": 123_450, "+0.05": 5 };
    for (const [Amount, cents] of Object.entries(amounts)) {
      expect(plan(editRow(csv, 5, { Amount }), state).toAdd[2].amountCents).toBe(cents);
    }
  });

  it("falls back to a unique account name when the id is unknown", () => {
    const moved = editRow(csv, 5, { "Account ID": "acc_other_browser" });
    expect(plan(moved, state).toAdd[2].accountId).toBe(alpha);

    const missing = editRow(csv, 5, { "Account ID": "nope", Account: "Gamma" });
    expect(problems(missing, state)).toEqual([
      '5: No account here matches "Gamma".',
    ]);

    const { state: twins } = unwrap(
      ops.addAccounts(state, [
        { name: "Alpha", role: "bills", balanceCents: 0 },
      ])
    );
    expect(problems(moved, twins)).toEqual([
      '5: More than one account is named "Alpha".',
    ]);
  });

  it("reports half, unbalanced, and repeated transfers", () => {
    const { records } = parseCsv(csv);
    const without = (row: number) =>
      toCsv(records.filter((_, i) => i !== row - 1));
    expect(problems(without(3), state)).toEqual([
      "2: This transfer has only one side. It needs a debit row and a credit row.",
    ]);
    expect(problems(without(2), state)).toHaveLength(1);
    expect(problems(editRow(csv, 3, { Amount: "123.44" }), state)).toEqual([
      "2: The two sides of this transfer do not cancel out: -123.45 and 123.44.",
    ]);
    expect(problems(toCsv([...records, records[1]]), state)).toEqual([
      "2: Transaction ID tx_move is on 3 rows (2, 3, 6). A transfer has two.",
    ]);
    expect(problems(editRow(csv, 3, { Note: "Dinner" }), state)).toEqual([
      "3: This is the other side of row 2, but its Note is different.",
    ]);
    expect(
      problems(
        editRow(csv, 3, { "Account ID": alpha, Account: "Alpha" }),
        state
      )
    ).toEqual(["2: Both sides of this transfer are the same account."]);
  });

  it("reports a transaction id used twice", () => {
    const { records } = parseCsv(csv);
    expect(problems(toCsv([...records, records[4]]), state)).toEqual([
      "5: Transaction ID tx_1 is on 2 rows (5, 6). Only a transfer has two.",
    ]);
  });

  it("reports every bad cell with its row, and imports nothing", () => {
    let file = editRow(csv, 2, { Date: "2026-02-30", Type: "gift" });
    file = editRow(file, 4, { Amount: "12.345", "Created at": "" });
    file = editRow(file, 5, { Amount: "-10.00" });
    expect(problems(file, state)).toEqual([
      '2: "gift" is not an entry type.',
      "2: Date must be a real day, written like 2026-12-24.",
      '4: "12.345" is not an amount. Use digits and at most two decimals.',
      "4: Created at must be a date and time.",
      "5: Side says credit, but the amount says debit.",
    ]);
    const flipped = editRow(csv, 5, { Amount: "-10.00", Side: "debit" });
    expect(problems(flipped, state)).toEqual([
      "5: This entry brings money in, so its amount cannot be negative.",
    ]);
    const huge = editRow(csv, 5, { Amount: "1000000000.00" });
    expect(problems(huge, state)).toEqual([
      "5: The amount is larger than this app can hold.",
    ]);
  });

  it("allows money from outside only as the source of a transfer", () => {
    const outside = { "Account ID": "external" };
    expect(problems(editRow(csv, 5, outside), state)).toEqual([
      "5: Only the debit side of a transfer can be outside your accounts.",
    ]);
    expect(problems(editRow(csv, 3, outside), state)).toEqual([
      "3: Only the debit side of a transfer can be outside your accounts.",
    ]);
  });

  it("counts rows the way a spreadsheet does, line breaks included", () => {
    const file = exportLedgerCsv(
      [expense({ note: "one\ntwo\nthree" }), expense({ id: "tx_2" })],
      base.accounts
    );
    expect(problems(editRow(file, 3, { Date: "" }))).toEqual([
      "3: Date must be a real day, written like 2026-12-24.",
    ]);
  });

  it("reports files it cannot read", () => {
    for (const empty of ["", "\uFEFF", "\r\n\r\n"]) {
      expect(problems(empty)).toEqual(["file: This file is empty."]);
    }
    expect(problems(exportLedgerCsv([], base.accounts))).toEqual([
      "file: This file has no entries.",
    ]);
    expect(problems("Date,Amount\n2026-12-16,5")[0]).toMatch(
      /^1: This is not a ledger file\. It has no column named Type, Side, /
    );
    expect(problems(`${csv}2026-12-16,expense\r\n`, state)).toEqual([
      "6: This row has 2 cells. The first row has 18.",
    ]);
    expect(problems(`${csv}"never closed,1\r\n2`, state)).toEqual([
      "6: A quotation mark is opened and never closed.",
    ]);
    expect(problems(`${csv}"closed"early,1\r\n`, state)).toEqual([
      "6: There is text after a closing quotation mark.",
    ]);
  });

  it("refuses files that are too large or not UTF-8", () => {
    expect(importSizeError(MAX_IMPORT_BYTES)).toBeNull();
    expect(importSizeError(MAX_IMPORT_BYTES + 1)).toMatch(/larger than 10 MB/);
    expect(problems("x".repeat(MAX_IMPORT_BYTES + 1))).toEqual([
      `file: ${importSizeError(MAX_IMPORT_BYTES + 1)}`,
    ]);

    const bytes = (values: number[]) => new Uint8Array(values).buffer;
    // "Niño" as saved by Excel's plain CSV option, then as UTF-8.
    expect(decodeCsv(bytes([0x4e, 0x69, 0xf1, 0x6f])).ok).toBe(false);
    expect(decodeCsv(bytes([0x4e, 0x69, 0xc3, 0xb1, 0x6f]))).toEqual({
      ok: true,
      value: "Niño",
    });
  });

  it("never lets a rebuilt transfer change total cash", () => {
    const sum = roundTrip([transfer()])
      .flatMap(getTransactionEffects)
      .reduce((total, e) => total + e.signedCents, 0);
    expect(sum).toBe(0);
  });
});
