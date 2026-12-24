import { readFile } from "node:fs/promises";
import { UNREADABLE_KEY } from "@/lib/storage";
import { expect, filledState, openView, savedState, section, seed, test, undo } from "./fixtures";

async function openSettings(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: /^(Open settings|Settings & Backup)$/ }).first().click();
  return page.getByRole("dialog", { name: "Settings & Backup" });
}

test("a downloaded backup restores the same data", async ({ page }) => {
  await seed(page, filledState());
  await openView(page, "dashboard");
  const before = await savedState(page);
  const sheet = await openSettings(page);

  const waiting = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Download Backup" }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("payday-router-backup-2026-12-24.json");
  const file = await download.path();

  await sheet.getByRole("button", { name: "Erase", exact: true }).click();
  await sheet.getByRole("button", { name: "Yes, Erase" }).click();
  await expect(page.getByRole("button", { name: /Use the 3-bank layout/ })).toBeVisible();

  await sheet.getByLabel("Backup file").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: await readFile(file),
  });
  await expect(sheet.getByText(/Backup restored\. It replaced/)).toBeVisible();
  expect(await savedState(page)).toEqual(before);
});

test("erasing can be undone, and a bad backup changes nothing", async ({ page }) => {
  await seed(page, filledState());
  await openView(page, "dashboard");
  const before = await savedState(page);
  const sheet = await openSettings(page);

  await sheet.getByLabel("Or paste a backup").fill('{"accounts": 5}');
  await sheet.getByRole("button", { name: "Restore Pasted Text" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  expect(await savedState(page)).toEqual(before);

  await sheet.getByRole("button", { name: "Erase", exact: true }).click();
  await sheet.getByLabel("Minimum per day (₱)").fill("350");
  await sheet.getByRole("button", { name: "Yes, Erase" }).click();
  // Nothing typed before the erase stays in a field, where it could be saved again.
  await expect(sheet.getByLabel("Minimum per day (₱)")).toHaveValue("");
  await undo(page);
  await expect.poll(() => savedState(page)).toEqual(before);
});

test("preferences are checked, saved, and loaded back", async ({ page }) => {
  await seed(page, filledState());
  await openView(page, "dashboard");
  const sheet = await openSettings(page);
  await sheet.getByLabel("Number format").fill("not a locale");
  await sheet.getByLabel(/Payroll email pattern/).fill("paid [0-9]+");
  await sheet.getByRole("button", { name: "Save Preferences" }).click();
  await expect(sheet.getByText("Enter a locale code, such as en-PH.")).toBeVisible();
  await expect(sheet.getByText(/Put the amount in parentheses/)).toBeVisible();

  await sheet.getByLabel("Number format").fill("en-PH");
  await sheet.getByLabel(/Payroll email pattern/).fill("");
  await sheet.getByLabel("Minimum per day (₱)").fill("350");
  await sheet.getByRole("button", { name: "Save Preferences" }).click();
  await expect(sheet.getByText("Preferences saved")).toBeVisible();

  await page.reload();
  await openSettings(page);
  await expect(sheet.getByLabel("Minimum per day (₱)")).toHaveValue("350.00");
});

test("unreadable data is set aside, not overwritten", async ({ page }) => {
  const broken = '{"accounts": [{"name": "Half a sa';
  await seed(page, broken);
  await openView(page, "dashboard");
  await expect(page.getByText(/Your saved data could not be read/)).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), UNREADABLE_KEY)
  ).toBe(broken);

  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download It" }).click();
  expect(await readFile(await (await waiting).path(), "utf8")).toBe(broken);

  await page.reload();
  const sheet = await openSettings(page);
  await expect(sheet.getByText("Data that could not be read")).toBeVisible();
});

test("data saved by version 1 is upgraded with every balance intact", async ({ page }) => {
  await seed(page, {
    schemaVersion: 1,
    accounts: [
      { id: "bank", name: "Old Bank", parentId: null, role: "payroll_source", balanceCents: 120_050, archived: false, createdAt: "2026-11-01T00:00:00.000Z" },
      { id: "daily", name: "Daily", parentId: "bank", role: "daily_expense", balanceCents: 99_999, archived: false, createdAt: "2026-11-01T00:00:00.000Z" },
    ],
    paySchedule: { cutoffs: [{ id: "c1", label: "1st", dayOfMonth: 1 }], delayBufferDays: 1 },
    allocationRules: [{ id: "r1", cutoffId: "all", targetAccountId: "daily", mode: "remainder", enabled: true }],
    bills: [{ id: "b1", name: "Water", amountCents: 45_000, cutoffId: "c1", isInstallment: false, remainingMonths: null, active: true }],
    transactions: [
      { id: "t1", type: "expense", amountCents: 12_345, date: "2026-12-20", accountId: "daily", category: "Food", note: "Dinner", createdAt: "2026-12-20T10:00:00.000Z" },
    ],
    plannedPurchases: [{ id: "p1", name: "Shoes", amountCents: 300_000, status: "PLANNED", createdAt: "2026-12-01T00:00:00.000Z" }],
    pendingInflows: [{ id: "i1", source: "Client", amountCents: 1_000_000, status: "WAITING ON EXTERNAL PARTY", createdAt: "2026-12-01T00:00:00.000Z" }],
    settings: { currencySymbol: "₱", locale: "en-PH", minDailyPaceCents: 0, emailRegexPattern: "", theme: "light", gasEmailKeywords: "", gasRecipientEmail: "" },
  });
  await openView(page, "dashboard");
  await expect(section(page, "Total active cash")).toContainText("₱2,200.49");
  await expect(page.getByText("₱10,000.00 on the way")).toBeVisible();
  await expect(section(page, "Recent activity")).toContainText("Dinner");
  const saved = await savedState(page);
  expect(saved.schemaVersion).toBe(2);
  expect(saved.accounts.map((a) => a.balanceCents)).toEqual([120_050, 99_999]);
});

test("a change in one tab shows up in another", async ({ page, context }) => {
  await seed(page, filledState());
  await openView(page, "dashboard");
  const other = await context.newPage();
  await other.goto("/#dashboard");
  await expect(section(other, "Total active cash")).toContainText("₱72,600.00");

  await page.getByRole("button", { name: "Expense", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Log an entry" });
  await sheet.getByLabel("Amount (₱)").fill("100");
  await sheet.getByRole("button", { name: "Record Expense" }).click();
  await expect(section(other, "Total active cash")).toContainText("₱72,500.00");
});
