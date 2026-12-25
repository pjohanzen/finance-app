import { accountWith, expect, expectNoSidewaysScroll, filledState, openView, seed, test, undo } from "./fixtures";

const VIEWS = [
  ["dashboard", "Dashboard"],
  ["router", "Payday Router"],
  ["ledger", "Ledger"],
  ["planned", "Planned & Inflows"],
  ["bills", "Bills & Subscriptions"],
] as const;

for (const kind of ["empty", "filled"] as const) {
  test(`every view opens and fits the screen when ${kind}`, async ({ page }) => {
    if (kind === "filled") await seed(page, filledState());
    await openView(page, "dashboard");
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const [id, title] of VIEWS) {
      await nav.locator(`a[href="#${id}"]:visible`).click();
      await expect(page.locator("h1")).toHaveText(title);
      await expect(page).toHaveTitle(`${title} · Payday Router`);
      await expect(
        nav.locator('a[aria-current="page"]:visible')
      ).toHaveAttribute("href", `#${id}`);
      await expectNoSidewaysScroll(page);
    }
  });
}

test("reload and Back keep the right view", async ({ page }) => {
  await openView(page, "bills");
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Bills & Subscriptions");
  await page.locator('nav a[href="#ledger"]:visible').click();
  await expect(page.locator("h1")).toHaveText("Ledger");
  await page.goBack();
  await expect(page.locator("h1")).toHaveText("Bills & Subscriptions");
});

test("a new workspace holds no data", async ({ page }) => {
  await openView(page, "dashboard");
  await expect(page.getByRole("button", { name: /Use the 3-bank layout/ })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("₱");
});

test("the chosen theme is there before the first paint", async ({ page }) => {
  const state = filledState();
  await seed(page, { ...state, settings: { ...state.settings, theme: "light" } });
  await page.goto("/", { waitUntil: "commit" });
  await page.waitForFunction(() => document.body !== null);
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test.describe("unknown address", () => {
  test.use({ allowedProblems: [/404/] });
  test("shows the 404 page and a way back", async ({ page }) => {
    const response = await page.goto("/nowhere");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await page.getByRole("link", { name: "Go to Dashboard" }).click();
    await expect(page.locator("h1")).toHaveText("Dashboard");
  });
});

test("keyboard: skip link, shortcut, focus trap, and focus return", async ({ page, isMobile }) => {
  test.skip(isMobile, "Needs a keyboard");
  await seed(page, filledState());
  await openView(page, "dashboard");

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toBeFocused();

  const opener = page.getByRole("button", { name: "Log Entry" });
  await opener.focus();
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "Log an entry" });
  await expect(dialog.getByLabel("Amount (₱)")).toBeFocused();
  // More presses than there are controls, so focus has to wrap around.
  for (let i = 0; i < 15; i += 1) await page.keyboard.press("Tab");
  expect(
    await dialog.evaluate((el) => el.contains(document.activeElement))
  ).toBe(true);
  // The assistant does not open on top of it.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("sends its security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain("connect-src 'self'");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("keyboard: focus stays close when a row disappears, and Tab reaches Undo from a sheet", async ({ page, isMobile }) => {
  test.skip(isMobile, "Needs a keyboard");
  await seed(page, filledState());
  await openView(page, "bills");
  await page.getByRole("button", { name: "Edit Internet" }).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("section:focus")).toContainText("Rent");
  await undo(page);

  await openView(page, "dashboard");
  const account = accountWith(filledState(), "daily_expense");
  await page.getByRole("button", { name: new RegExp(`^${account.name}`) }).press("Enter");
  const sheet = page.getByRole("dialog", { name: account.name });
  await sheet.getByLabel(/^What your bank shows/).fill("6,000");
  await page.keyboard.press("Enter");
  const undoButton = page.getByRole("button", { name: "Undo" });
  await expect(undoButton).toBeVisible();
  for (let i = 0; i < 25 && !(await undoButton.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(undoButton).toBeFocused();
  // The toast normally leaves after 5 seconds. It stays while it has focus.
  await page.waitForTimeout(6_000);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-toast] button")).toHaveCount(0);
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
});

test("keyboard: a mouse passing over the toast does not end the hold", async ({ page, isMobile }) => {
  test.skip(isMobile, "Needs a mouse and a keyboard");
  await seed(page, filledState());
  await openView(page, "bills");
  await page.getByRole("button", { name: "Edit Internet" }).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).press("Enter");
  const undoButton = page.getByRole("button", { name: "Undo" });
  await undoButton.focus();
  await undoButton.hover();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(6_000);
  await expect(undoButton).toBeFocused();
  await page.locator("h1").focus();
  await expect(undoButton).toHaveCount(0);
});
