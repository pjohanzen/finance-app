import { Page } from "@playwright/test";
import { STORAGE_KEY } from "@/lib/storage";
import { accountWith, expect, filledState, openView, savedState, seed, test, undo } from "./fixtures";

async function openAssistant(page: Page) {
  await page.getByRole("button", { name: /^(Open assistant|Assistant)$/ }).first().click();
  return page.getByRole("dialog", { name: "Assistant" });
}

/** Stands in for the server route, so no test ever reaches Gemini. */
async function mockAssistant(
  page: Page,
  access: "open" | "code",
  reply: (body: { accessCode?: string }) => { status?: number; json: unknown }
) {
  await page.route("**/api/assistant", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { configured: true, access, model: "test-model" } });
      return;
    }
    await route.fulfill(reply(route.request().postDataJSON()));
  });
}

test("the deployed route is off and leaks nothing without setup", async ({ request }) => {
  const status = await (await request.get("/api/assistant")).json();
  expect(status).toMatchObject({ configured: false, access: "locked" });
  const response = await request.post("/api/assistant", { data: { messages: [] } });
  expect(response.status()).toBe(403);
});

test("explains how to turn it on when it is off", async ({ page }) => {
  await openView(page, "dashboard");
  const drawer = await openAssistant(page);
  await expect(drawer.getByText(/Set ASSISTANT_ACCESS_CODE on the server/)).toBeVisible();
  await expect(drawer.getByRole("textbox", { name: "Message" })).toBeDisabled();
});

test("nothing changes until confirmed, and one Undo reverses everything", async ({ page }) => {
  const state = filledState();
  const daily = state.accounts.find((a) => a.name === "Daily Expenses")!;
  const luho = state.accounts.find((a) => a.name === "Travel / Luho Etc")!;
  await mockAssistant(page, "open", () => ({
    json: {
      reply: "Two entries to confirm.",
      proposedActions: [
        { id: "a1", type: "LOG_EXPENSE", amountCents: 25_000, accountId: daily.id, accountName: daily.name, category: "Food", note: "Lunch", date: "2026-12-24" },
        { id: "a2", type: "LOG_TRANSFER", amountCents: 100_000, fromAccountId: luho.id, fromAccountName: luho.name, toAccountId: daily.id, toAccountName: daily.name, note: "Top up", date: "2026-12-24" },
      ],
    },
  }));
  await seed(page, state);
  await openView(page, "dashboard");
  const drawer = await openAssistant(page);
  await drawer.getByRole("textbox", { name: "Message" }).fill("Lunch 250, and move 1000 to daily");
  await drawer.getByRole("button", { name: "Send message" }).click();
  await expect(drawer.getByText("Two entries to confirm.")).toBeVisible();
  expect((await savedState(page)).transactions).toHaveLength(0);

  await drawer.getByRole("button", { name: "Confirm All 2" }).click();
  await expect(drawer.getByText("Confirmed", { exact: true })).toHaveCount(2);
  const after = await savedState(page);
  expect(after.transactions).toHaveLength(2);
  expect(after.accounts.find((a) => a.id === daily.id)!.balanceCents).toBe(715_000);

  await undo(page);
  await expect.poll(async () => (await savedState(page)).accounts).toEqual(state.accounts);
});

test("a refused Undo says why and does not offer to log the entry again", async ({ page }) => {
  const state = filledState();
  const daily = accountWith(state, "daily_expense");
  await mockAssistant(page, "open", () => ({
    json: {
      reply: "One entry.",
      proposedActions: [
        { id: "a1", type: "LOG_EXPENSE", amountCents: 640_000, accountId: daily.id, accountName: daily.name, category: "Food", note: "Party", date: "2026-12-24" },
      ],
    },
  }));
  await seed(page, state);
  await openView(page, "dashboard");
  const drawer = await openAssistant(page);
  await drawer.getByRole("textbox", { name: "Message" }).fill("Party 6400");
  await drawer.getByRole("button", { name: "Send message" }).click();
  await expect(drawer.getByText("UnionBank · Daily Expenses · Food · Party")).toBeVisible();
  await expect(drawer.getByText("Dec 24")).toBeVisible();
  await drawer.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(drawer.getByText("Confirmed", { exact: true })).toBeVisible();

  // Another tab archives the account, now empty, while the toast is up.
  await page.locator("[data-toast]").hover();
  await page.evaluate(
    ({ key, id }) => {
      const saved = JSON.parse(localStorage.getItem(key)!);
      saved.accounts.find((a: { id: string }) => a.id === id).archived = true;
      localStorage.setItem(key, JSON.stringify(saved));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    },
    { key: STORAGE_KEY, id: daily.id }
  );
  await undo(page);
  await expect(page.locator("[data-toast]")).toContainText(/archived/);
  await expect(drawer.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Confirm", exact: true })).toHaveCount(0);
  expect((await savedState(page)).transactions).toHaveLength(1);
});

test.describe("access code", () => {
  test.use({ allowedProblems: [/401/] });
  test("asks again when the code is wrong, and keeps the question", async ({ page }) => {
    await mockAssistant(page, "code", ({ accessCode }) =>
      accessCode === "right"
        ? { json: { reply: "Welcome in.", proposedActions: [] } }
        : { status: 401, json: { error: "WRONG_ACCESS_CODE", message: "That access code is not right." } }
    );
    await seed(page, filledState());
    await openView(page, "dashboard");
    const drawer = await openAssistant(page);
    await drawer.getByLabel("Access code").fill("wrong");
    await drawer.getByRole("button", { name: "Unlock Assistant" }).click();
    await drawer.getByRole("textbox", { name: "Message" }).fill("Hello");
    await drawer.getByRole("button", { name: "Send message" }).click();
    await expect(drawer.getByText("That access code is not right.")).toBeVisible();

    await drawer.getByLabel("Access code").fill("right");
    await drawer.getByRole("button", { name: "Unlock Assistant" }).click();
    await expect(drawer.getByRole("textbox", { name: "Message" })).toHaveValue("Hello");
    await drawer.getByRole("button", { name: "Send message" }).click();
    await expect(drawer.getByText("Welcome in.")).toBeVisible();
    expect(JSON.stringify(await savedState(page))).not.toContain('"right"');
  });
});
