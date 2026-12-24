import { Page } from "@playwright/test";
import * as ops from "@/lib/stateOps";
import { validateAndMigrateState } from "@/lib/storage";
import { FinanceState } from "@/types/finance";
import { expect, expectNoSidewaysScroll, filledState, openView, seed, test } from "./fixtures";

const LONG = "Savings for the family house renovation in Dumaguete 2027";
const UNBROKEN = "HouseRenovationReimbursementFromTheInsuranceCompany";
const HUGE = 98_765_432_100;

function unwrap<T>(result: ops.StateResult<T>): FinanceState {
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/** Long names and nine-digit amounts everywhere a person can type them. */
function stretchedState(): FinanceState {
  let state = filledState();
  for (const account of state.accounts.filter((a) => !a.isGroup)) {
    state = unwrap(
      ops.updateAccount(state, account.id, { name: `${account.name} ${LONG}` })
    );
  }
  const usable = state.accounts.filter((a) => !a.isGroup);
  const base = { category: LONG, cutoffId: null, date: "2026-12-23" };
  state = unwrap(
    ops.addTransactions(state, [
      { ...base, type: "income", amountCents: HUGE, accountId: usable[0].id, note: UNBROKEN },
      { ...base, type: "transfer", amountCents: HUGE / 2, accountId: usable[0].id, toAccountId: usable[1].id, note: LONG },
    ])
  );
  const [cutoff] = state.paySchedule.cutoffs;
  state = unwrap(
    ops.addBill(state, { name: UNBROKEN, amountCents: HUGE, cutoffId: cutoff.id, isInstallment: false, active: true })
  );
  state = unwrap(
    ops.addPlannedPurchase(state, { name: UNBROKEN, amountCents: HUGE, status: "WAITING", note: LONG })
  );
  state = unwrap(
    ops.addPendingInflow(state, { source: UNBROKEN, amountCents: HUGE, note: LONG, expectedDate: "2026-12-01" })
  );
  return validateAndMigrateState(state);
}

/** Text that runs past the screen edge, or is clipped by its own box. */
async function findCutOffText(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim();
      const parent = walker.currentNode.parentElement;
      if (!text || !parent?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      if (parent.closest("script, style, option, .sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const rect = range.getBoundingClientRect();
      if (rect.width <= 1) continue;
      if (rect.left < -1 || rect.right > width + 1) {
        problems.push(`off screen: ${text.slice(0, 40)}`);
        continue;
      }
      for (let box: HTMLElement | null = parent; box && box !== document.body; box = box.parentElement) {
        const style = getComputedStyle(box);
        // A box that scrolls sideways shows all of it.
        if (/auto|scroll/.test(style.overflowX) && box.scrollWidth > box.clientWidth + 1) break;
        if (style.overflowX === "visible") continue;
        const edge = box.getBoundingClientRect();
        if (rect.right > edge.right + 1 || rect.left < edge.left - 1) {
          problems.push(`clipped: ${text.slice(0, 40)}`);
          break;
        }
      }
    }
    return problems;
  });
}

const VIEWS = ["dashboard", "router", "ledger", "planned", "bills"];

for (const width of [375, 768, 1280]) {
  test(`long names and large amounts fit at ${width}px`, async ({ page, isMobile }) => {
    test.skip(isMobile, "Sets its own sizes");
    await page.setViewportSize({ width, height: 900 });
    await seed(page, stretchedState());
    for (const view of VIEWS) {
      await openView(page, view);
      await expectNoSidewaysScroll(page);
      expect(await findCutOffText(page), view).toEqual([]);
    }
    await openView(page, "planned");
    await page.getByRole("button", { name: "Pending Inflows" }).click();
    await expect(page.getByText("On the way")).toBeVisible();
    expect(await findCutOffText(page), "inflows").toEqual([]);
    await openView(page, "bills");
    await page.getByRole("button", { name: /^Edit House/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}
