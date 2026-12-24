import { expect, expectNoSidewaysScroll, openView, savedState, section, test, undo } from "./fixtures";

test("sets up the 3-bank layout from typed amounts only", async ({ page }) => {
  await openView(page, "dashboard");
  await page.getByRole("button", { name: /Use the 3-bank layout/ }).click();
  const sheet = page.getByRole("dialog", { name: "3-bank layout" });

  await sheet.getByRole("button", { name: "Create Accounts" }).click();
  await expect(sheet.getByText("Choose where your pay arrives.")).toBeVisible();

  const balances = sheet.getByRole("group", { name: "MariBank" });
  await balances.getByLabel("Emergency Fund (₱)").fill("50,000");
  await balances.getByLabel("Emergency Fund floor (₱)").fill("60000");
  await sheet
    .getByRole("group", { name: "UnionBank" })
    .getByLabel("Daily Expenses (₱)")
    .fill("₱6,400.50");
  await sheet.getByLabel("Account", { exact: true }).selectOption({ label: "UnionBank · Daily Expenses" });
  await expectNoSidewaysScroll(page);
  await sheet.getByRole("button", { name: "Create Accounts" }).click();
  await expect(sheet).toHaveCount(0);

  await expect(section(page, "Total active cash")).toContainText("₱56,400.50");
  await expect(page.getByText("MariBank · Emergency Fund is ₱10,000.00 below its ₱60,000.00 floor.")).toBeVisible();
  // 8 days to Jan 1 plus 1 spare day: 6,400.50 / 9 = 711.16 rounded down.
  await expect(section(page, "You can spend per day")).toContainText("₱711.16");
  await expect(page.getByText(/in 8 days/).first()).toBeVisible();

  await page.reload();
  await expect(section(page, "Total active cash")).toContainText("₱56,400.50");
});

test("builds a setup by hand", async ({ page }) => {
  await openView(page, "dashboard");
  await page.getByRole("button", { name: /Build your own/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Add Account" }).click();
  await expect(sheet.getByText("Enter a name.")).toBeVisible();

  await sheet.getByLabel("Name").fill("Wallet");
  await sheet.getByLabel("Balance today (₱)").fill("1000");
  await sheet.getByRole("button", { name: "Add Account" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(section(page, "Total active cash")).toContainText("₱1,000.00");

  await page.getByRole("button", { name: "Set Pay Dates" }).click();
  await page.getByRole("button", { name: "Use 1st and 16th" }).click();
  await expect(page.getByText("16th Cutoff")).toBeVisible();
});

test("a balance changes only through a logged correction", async ({ page }) => {
  await openView(page, "dashboard");
  await page.getByRole("button", { name: /Build your own/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Wallet");
  await sheet.getByLabel("Balance today (₱)").fill("1000");
  await sheet.getByRole("button", { name: "Add Account" }).click();

  await page.getByRole("button", { name: /^Wallet/ }).click();
  await sheet.getByLabel("What your bank shows (₱)").fill("925.75");
  await expect(sheet.getByText("Logs a correction of −₱74.25.")).toBeVisible();
  await sheet.getByRole("button", { name: "Reconcile" }).click();
  await expect(section(page, "Total active cash")).toContainText("₱925.75");

  await sheet.getByRole("button", { name: "Archive" }).click();
  await expect(sheet.getByText(/remaining balance to zero first/)).toBeVisible();
  await sheet.getByRole("button", { name: "Delete" }).click();
  await sheet.getByRole("button", { name: "Delete Account" }).click();
  await expect(sheet.getByText(/Archive it instead/)).toBeVisible();

  await undo(page);
  await expect(section(page, "Total active cash")).toContainText("₱1,000.00");
  expect((await savedState(page)).transactions).toEqual([]);
});
