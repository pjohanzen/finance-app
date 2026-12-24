import { expect, expectNoSidewaysScroll, filledState, openView, savedState, section, seed, test, undo } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await seed(page, filledState());
  await openView(page, "bills");
});

test("totals follow the cutoff, the switch, and leave annual renewals out", async ({ page }) => {
  const first = section(page, "1st Cutoff");
  await expect(first).toContainText("₱8,699.00 a month");
  await expect(section(page, "16th Cutoff")).toContainText("₱999.00 a month");

  await page.getByRole("switch", { name: "Internet is active" }).click();
  await expect(first).toContainText("₱7,000.00 a month");
  await expect(first).toContainText("Paused");
  await expect(page.getByRole("button", { name: "Pay Internet" })).toBeDisabled();

  await page.getByRole("button", { name: "Add Bill" }).click();
  const sheet = page.getByRole("dialog", { name: "Add bill" });
  await sheet.getByRole("button", { name: "Annual" }).click();
  await sheet.getByRole("button", { name: "Add Bill" }).click();
  await expect(sheet.getByText("Enter a name.")).toBeVisible();
  await expect(sheet.getByText("Choose a month.")).toBeVisible();
  await sheet.getByLabel("Name").fill("Domain renewal");
  await sheet.getByLabel("Amount (₱)").fill("1,200");
  await sheet.getByLabel("Renews in").selectOption({ label: "January" });
  await sheet.getByLabel("Day", { exact: true }).fill("10");
  await sheet.getByRole("button", { name: "Add Bill" }).click();
  await expect(sheet).toHaveCount(0);

  await expect(section(page, "Annual renewals")).toContainText("₱1,200.00 a year");
  await expect(section(page, "Annual renewals")).toContainText("Due Jan 10");
  await expect(first).toContainText("₱7,000.00 a month");
  await expectNoSidewaysScroll(page);
});

test("records a payment, moves the due date, and undoes both", async ({ page }) => {
  const first = section(page, "1st Cutoff");
  await expect(first).toContainText("in 8 days");
  await page.getByRole("button", { name: "Pay Rent" }).click();
  const sheet = page.getByRole("dialog", { name: "Pay Rent" });
  await expect(sheet.getByText(/so this overdraws it/)).toBeVisible();
  await sheet.getByLabel("From").selectOption({ label: "MariBank · Emergency Fund" });
  await sheet.getByRole("button", { name: "Record Payment" }).click();
  await expect(first).toContainText("Due Feb 1, 2027");
  expect((await savedState(page)).transactions).toHaveLength(1);

  await undo(page);
  await expect(first).not.toContainText("Feb 1");
  expect((await savedState(page)).transactions).toHaveLength(0);
});

test("deletes a bill and brings it back", async ({ page }) => {
  await page.getByRole("button", { name: "Edit Phone" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(section(page, "16th Cutoff")).toContainText("No bills on this cutoff yet.");
  await undo(page);
  await expect(section(page, "16th Cutoff")).toContainText("Phone");
});

test("rules can be moved, switched off, and edited", async ({ page }) => {
  await page.getByRole("button", { name: "Pay Dates & Rules" }).click();
  const rules = page.locator("ol > li");
  await expect(rules.nth(0)).toContainText("Emergency Fund");
  await page.getByRole("button", { name: "Move GoTyme Bank · Tuition up" }).click();
  await expect(rules.nth(0)).toContainText("Tuition");
  // The leftover rule always runs last, so nothing can move past it.
  await expect(
    page.getByRole("button", { name: "Move UnionBank · Daily Expenses down" })
  ).toBeDisabled();

  await page.getByRole("button", { name: "Edit rule for GoTyme Bank · Tuition" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit rule" });
  await sheet.getByLabel("How much").selectOption({ label: "A share of the whole payout" });
  await sheet.getByLabel("Percentage").fill("12.345");
  await sheet.getByRole("button", { name: "Save Changes" }).click();
  await expect(sheet.getByText("Enter a percentage with up to 2 decimals.")).toBeVisible();
  await sheet.getByLabel("Percentage").fill("12.5");
  await sheet.getByRole("button", { name: "Save Changes" }).click();
  await expect(rules.nth(0)).toContainText("12.5% of the payout");
  await expectNoSidewaysScroll(page);
});

test("deleting a pay date says what it affects and keeps the bills", async ({ page }) => {
  await page.getByRole("button", { name: "Pay Dates & Rules" }).click();
  await page.getByRole("button", { name: "Edit 1st Cutoff" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit pay date" });
  await sheet.getByRole("button", { name: "Delete" }).click();
  await expect(sheet.getByText(/2 bills will be unassigned/)).toBeVisible();
  await sheet.getByRole("button", { name: "Yes, Delete" }).click();
  await page.getByRole("button", { name: "Bills", exact: true }).click();
  await expect(section(page, "Unassigned")).toContainText("Rent");
});

test("builds the email script from the current rules", async ({ page }) => {
  await page.getByRole("button", { name: "Email Script" }).click();
  await page.getByLabel("Gmail search for your payroll email").fill("subject:payslip");
  await expect(page.locator("pre")).toContainText("subject:payslip");
  await expect(page.locator("pre")).toContainText("Rent");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("payday-router.gs");
});

test("skips a due date that was settled outside the app", async ({ page }) => {
  const first = section(page, "1st Cutoff");
  await page.getByRole("button", { name: "Pay Rent" }).click();
  const sheet = page.getByRole("dialog", { name: "Pay Rent" });
  await sheet.getByRole("button", { name: "Skip this due date" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(first).toContainText("Due Feb 1, 2027");
  const saved = await savedState(page);
  expect(saved.transactions).toEqual([]);

  await undo(page);
  await expect(first).not.toContainText("Feb 1");
});
