import { expect, expectNoSidewaysScroll, filledState, openView, savedState, seed, test, undo } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await seed(page, filledState());
  await openView(page, "router");
});

test("splits a payout in order and commits it once", async ({ page }) => {
  await expect(page.getByRole("button", { name: "1st Cutoff (Day 1)" })).toBeVisible();
  await page.getByRole("button", { name: "1st Cutoff (Day 1)" }).click();
  await page.getByLabel("Net payout (₱)").fill("25,403.86");

  // 3,000 + 2,500 + bills 8,699 + 6,000 leaves 5,204.86 for the last rule.
  const steps = page.locator("ol > li");
  await expect(steps).toHaveCount(5);
  const expected = [
    ["MariBank · Emergency Fund", "₱3,000.00"],
    ["GoTyme Bank · Tuition", "₱2,500.00"],
    ["GoTyme Bank · Bills", "₱8,699.00"],
    ["UnionBank · Daily Expenses", "₱6,000.00"],
    ["GoTyme Bank · Travel / Luho Etc", "₱5,204.86"],
  ];
  for (const [i, [name, amount]] of expected.entries()) {
    await expect(steps.nth(i)).toContainText(name);
    await expect(steps.nth(i)).toContainText(amount);
  }
  await expectNoSidewaysScroll(page);

  const before = await savedState(page);
  await page.getByRole("button", { name: "Commit to Ledger" }).click();
  await expect(page.getByText("6 of 8 done")).toBeVisible();
  const after = await savedState(page);
  const total = (s: typeof before) => s.accounts.reduce((sum, a) => sum + a.balanceCents, 0);
  expect(total(after) - total(before)).toBe(2_540_386);
  expect(after.transactions).toHaveLength(6);

  await undo(page);
  await expect(page.getByLabel("Net payout (₱)")).toBeVisible();
  const undone = await savedState(page);
  expect(undone.accounts).toEqual(before.accounts);
  expect(undone.transactions).toEqual([]);
});

test("keeps a checklist across views and reloads, and warns on a repeat", async ({ page }) => {
  await page.getByRole("button", { name: "1st Cutoff (Day 1)" }).click();
  await page.getByLabel("Net payout (₱)").fill("25403.86");
  await page.getByRole("button", { name: "Go Step by Step" }).click();
  await expect(page.getByText("0 of 8 done")).toBeVisible();

  // A transfer brings in the payout it spends.
  await page.getByRole("button", { name: /MariBank · Emergency Fund/ }).click();
  await expect(page.getByText("2 of 8 done")).toBeVisible();
  await openView(page, "dashboard");
  await page.reload();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("2 of 8 done")).toBeVisible();

  // Taking the payout back alone would leave the transfer without money.
  await page.getByRole("button", { name: /Credit Payroll Landing/ }).click();
  await expect(page.getByText(/Undo the transfers first/)).toBeVisible();

  await page.getByRole("button", { name: "Confirm all" }).click();
  await expect(page.getByText("6 of 8 done")).toBeVisible();
  await page.getByRole("button", { name: /^Rent/ }).click();
  await expect(page.getByText("7 of 8 done")).toBeVisible();

  await page.getByRole("button", { name: "Finish Payday" }).click();
  await expect(page.getByRole("heading", { name: "Past paydays" })).toBeVisible();
  await page.getByRole("button", { name: "1st Cutoff (Day 1)" }).click();
  await page.getByLabel("Net payout (₱)").fill("100");
  await expect(page.getByText(/You already logged a 1st Cutoff payout/)).toBeVisible();
});

test("a bill paid from Bills is ticked on the open checklist", async ({ page }) => {
  await page.getByRole("button", { name: "1st Cutoff (Day 1)" }).click();
  await page.getByLabel("Net payout (₱)").fill("25403.86");
  await page.getByRole("button", { name: "Commit to Ledger" }).click();
  await expect(page.getByText("6 of 8 done")).toBeVisible();

  await openView(page, "bills");
  await page.getByRole("button", { name: "Pay Rent" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record Payment" }).click();
  await openView(page, "router");
  await expect(page.getByText("7 of 8 done")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Rent/ })).toHaveAttribute("aria-pressed", "true");
});

test("says when a payout cannot cover the bills", async ({ page }) => {
  await page.getByRole("button", { name: "1st Cutoff (Day 1)" }).click();
  await page.getByLabel("Net payout (₱)").fill("6000");
  await expect(
    page.getByText("This payout leaves ₱8,199.00 of 1st Cutoff bills unfunded.")
  ).toBeVisible();
});

test("reads the payout from a pasted email", async ({ page }) => {
  await page.getByLabel("Or paste your payroll email").fill("Hi! You received PHP 21,250.75 today.");
  await page.getByRole("button", { name: "Find Amount" }).click();
  await expect(page.getByLabel("Net payout (₱)")).toHaveValue("21250.75");
  await page.getByLabel("Or paste your payroll email").fill("Nothing to see here");
  await page.getByRole("button", { name: "Find Amount" }).click();
  await expect(page.getByText(/No valid payout amount/)).toBeVisible();
});

test("a finished payday can be reopened", async ({ page }) => {
  await page.getByRole("button", { name: "1st Cutoff (Day 1)" }).click();
  await page.getByLabel("Net payout (₱)").fill("25403.86");
  await page.getByRole("button", { name: "Commit to Ledger" }).click();
  await page.getByRole("button", { name: "Finish Payday" }).click();
  await expect(page.getByRole("heading", { name: "Past paydays" })).toBeVisible();
  await undo(page);
  await expect(page.getByText("6 of 8 done")).toBeVisible();

  await page.getByRole("button", { name: "Finish Payday" }).click();
  await page.getByRole("button", { name: /^Reopen 1st Cutoff/ }).click();
  await expect(page.getByText("6 of 8 done")).toBeVisible();
  expect((await savedState(page)).transactions).toHaveLength(6);
});
