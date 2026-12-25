import {
  accountWith,
  expect,
  filledState,
  openView,
  savedState,
  seed,
  test,
  undo,
} from "./fixtures";

async function openDashboard(page: import("@playwright/test").Page) {
  await openView(page, "dashboard");
}

/** filledState() with the daily_expense balance moved by delta, opening left alone. */
function withDailyDrift(deltaCents: number) {
  const state = filledState();
  const daily = accountWith(state, "daily_expense");
  const originalBalance = daily.balanceCents;
  const originalOpening = daily.openingBalanceCents ?? 0;
  const drifted = {
    ...state,
    accounts: state.accounts.map((account) =>
      account.id === daily.id
        ? { ...account, balanceCents: account.balanceCents + deltaCents }
        : account
    ),
  };
  return { drifted, originalBalance, originalOpening, accountId: daily.id };
}

test("a workspace whose balances match its entries shows no drift warning", async ({
  page,
}) => {
  await seed(page, filledState());
  await openDashboard(page);

  await expect(page.getByText("than its entries add up to")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use Entries" })).toHaveCount(0);
});

test("Use Entries matches the entries, Undo brings the warning back, and drift survives reload", async ({
  page,
}) => {
  const { drifted, originalBalance, accountId } = withDailyDrift(15_000);
  await seed(page, drifted);
  await openDashboard(page);

  const warning = page.getByText(
    /The saved balance of .+ is ₱150\.00 more than its entries add up to\./
  );
  await expect(warning).toBeVisible();

  await page.getByRole("button", { name: "Use Entries" }).click();
  await expect(page.getByText("than its entries add up to")).toHaveCount(0);
  await expect(page.getByText("Balances now match their entries")).toBeVisible();
  await expect
    .poll(async () => {
      const saved = await savedState(page);
      return saved.accounts.find((account) => account.id === accountId)?.balanceCents;
    })
    .toBe(originalBalance);

  await undo(page);
  await expect(warning).toBeVisible();
  await expect
    .poll(async () => {
      const saved = await savedState(page);
      return saved.accounts.find((account) => account.id === accountId)?.balanceCents;
    })
    .toBe(originalBalance + 15_000);

  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByText("Loading your data")).toHaveCount(0);
  await expect(warning).toBeVisible();
});

test("Keep Balances keeps the saved balance, shifts the opening balance, and stays quiet on reload", async ({
  page,
}) => {
  const { drifted, originalBalance, originalOpening, accountId } =
    withDailyDrift(-15_000);
  await seed(page, drifted);
  await openDashboard(page);

  const warning = page.getByText(
    /The saved balance of .+ is ₱150\.00 less than its entries add up to\./
  );
  await expect(warning).toBeVisible();

  await page.getByRole("button", { name: "Keep Balances" }).click();
  await expect(page.getByText("than its entries add up to")).toHaveCount(0);
  await expect(page.getByText("Kept the saved balances")).toBeVisible();
  await expect
    .poll(async () => {
      const saved = await savedState(page);
      const account = saved.accounts.find((a) => a.id === accountId);
      return {
        balanceCents: account?.balanceCents,
        openingBalanceCents: account?.openingBalanceCents,
      };
    })
    .toEqual({
      balanceCents: originalBalance - 15_000,
      openingBalanceCents: originalOpening - 15_000,
    });

  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByText("Loading your data")).toHaveCount(0);
  await expect(page.getByText("than its entries add up to")).toHaveCount(0);
});
