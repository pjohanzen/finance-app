import { expect, expectNoSidewaysScroll, filledState, openView, seed, test } from "./fixtures";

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
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("sends its security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain("connect-src 'self'");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();
});
