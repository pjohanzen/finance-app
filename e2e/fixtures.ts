import { expect, Locator, Page, test as base } from "@playwright/test";
import { STORAGE_KEY, validateAndMigrateState } from "@/lib/storage";
import * as ops from "@/lib/stateOps";
import { applyStarterTemplate } from "@/lib/starterTemplate";
import { Account, AccountRole, createEmptyState, FinanceState } from "@/types/finance";

/** Every test runs at this moment in Manila: a Thursday, 8 days before the 1st. */
export const NOW = new Date("2026-12-24T10:00:00+08:00");

interface Fixtures {
  /** Expected problems, as text or patterns. Anything else fails the test. */
  allowedProblems: RegExp[];
}

/** Fails a test on any console error, uncaught error, or failed request. */
export const test = base.extend<Fixtures & { problemWatch: void }>({
  allowedProblems: [[], { option: true }],
  problemWatch: [
    async ({ page, allowedProblems }, use) => {
      const problems: string[] = [];
      const add = (text: string) => {
        if (!allowedProblems.some((p) => p.test(text))) problems.push(text);
      };
      page.on("console", (m) => {
        if (m.type() === "error" || m.type() === "warning") {
          add(`console ${m.type()}: ${m.text()}`);
        }
      });
      page.on("pageerror", (e) => add(`page error: ${e.message}`));
      page.on("requestfailed", (r) =>
        add(`request failed: ${r.url()} ${r.failure()?.errorText}`)
      );
      page.on("response", (r) => {
        if (r.status() >= 400) add(`${r.status()} from ${r.url()}`);
      });
      await page.clock.setFixedTime(NOW);
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

function unwrap<T>(result: ops.StateResult<T>) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

/** Three banks with money, a floor, and bills on both cutoffs. */
export function filledState(): FinanceState {
  let state = unwrap(
    applyStarterTemplate(createEmptyState(), {
      balances: {
        emergency: 5_000_000,
        allowance: 150_000,
        tuition: 800_000,
        bills: 250_000,
        luho: 420_000,
        daily: 640_000,
      },
      emergencyFloorCents: 4_000_000,
      emergencyPerPayoutCents: 300_000,
      tuitionPerPayoutCents: 250_000,
      dailyPerPayoutCents: 600_000,
      payrollLanding: {
        kind: "separate",
        name: "Payroll Landing",
        balanceCents: 0,
      },
    })
  ).state;
  const [first, sixteenth] = state.paySchedule.cutoffs;
  const bill = { isInstallment: false, active: true };
  for (const input of [
    { ...bill, name: "Rent", amountCents: 700_000, cutoffId: first.id },
    { ...bill, name: "Internet", amountCents: 169_900, cutoffId: first.id, dueDay: 5 },
    { ...bill, name: "Phone", amountCents: 99_900, cutoffId: sixteenth.id },
  ]) {
    state = unwrap(ops.addBill(state, input)).state;
  }
  // The exact form the app saves, so a test can compare before and after.
  return validateAndMigrateState(state);
}

export async function seed(page: Page, state: unknown) {
  await page.addInitScript(
    ({ key, text }) => {
      // Runs on every load. Only the first one may write.
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(key, text);
    },
    {
      key: STORAGE_KEY,
      text: typeof state === "string" ? state : JSON.stringify(state),
    }
  );
}

export async function savedState(page: Page): Promise<FinanceState> {
  return JSON.parse(
    (await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)) ?? "null"
  );
}

/** The stash with this role. A bank that only groups stashes is skipped. */
export function accountWith(state: FinanceState, role: AccountRole): Account {
  const account = state.accounts.find((a) => a.role === role && !a.isGroup);
  if (!account) throw new Error(`No ${role} account`);
  return account;
}

export async function openView(page: Page, id: string) {
  await page.goto(`/#${id}`);
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByText("Loading your data")).toHaveCount(0);
}

export async function undo(page: Page) {
  await page.getByRole("button", { name: "Undo" }).click();
}

export const section = (page: Page, title: string | RegExp): Locator =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: title }) })
    .first();

export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(extra, "page is wider than the screen").toBeLessThanOrEqual(0);
}
