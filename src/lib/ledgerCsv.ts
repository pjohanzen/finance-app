/**
 * The ledger as a CSV file and back. Export writes one row per ledger side, so a
 * transfer is a debit row and a credit row that share a transaction id. Import
 * rebuilds the same transactions, or reports every problem and rebuilds nothing.
 */
import { EXTERNAL_ACCOUNT_ID, getAccountLabel } from "@/lib/accounts";
import { centsToInputValue, MAX_AMOUNT_CENTS } from "@/lib/currency";
import { isValidISODate } from "@/lib/dates";
import { toLedgerEntries } from "@/lib/ledger";
import { importTransactions } from "@/lib/stateOps";
import {
  Account,
  FinanceState,
  OpResult,
  Transaction,
  TransactionType,
} from "@/types/finance";

/** Every column, in file order. Import finds them by name, so they may be moved. */
const COLUMNS = {
  date: "Date",
  type: "Type",
  side: "Side",
  account: "Account",
  amount: "Amount",
  category: "Category",
  note: "Note",
  externalSourceLabel: "External source",
  transactionId: "Transaction ID",
  accountId: "Account ID",
  cutoffId: "Cutoff ID",
  billId: "Bill ID",
  billPeriod: "Bill due date",
  paydayRunId: "Payday run ID",
  paydayItemKey: "Payday item",
  paidSeparately: "Paid from Bills",
  installmentDecremented: "Installment month used",
  createdAt: "Created at",
} as const;
type Column = keyof typeof COLUMNS;
type Cells = Record<Column, string>;
const COLUMN_KEYS = Object.keys(COLUMNS) as Column[];

/** These differ between the two sides of a transfer. All others must match. */
const SIDE_COLUMNS: Column[] = ["side", "account", "amount", "accountId"];

/** Written as "yes" or left blank. */
const FLAG_COLUMNS = ["paidSeparately", "installmentDecremented"] as const;

const TYPES: TransactionType[] = [
  "expense",
  "transfer",
  "income",
  "bill_paid",
  "adjustment",
];

/** Excel reads a file as UTF-8 only when it starts with this mark. */
const BYTE_ORDER_MARK = "\uFEFF";

/** Browser storage holds about 5 MB, so any ledger this app can export fits. */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

// --------------------------------------------------------------------- export

const FORMULA_PREFIX = /^'*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;
const DEFUSED_FORMULA_PREFIX = /^'+[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;

/**
 * Excel and Sheets run a cell that starts with one of these as a formula. An
 * apostrophe in front stops that. Text that already has apostrophes before such a
 * character gets one more, so import can always remove exactly one. Line feeds
 * and full-width triggers are included because spreadsheets normalize them to a
 * formula prefix.
 */
function defuse(text: string): string {
  return FORMULA_PREFIX.test(text) ? `'${text}` : text;
}

function undefuse(text: string): string {
  return DEFUSED_FORMULA_PREFIX.test(text) ? text.slice(1) : text;
}

function quote(cell: string): string {
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

function toRows(tx: Transaction, labels: Map<string, string>): Cells[] {
  return toLedgerEntries([tx]).map((entry) => ({
    date: tx.date,
    type: tx.type,
    side: entry.direction,
    account:
      entry.accountId === EXTERNAL_ACCOUNT_ID
        ? tx.externalSourceLabel || "External"
        : (labels.get(entry.accountId) ?? "Deleted account"),
    amount: centsToInputValue(entry.signedCents),
    category: tx.category,
    note: tx.note,
    externalSourceLabel: tx.externalSourceLabel ?? "",
    transactionId: tx.id,
    accountId: entry.accountId,
    cutoffId: tx.cutoffId ?? "",
    billId: tx.billId ?? "",
    billPeriod: tx.billPeriod ?? "",
    paydayRunId: tx.paydayRunId ?? "",
    paydayItemKey: tx.paydayItemKey ?? "",
    paidSeparately: tx.paidSeparately ? "yes" : "",
    installmentDecremented: tx.installmentDecremented ? "yes" : "",
    createdAt: tx.createdAt,
  }));
}

function getLabels(accounts: Account[]): Map<string, string> {
  return new Map(accounts.map((a) => [a.id, getAccountLabel(a, accounts)]));
}

export function exportLedgerCsv(
  transactions: Transaction[],
  accounts: Account[]
): string {
  const labels = getLabels(accounts);
  const lines = [
    COLUMN_KEYS.map((key) => COLUMNS[key]),
    ...transactions
      .flatMap((tx) => toRows(tx, labels))
      .map((cells) =>
        COLUMN_KEYS.map((key) =>
          // An amount is a number, so its minus sign is safe and stays readable.
          quote(key === "amount" ? cells[key] : defuse(cells[key]))
        )
      ),
  ];
  return `${BYTE_ORDER_MARK}${lines.map((line) => `${line.join(",")}\r\n`).join("")}`;
}

// -------------------------------------------------------------------- parsing

export interface ImportProblem {
  /** Row as a spreadsheet numbers it: the header is 1. Null for the whole file. */
  row: number | null;
  message: string;
}

export function importSizeError(bytes: number): string | null {
  return bytes > MAX_IMPORT_BYTES
    ? `This file is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB. Split it into smaller files and import them one by one.`
    : null;
}

/** Excel's plain "CSV" option saves another encoding, which would garble ñ and ₱. */
export function decodeCsv(bytes: ArrayBuffer): OpResult<string> {
  try {
    return {
      ok: true,
      value: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    };
  } catch {
    return {
      ok: false,
      error:
        "This file is not saved as UTF-8 text. In Excel, choose Save As, then CSV UTF-8.",
    };
  }
}

/**
 * Splits CSV text into records. Accepts a byte order mark, any line ending, and
 * quoted cells that hold commas, quotes, and line breaks. Blank lines are kept as
 * records, so a record's position is its row number in a spreadsheet.
 */
export function parseCsv(text: string): {
  records: string[][];
  problems: ImportProblem[];
} {
  const records: string[][] = [];
  const problems: ImportProblem[] = [];
  const separator = /[,\r\n]/g;
  let cells: string[] = [];
  let at = text.startsWith(BYTE_ORDER_MARK) ? 1 : 0;

  const cellEnd = (from: number) => {
    separator.lastIndex = from;
    return separator.exec(text)?.index ?? text.length;
  };

  // Each pass reads one cell and the comma or line end after it.
  while (at < text.length) {
    let cell = "";
    if (text[at] === '"') {
      at += 1;
      for (;;) {
        const close = text.indexOf('"', at);
        if (close < 0) {
          problems.push({
            row: records.length + 1,
            message: "A quotation mark is opened and never closed.",
          });
          return { records, problems };
        }
        cell += text.slice(at, close);
        at = close + 1;
        if (text[at] !== '"') break;
        cell += '"';
        at += 1;
      }
      const end = cellEnd(at);
      if (end > at) {
        problems.push({
          row: records.length + 1,
          message: "There is text after a closing quotation mark.",
        });
      }
      at = end;
    } else {
      const end = cellEnd(at);
      cell = text.slice(at, end);
      at = end;
    }
    cells.push(cell);

    if (text[at] === ",") {
      at += 1;
      // A comma at the very end still opens one more, empty, cell.
      if (at < text.length) continue;
      cells.push("");
    }
    records.push(cells);
    cells = [];
    at += text.startsWith("\r\n", at) ? 2 : 1;
  }
  return { records, problems };
}

/** Reads the digits as one whole number of centavos, so no float is involved. */
function readAmount(text: string): number | null {
  const match = /^([-+]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole.replaceAll(",", "") + fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return sign === "-" && cents > 0 ? -cents : cents;
}

// --------------------------------------------------------------------- import

export interface ImportPlan {
  /** Entries the ledger does not have yet. Pass these to importTransactions. */
  toAdd: Transaction[];
  /** Entries already in the ledger, by transaction id. */
  skipped: number;
  /** How many of the skipped entries read differently in the file. */
  changed: number;
  /** Accounts whose balance the import changes. */
  balances: Array<{
    accountId: string;
    beforeCents: number;
    afterCents: number;
  }>;
  /** Installment months the imported bill payments use up. */
  installmentMonths: number;
}

export type ImportPlanResult =
  | { ok: true; value: ImportPlan }
  | { ok: false; problems: ImportProblem[] };

interface Side {
  row: number;
  cells: Cells;
  signedCents: number;
}

/** Checks a file and works out what importing it would do. Changes nothing. */
export function planLedgerImport(
  text: string,
  state: FinanceState
): ImportPlanResult {
  const reject = (row: number | null, message: string): ImportPlanResult => ({
    ok: false,
    problems: [{ row, message }],
  });

  // A string never has more characters than bytes, so this is a safe lower bound.
  const sizeError = importSizeError(text.length);
  if (sizeError) return reject(null, sizeError);

  const { records, problems } = parseCsv(text);
  if (problems.length > 0) return { ok: false, problems };

  const isBlank = (cells: string[]) => cells.every((c) => !c.trim());
  const headerAt = records.findIndex((cells) => !isBlank(cells));
  if (headerAt < 0) return reject(null, "This file is empty.");

  const header = records[headerAt].map((c) => c.trim().toLowerCase());
  const missing = COLUMN_KEYS.map((key) => COLUMNS[key]).filter(
    (name) => !header.includes(name.toLowerCase())
  );
  if (missing.length > 0) {
    return reject(
      headerAt + 1,
      `This is not a ledger file. It has no column named ${missing.join(", ")}.`
    );
  }
  const position = Object.fromEntries(
    COLUMN_KEYS.map((key) => [key, header.indexOf(COLUMNS[key].toLowerCase())])
  ) as Record<Column, number>;

  const groups = new Map<string, Side[]>();
  /** Transactions with an unreadable row. Checking them further only adds noise. */
  const broken = new Set<string>();

  for (let i = headerAt + 1; i < records.length; i++) {
    const record = records[i];
    if (isBlank(record)) continue;
    const row = i + 1;
    if (record.length < header.length) {
      problems.push({
        row,
        message: `This row has ${record.length} cells. The first row has ${header.length}.`,
      });
      continue;
    }
    const cells = Object.fromEntries(
      COLUMN_KEYS.map((key) => [key, undefuse(record[position[key]])])
    ) as Cells;
    for (const key of ["type", "side", ...FLAG_COLUMNS] as const) {
      cells[key] = cells[key].trim().toLowerCase();
    }
    for (const key of ["date", "amount", "billPeriod"] as const) {
      cells[key] = cells[key].trim();
    }
    const signedCents = readAmount(cells.amount);
    const found = checkCells(cells, signedCents);
    problems.push(...found.map((message) => ({ row, message })));
    if (found.length > 0 || signedCents === null) {
      broken.add(cells.transactionId);
    }
    const sides = groups.get(cells.transactionId) ?? [];
    sides.push({ row, cells, signedCents: signedCents ?? 0 });
    groups.set(cells.transactionId, sides);
  }
  if (groups.size === 0 && problems.length === 0) {
    return reject(null, "This file has no entries.");
  }

  const labels = getLabels(state.accounts);
  const present = new Map(state.transactions.map((tx) => [tx.id, tx]));
  const toAdd: Transaction[] = [];
  let skipped = 0;
  let changed = 0;

  for (const [id, sides] of groups) {
    if (broken.has(id)) continue;
    const shapeProblem = checkSides(sides);
    if (shapeProblem) {
      problems.push(shapeProblem);
      continue;
    }
    const existing = present.get(id);
    if (existing) {
      skipped += 1;
      const inFile = buildTransaction(sides, (side) => side.cells.accountId);
      const asRows = (tx: Transaction) => JSON.stringify(toRows(tx, labels));
      if (asRows(inFile) !== asRows(existing)) changed += 1;
      continue;
    }
    const accountIds = new Map<Side, string>();
    for (const side of sides) {
      const account = findAccount(side, state.accounts, labels);
      if (account.ok) accountIds.set(side, account.value);
      else problems.push({ row: side.row, message: account.error });
    }
    if (accountIds.size < sides.length) continue;
    if (new Set(accountIds.values()).size < sides.length) {
      problems.push({
        row: sides[0].row,
        message: "Both sides of this transfer are the same account.",
      });
      continue;
    }
    toAdd.push(buildTransaction(sides, (side) => accountIds.get(side)!));
  }

  if (problems.length > 0) {
    problems.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
    return { ok: false, problems };
  }

  // Run the real operation on a copy, so the preview cannot disagree with it.
  const trial = importTransactions(state, toAdd);
  if (!trial.ok) return reject(null, trial.error);
  const before = new Map(state.accounts.map((a) => [a.id, a.balanceCents]));
  const monthsLeft = ({ bills }: FinanceState) =>
    bills.reduce((sum, b) => sum + (b.remainingMonths ?? 0), 0);
  return {
    ok: true,
    value: {
      toAdd,
      skipped,
      changed,
      balances: trial.state.accounts.flatMap((a) => {
        const beforeCents = before.get(a.id) ?? 0;
        return a.balanceCents === beforeCents
          ? []
          : [{ accountId: a.id, beforeCents, afterCents: a.balanceCents }];
      }),
      installmentMonths: monthsLeft(state) - monthsLeft(trial.state),
    },
  };
}

/** Problems that show in a single row, without looking at the rest of the file. */
function checkCells(cells: Cells, signedCents: number | null): string[] {
  const found: string[] = [];
  if (!cells.transactionId.trim()) found.push("Transaction ID is blank.");
  const type = TYPES.find((t) => t === cells.type);
  if (!type) found.push(`"${cells.type}" is not an entry type.`);
  if (!isValidISODate(cells.date)) {
    found.push("Date must be a real day, written like 2026-12-24.");
  }
  if (cells.side !== "debit" && cells.side !== "credit") {
    found.push("Side must be debit or credit.");
  }

  if (signedCents === null) {
    found.push(
      `"${cells.amount}" is not an amount. Use digits and at most two decimals.`
    );
  } else if (signedCents === 0) {
    found.push("The amount is zero.");
  } else {
    const side = signedCents < 0 ? "debit" : "credit";
    if (side === "debit" && cells.side === "credit") {
      found.push("Side says credit, but the amount says debit.");
    } else if (side === "credit" && cells.side === "debit") {
      found.push("Side says debit, but the amount says credit.");
    } else if (side === "debit" && type === "income") {
      found.push(
        "This entry brings money in, so its amount cannot be negative."
      );
    } else if (side === "credit" && (type === "expense" || type === "bill_paid")) {
      found.push("This entry spends money, so its amount must be negative.");
    }
    if (type !== "adjustment" && Math.abs(signedCents) > MAX_AMOUNT_CENTS) {
      found.push("The amount is larger than this app can hold.");
    }
  }

  if (cells.billPeriod && !isValidISODate(cells.billPeriod)) {
    found.push("Bill due date must be blank or written like 2026-12-24.");
  }
  if (Boolean(cells.paydayRunId) !== Boolean(cells.paydayItemKey)) {
    found.push("Payday run ID and Payday item must both be filled or both blank.");
  }
  for (const key of FLAG_COLUMNS) {
    if (!["yes", "no", ""].includes(cells[key])) {
      found.push(`${COLUMNS[key]} must be yes or blank.`);
    }
  }
  if (Number.isNaN(Date.parse(cells.createdAt))) {
    found.push("Created at must be a date and time.");
  }
  return found;
}

/** Whether the rows that share a transaction id form one whole transaction. */
function checkSides(sides: Side[]): ImportProblem | null {
  const [first, second] = sides;
  const { type, transactionId } = first.cells;
  const isTransfer = sides.some((s) => s.cells.type === "transfer");
  if (sides.length > (isTransfer ? 2 : 1)) {
    const rows = sides.map((s) => s.row).join(", ");
    return {
      row: first.row,
      message: `Transaction ID ${transactionId} is on ${sides.length} rows (${rows}). ${
        isTransfer ? "A transfer has two." : "Only a transfer has two."
      }`,
    };
  }
  if (type !== "transfer") {
    return second ? mismatch(first, second) : null;
  }
  if (!second) {
    return {
      row: first.row,
      message:
        "This transfer has only one side. It needs a debit row and a credit row.",
    };
  }
  if (first.signedCents + second.signedCents !== 0) {
    return {
      row: first.row,
      message: `The two sides of this transfer do not cancel out: ${centsToInputValue(first.signedCents)} and ${centsToInputValue(second.signedCents)}.`,
    };
  }
  return mismatch(first, second);
}

function mismatch(first: Side, second: Side): ImportProblem | null {
  const key = COLUMN_KEYS.find(
    (k) => !SIDE_COLUMNS.includes(k) && first.cells[k] !== second.cells[k]
  );
  return key
    ? {
        row: second.row,
        message: `This is the other side of row ${first.row}, but its ${COLUMNS[key]} is different.`,
      }
    : null;
}

/** The account a row belongs to: by id, or by its label when only one has it. */
function findAccount(
  { cells, signedCents }: Side,
  accounts: Account[],
  labels: Map<string, string>
): OpResult<string> {
  const refuse = (error: string) => ({ ok: false as const, error });
  if (cells.accountId === EXTERNAL_ACCOUNT_ID) {
    return cells.type === "transfer" && signedCents < 0
      ? { ok: true, value: EXTERNAL_ACCOUNT_ID }
      : refuse(
          "Only the debit side of a transfer can be outside your accounts."
        );
  }
  let account = accounts.find((a) => a.id === cells.accountId);
  if (!account) {
    const named = accounts.filter(
      (a) => !a.isGroup && labels.get(a.id) === cells.account
    );
    if (named.length === 0) {
      return refuse(`No account here matches "${cells.account}".`);
    }
    if (named.length > 1) {
      return refuse(`More than one account is named "${cells.account}".`);
    }
    account = named[0];
  }
  const label = labels.get(account.id);
  if (account.isGroup) {
    return refuse(`"${label}" only groups its stashes and holds no money.`);
  }
  if (account.archived) {
    return refuse(
      `"${label}" is archived. Bring it back on the Dashboard first.`
    );
  }
  return { ok: true, value: account.id };
}

/** Blank cells become missing fields, the same form that storage.ts loads. */
function buildTransaction(
  sides: Side[],
  accountIdOf: (side: Side) => string
): Transaction {
  const type = sides[0].cells.type as TransactionType;
  const source = sides.find((s) => s.signedCents < 0) ?? sides[0];
  const target = sides.find((s) => s !== source);
  const { cells } = source;
  return {
    id: cells.transactionId,
    type,
    amountCents:
      type === "adjustment"
        ? source.signedCents
        : Math.abs(source.signedCents),
    date: cells.date,
    accountId: accountIdOf(source),
    ...(target ? { toAccountId: accountIdOf(target) } : {}),
    ...(cells.externalSourceLabel
      ? { externalSourceLabel: cells.externalSourceLabel }
      : {}),
    category: cells.category,
    note: cells.note,
    cutoffId: cells.cutoffId || null,
    ...(cells.billId ? { billId: cells.billId } : {}),
    ...(cells.billPeriod ? { billPeriod: cells.billPeriod } : {}),
    ...(cells.installmentDecremented === "yes"
      ? { installmentDecremented: true }
      : {}),
    ...(cells.paydayRunId
      ? {
          paydayRunId: cells.paydayRunId,
          paydayItemKey: cells.paydayItemKey,
          ...(cells.paidSeparately === "yes" ? { paidSeparately: true } : {}),
        }
      : {}),
    createdAt: cells.createdAt,
  };
}
