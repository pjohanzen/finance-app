import { accountWith, expect, expectNoSidewaysScroll, filledState, openView, savedState, section, seed, test, undo } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await seed(page, filledState());
  await openView(page, "planned");
});

test("the checker weighs a price against wants, daily money, and the minimum", async ({ page }) => {
  // Wants hold 4,200 and daily money 6,400, for the 9 days up to the 1st.
  const checker = section(page, "Can I buy it?");
  await checker.getByLabel("Price (₱)").fill("4,000");
  await expect(checker.getByRole("status")).toContainText("Affordable");
  await checker.getByLabel("Price (₱)").fill("5,000");
  await expect(checker.getByRole("status")).toContainText("Uses daily money");
  await expect(checker.getByRole("status")).toContainText(
    "Takes ₱800.00 from daily money, leaving ₱622.22 a day."
  );
  await checker.getByLabel("Minimum per day (₱)").fill("650");
  await expect(checker.getByRole("status")).toContainText("Hold");
  await checker.getByLabel("Price (₱)").fill("20,000");
  await expect(checker.getByRole("status")).toContainText("Not enough");
  await expect(checker.getByRole("status")).toContainText(
    "Costs ₱9,400.00 more than your wants and daily money."
  );
  await expectNoSidewaysScroll(page);

  await page.reload();
  await expect(checker.getByLabel("Minimum per day (₱)")).toHaveValue("650.00");
});

test("plans an item, buys it from two accounts, and undoes the purchase", async ({ page }) => {
  const before = await savedState(page);
  await page.getByRole("button", { name: "Add Item" }).click();
  const add = page.getByRole("dialog", { name: "Add item" });
  await add.getByRole("button", { name: "Add Item" }).click();
  await expect(add.getByText("Enter a name.")).toBeVisible();
  await add.getByLabel("Name").fill("Desk");
  await add.getByLabel("Price (₱)").fill("5,000");
  await add.getByRole("button", { name: "Add Item" }).dblclick();
  await expect(add).toHaveCount(0);
  expect((await savedState(page)).plannedPurchases).toHaveLength(1);

  await page.getByRole("button", { name: "Buy Desk" }).click();
  const buy = page.getByRole("dialog", { name: "Buy Desk" });
  await expect(buy.getByText("All of ₱5,000.00 is assigned")).toBeVisible();
  await expect(buy.getByLabel("Amount (₱)")).toHaveCount(2);
  await buy.getByLabel("Amount (₱)").first().fill("4,000");
  await expect(buy.getByText("₱200.00 left to assign")).toBeVisible();
  await buy.getByRole("button", { name: /^Buy/ }).click();
  await expect(buy).toBeVisible();
  await buy.getByRole("button", { name: /^Assign the rest to UnionBank/ }).click();
  await expect(buy.getByText("All of ₱5,000.00 is assigned")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await buy.getByRole("button", { name: /^Buy/ }).dblclick();
  await expect(buy).toHaveCount(0);

  const bought = await savedState(page);
  expect(bought.transactions).toHaveLength(2);
  expect(accountWith(bought, "discretionary").balanceCents).toBe(20_000);
  expect(accountWith(bought, "daily_expense").balanceCents).toBe(540_000);

  await page.getByRole("button", { name: "Bought (1)" }).click();
  await page.getByRole("button", { name: "Undo buying Desk" }).click();
  await expect(page.getByRole("button", { name: "Buy Desk" })).toBeVisible();
  const undone = await savedState(page);
  expect(undone.transactions).toEqual([]);
  expect(undone.accounts).toEqual(before.accounts);
});

test("an inflow stays out of cash until it is received", async ({ page }) => {
  const before = await savedState(page);
  await page.getByRole("button", { name: "Pending Inflows" }).click();
  await expect(page.getByText("No money on the way")).toBeVisible();
  await page.getByRole("button", { name: "Add Inflow" }).click();
  const add = page.getByRole("dialog", { name: "Add inflow" });
  await add.getByLabel("Coming from").fill("Ana");
  await add.getByLabel("Amount (₱)").fill("2,000");
  await add.getByLabel("Expected date (optional)").fill("2026-12-20");
  await add.getByRole("button", { name: "Add Inflow" }).click();
  await expect(add).toHaveCount(0);
  await expect(section(page, "On the way")).toContainText("₱2,000.00");
  expect((await savedState(page)).accounts).toEqual(before.accounts);

  await page.getByRole("button", { name: "Mark Planned: Ana" }).click();
  await expect(page.getByRole("button", { name: "Mark Waiting: Ana" })).toBeFocused();

  await openView(page, "dashboard");
  await expect(page.locator("main")).toContainText("₱72,600.00");
  await openView(page, "planned");
  await page.getByRole("button", { name: "Pending Inflows" }).click();

  await page.getByRole("button", { name: "Receive from Ana" }).click();
  const receive = page.getByRole("dialog", { name: "Receive from Ana" });
  await receive.getByLabel("Amount that arrived (₱)").fill("1,500");
  await expect(receive.getByText(/₱500.00 less than expected/)).toBeVisible();
  await receive.getByRole("combobox", { name: "Into" }).selectOption({ label: "UnionBank · Daily Expenses" });
  await expectNoSidewaysScroll(page);
  await receive.getByRole("button", { name: "Receive", exact: true }).dblclick();
  await expect(receive).toHaveCount(0);
  const received = await savedState(page);
  expect(received.transactions).toHaveLength(1);
  expect(accountWith(received, "daily_expense").balanceCents).toBe(790_000);

  await undo(page);
  await expect(page.getByRole("button", { name: "Receive from Ana" })).toBeVisible();
  const undone = await savedState(page);
  expect(undone.transactions).toEqual([]);
  expect(undone.accounts).toEqual(before.accounts);
  expect(undone.pendingInflows[0].amountCents).toBe(200_000);
});
