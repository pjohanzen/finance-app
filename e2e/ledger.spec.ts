import { readFile } from "node:fs/promises";
import { Page } from "@playwright/test";
import { addTransactions, TransactionInput } from "@/lib/stateOps";
import { validateAndMigrateState } from "@/lib/storage";
import { FinanceState } from "@/types/finance";
import { accountWith, expect, expectNoSidewaysScroll, filledState, openView, savedState, seed, test, undo } from "./fixtures";

/** One expense, one income, and one transfer on top of the filled workspace. */
function ledgerState(): FinanceState {
  const state = filledState();
  const daily = accountWith(state, "daily_expense").id;
  const entry = (input: Partial<TransactionInput>): TransactionInput => ({
    type: "expense",
    amountCents: 0,
    date: "2026-12-20",
    accountId: daily,
    category: "Other",
    note: "",
    cutoffId: null,
    ...input,
  });
  const result = addTransactions(state, [
    entry({ amountCents: 25_000, date: "2026-12-23", category: "Food", note: "Groceries, \"big\" run" }),
    entry({ type: "income", amountCents: 1_000_000, accountId: accountWith(state, "bills").id, category: "Payout", note: "Side job" }),
    entry({ type: "transfer", amountCents: 50_000, toAccountId: accountWith(state, "discretionary").id, category: "Transfer" }),
  ]);
  if (!result.ok) throw new Error(result.error);
  return validateAndMigrateState(result.state);
}

const row = (page: Page, text: string | RegExp) =>
  page.locator("main li").filter({ hasText: text });

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true });

async function exportCsv(page: Page, button: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button }).click(),
  ]);
  return {
    name: download.suggestedFilename(),
    buffer: await readFile(await download.path()),
  };
}

test.describe("quick log", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page, filledState());
    await openView(page, "ledger");
  });

  test("a double click logs an expense once, and Undo takes it back", async ({ page }) => {
    await expect(page.getByText("No entries yet")).toBeVisible();
    await page.getByRole("button", { name: "Log Expense" }).click();
    const sheet = page.getByRole("dialog", { name: "Log an entry" });
    await sheet.getByRole("button", { name: /^(Log|Record)/ }).click();
    await expect(sheet.getByText("Enter an amount greater than 0.")).toBeVisible();

    await sheet.getByLabel("Amount (₱)").fill("150.50");
    await sheet.getByLabel("Note").fill("Lunch");
    await sheet.getByRole("button", { name: /^(Log|Record)/ }).dblclick();
    await expect(sheet).toHaveCount(0);
    await expect(heading(page, "Today")).toBeVisible();
    await expect(row(page, "Lunch")).toHaveCount(1);
    let saved = await savedState(page);
    expect(saved.transactions).toHaveLength(1);
    expect(accountWith(saved, "daily_expense").balanceCents).toBe(640_000 - 15_050);

    await undo(page);
    await expect(page.getByText("No entries yet")).toBeVisible();
    saved = await savedState(page);
    expect(accountWith(saved, "daily_expense").balanceCents).toBe(640_000);
  });

  test("pressing Enter twice logs a transfer once and moves both balances", async ({ page }) => {
    await page.getByRole("button", { name: "Transfer", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Log an entry" });
    await sheet.getByLabel("From").selectOption({ label: "UnionBank · Daily Expenses" });
    await sheet.getByLabel("To", { exact: true }).selectOption({ label: "GoTyme Bank · Bills" });
    await sheet.getByLabel("Amount (₱)").fill("1,000");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(row(page, /Daily Expenses → GoTyme Bank · Bills/)).toHaveCount(1);
    const saved = await savedState(page);
    expect(saved.transactions).toHaveLength(1);
    expect(accountWith(saved, "daily_expense").balanceCents).toBe(540_000);
    expect(accountWith(saved, "bills").balanceCents).toBe(350_000);
  });

  test("changing the type keeps what was typed, and the cutoff follows the date", async ({ page }) => {
    await page.getByRole("button", { name: "Log Expense" }).click();
    const sheet = page.getByRole("dialog", { name: "Log an entry" });
    await sheet.getByLabel("Amount (₱)").fill("1,250");
    await sheet.getByLabel("Note").fill("Refund");
    await sheet.getByLabel("Date").fill("2026-12-02");
    await sheet.getByRole("button", { name: "Income", exact: true }).click();
    await expect(sheet.getByLabel("Amount (₱)")).toHaveValue("1,250");
    await expect(sheet.getByLabel("Category")).toHaveValue("Income");
    await sheet.getByRole("button", { name: "Record Income" }).click();
    await expect(row(page, "Refund")).toContainText("+₱1,250.00");
    const saved = await savedState(page);
    const first = saved.paySchedule.cutoffs.find((c) => c.dayOfMonth === 1)!;
    expect(saved.transactions[0].cutoffId).toBe(first.id);

    // Opened again right away, it starts empty.
    await page.getByRole("button", { name: "Log Expense" }).click();
    await sheet.getByLabel("Amount (₱)").fill("99");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Log Expense" }).click();
    await expect(sheet.getByLabel("Amount (₱)")).toHaveValue("");
  });

  test("a transfer starts between two accounts and never saves a hidden category", async ({ page }) => {
    await page.getByRole("button", { name: "Log Expense" }).click();
    const sheet = page.getByRole("dialog", { name: "Log an entry" });
    await sheet.getByLabel("Amount (₱)").fill("500");
    await sheet.getByLabel("Category").fill("Groceries");
    for (const { id } of (await savedState(page)).accounts.filter((a) => !a.isGroup)) {
      await sheet.getByRole("button", { name: "Expense", exact: true }).click();
      await sheet.getByLabel("Account").selectOption(id);
      await sheet.getByRole("button", { name: "Transfer", exact: true }).click();
      await expect(sheet.getByLabel("From")).toHaveValue(id);
      await expect(sheet.getByLabel("To", { exact: true })).not.toHaveValue(id);
    }
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Log Expense" }).click();
    await sheet.getByLabel("Amount (₱)").fill("500");
    await sheet.getByLabel("Category").fill("Groceries");
    await sheet.getByRole("button", { name: "Transfer", exact: true }).click();
    await sheet.getByLabel("Amount (₱)").press("Enter");
    await expect(sheet).toHaveCount(0);
    const [entry] = (await savedState(page)).transactions;
    expect(entry).toMatchObject({ type: "transfer", category: "Transfer" });
  });

  test("clicking Undo twice undoes once and reports nothing", async ({ page }) => {
    await page.getByRole("button", { name: "Log Expense" }).click();
    const sheet = page.getByRole("dialog", { name: "Log an entry" });
    await sheet.getByLabel("Amount (₱)").fill("500");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Undo" }).evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });
    await expect(page.locator("[data-toast] button")).toHaveCount(0);
    expect((await savedState(page)).transactions).toEqual([]);
  });

  test("warns before an expense overdraws an account", async ({ page }) => {
    await page.getByRole("button", { name: "Log Expense" }).click();
    const sheet = page.getByRole("dialog", { name: "Log an entry" });
    await sheet.getByLabel("Amount (₱)").fill("7,000");
    await expect(sheet.getByText("This takes Daily Expenses to -₱600.00.")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Record Anyway" })).toBeVisible();
  });
});

test.describe("with entries", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page, ledgerState());
    await openView(page, "ledger");
  });

  test("search and filters narrow the list and its totals", async ({ page }) => {
    await expect(heading(page, "3 entries")).toBeVisible();
    await page.getByLabel("Search").fill("luho");
    await expect(heading(page, "1 entry")).toBeVisible();
    await expect(row(page, /→ GoTyme Bank · Travel \/ Luho Etc/)).toBeVisible();

    await page.getByLabel("Search").fill("nothing like this");
    await expect(page.getByText("No entries match")).toBeVisible();
    await page.getByRole("button", { name: "Clear Filters" }).last().click();
    await expect(heading(page, "3 entries")).toBeVisible();

    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("Type").selectOption({ label: "Income" });
    await expect(page.getByRole("status").filter({ hasText: "1 filter on" })).toContainText("Income");
    await expect(row(page, "Side job")).toContainText("+₱10,000.00");
    await page.getByLabel("Type").selectOption({ label: "All types" });

    // A transfer reads as money in or out once one account is chosen.
    await page.getByLabel("Account").selectOption({ label: "GoTyme Bank · Travel / Luho Etc" });
    await expect(row(page, /Luho Etc/)).toContainText("+₱500.00");
    await expectNoSidewaysScroll(page);

    await page.getByLabel("Account").selectOption({ label: "All accounts" });
    await page.getByLabel("From").fill("2026-12-22");
    await expect(heading(page, "1 entry")).toBeVisible();
    await page.getByLabel("To", { exact: true }).fill("2026-12-01");
    await expect(page.getByText("This is before the From date.")).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test("edits an entry, and deleting one with Undo restores it exactly", async ({ page }) => {
    const before = await savedState(page);
    const transfer = row(page, /→ GoTyme Bank · Travel \/ Luho Etc/);
    await transfer.getByRole("button", { expanded: false }).click();
    await expect(transfer).toContainText("Debit");
    await expect(transfer).toContainText("Credit");
    await expect(transfer).toContainText("−₱500.00");
    await expectNoSidewaysScroll(page);

    await transfer.getByRole("button", { name: "Edit entry of ₱500.00" }).click();
    const sheet = page.getByRole("dialog", { name: "Edit entry" });
    await sheet.getByLabel("Amount (₱)").fill("0");
    await sheet.getByRole("button", { name: "Save Changes" }).click();
    await expect(sheet.getByRole("alert").first()).toBeVisible();
    await sheet.getByLabel("Amount (₱)").fill("750");
    await sheet.getByRole("button", { name: "Save Changes" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(transfer).toContainText("−₱750.00");
    const edited = await savedState(page);
    expect(accountWith(edited, "daily_expense").balanceCents).toBe(accountWith(before, "daily_expense").balanceCents - 25_000);
    expect(accountWith(edited, "discretionary").balanceCents).toBe(accountWith(before, "discretionary").balanceCents + 25_000);
    await undo(page);
    await expect(transfer).toContainText("−₱500.00");

    await transfer.getByRole("button", { name: "Delete entry of ₱500.00" }).click();
    await expect(heading(page, "2 entries")).toBeVisible();
    await undo(page);
    await expect(heading(page, "3 entries")).toBeVisible();
    const after = await savedState(page);
    expect(after.accounts.map((a) => a.balanceCents)).toEqual(before.accounts.map((a) => a.balanceCents));
    expect(after.transactions.map((t) => t.id).sort()).toEqual(before.transactions.map((t) => t.id).sort());
  });

  test("warns live before an edit overdraws an account, and saves only through Save Anyway", async ({ page }) => {
    const groceries = row(page, 'Groceries, "big" run');
    await groceries.getByRole("button", { expanded: false }).click();
    await groceries.getByRole("button", { name: "Edit entry of ₱250.00" }).click();
    const sheet = page.getByRole("dialog", { name: "Edit entry" });
    await expect(sheet.getByRole("button", { name: "Save Changes" })).toBeVisible();

    // Daily Expenses holds ₱5,650.00, so a ₱6,000.00 expense takes it to -₱100.00.
    await sheet.getByLabel("Amount (₱)").fill("6,000");
    await expect(
      sheet.getByText("This takes UnionBank · Daily Expenses to -₱100.00.")
    ).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Save Anyway" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Save Changes" })).toHaveCount(0);

    // Lowering the amount clears the warning before anything is saved.
    await sheet.getByLabel("Amount (₱)").fill("100");
    await expect(sheet.getByRole("button", { name: "Save Anyway" })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Save Changes" })).toBeVisible();

    await sheet.getByLabel("Amount (₱)").fill("6,000");
    await sheet.getByRole("button", { name: "Save Anyway" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(groceries).toContainText("−₱6,000.00");
    const after = await savedState(page);
    expect(accountWith(after, "daily_expense").balanceCents).toBe(-10_000);
    expect(after.transactions.find((t) => t.category === "Food")?.amountCents).toBe(600_000);
  });

  test("an exported file brings back only what is missing", async ({ page }) => {
    const before = await savedState(page);
    const file = await exportCsv(page, "Export All");
    expect(file.name).toBe("payday-router-ledger-2026-12-24.csv");

    const groceries = row(page, "Groceries");
    await groceries.getByRole("button", { expanded: false }).click();
    await groceries.getByRole("button", { name: "Delete entry of ₱250.00" }).click();
    await expect(heading(page, "2 entries")).toBeVisible();

    await page.getByRole("button", { name: "Import CSV" }).click();
    const sheet = page.getByRole("dialog", { name: "Import entries" });
    const upload = { name: file.name, mimeType: "text/csv", buffer: file.buffer };
    await sheet.getByLabel("CSV file").setInputFiles(upload);
    await expect(sheet).toContainText("Entries to add1");
    await expect(sheet).toContainText("skipped2");
    // 6,400 less the 500 transfer, then less the 250 being brought back.
    await expect(sheet).toContainText("₱5,900.00 → ₱5,650.00");
    await expectNoSidewaysScroll(page);
    await sheet.getByRole("button", { name: "Add 1 Entry" }).dblclick();
    await expect(sheet).toHaveCount(0);

    await expect(heading(page, "3 entries")).toBeVisible();
    await expect(row(page, "Groceries, \"big\" run")).toBeVisible();
    const after = await savedState(page);
    expect(after.accounts.map((a) => a.balanceCents)).toEqual(before.accounts.map((a) => a.balanceCents));

    await page.getByRole("button", { name: "Import CSV" }).click();
    await sheet.getByLabel("CSV file").setInputFiles(upload);
    await expect(sheet.getByText(/already in your ledger. There is nothing to/)).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Add/ })).toHaveCount(0);
  });

  test("exports only what the filters show, and refuses a file it cannot trust", async ({ page }) => {
    await page.getByLabel("Search").fill("side job");
    await expect(heading(page, "1 entry")).toBeVisible();
    const file = await exportCsv(page, "Export Filtered");
    expect(file.name).toBe("payday-router-ledger-filtered-2026-12-24.csv");
    const text = file.buffer.toString("utf8");
    expect(text).toContain("Side job");
    expect(text).not.toContain("Groceries");
    expect(text.trim().split(/\r?\n/)).toHaveLength(2);

    const before = await savedState(page);
    await page.getByRole("button", { name: "Import CSV" }).click();
    const sheet = page.getByRole("dialog", { name: "Import entries" });
    await sheet.getByLabel("CSV file").setInputFiles({
      name: "other.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Date,What\n2026-12-01,Coffee\n"),
    });
    await expect(sheet.getByText(/Nothing was imported/)).toBeVisible();

    // One bad row stops the whole file.
    const broken = text.replace("2026-12-20", "2026-13-45");
    await sheet.getByLabel("CSV file").setInputFiles({
      name: "broken.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(broken),
    });
    await expect(sheet.getByText("Row 2:")).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Add/ })).toHaveCount(0);
    expect(await savedState(page)).toEqual(before);
  });
});
