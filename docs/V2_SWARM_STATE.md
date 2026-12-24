# V2 swarm state

Shared by every agent on the V2 build. Sections 1 to 6 are locked: only the lead
(Claude Opus 5.6) changes them. If something here is wrong or missing, report it to the
lead in your final message. Do not work around it.

Branch: `release/v2`. V1 is tagged `v1-baseline`.

## 1. Architecture

- Next.js 15 App Router, React 19, TypeScript strict, Tailwind 4, framer-motion, lucide-react.
- One user, one browser. All data lives in `localStorage` under one versioned key. No database, no accounts, no bank APIs.
- The only server code is `POST /api/assistant`, an optional Gemini proxy. The app works fully without it.
- Every change to data is a pure function in `src/lib/stateOps.ts`. `FinanceContext` binds these functions to React state. Components never compute a new balance and never write to `localStorage`.

```
src/
  app/            page shell, error and 404 pages, /api/assistant
  types/finance.ts      all shared types
  lib/            pure logic, no React
    currency.ts         parsing, formatting, rounding
    dates.ts            local calendar dates (YYYY-MM-DD)
    accounts.ts         labels, floors, spendable cash
    allocationEngine.ts payday waterfall
    bills.ts            due dates and cutoff sums
    ledger.ts           transaction effects, debit/credit rows, flow totals
    ledgerCsv.ts        CSV export and import        (agent C)
    paySchedule.ts      pay dates, daily pace, burn rate
    purchaseEvaluator.ts
    stateOps.ts         every state change
    starterTemplate.ts  optional 3-bank setup
    storage.ts          load, save, migrate, recover
    __tests__/
  context/        FinanceContext (useFinance), UndoToastContext (useUndoToast)
  components/
    ui/           shared kit
    dashboard/    (agent A)
    bills/        (agent B)
    planned/      (agent B)
    ledger/       (agent C)
    payday/       (lead)
    ai/           (lead)
e2e/              Playwright journeys
```

## 2. Contracts

Types are in `src/types/finance.ts`. Names from the V2 brief map as follows:

| Brief | Type here |
|---|---|
| `AccountStash` | `Account` (a bank with `isGroup: true` holds no money; stashes point to it with `parentId`) |
| `LedgerEntry` | `LedgerEntry`, one side of a `Transaction`, from `toLedgerEntries()` |
| `RecurringBill` | `Bill` |
| `PlannedItem` | `PlannedPurchase` |
| `PaydayRule` | `AllocationRule` |

`useFinance()` gives you:

- Data: `state`, `today`, `usableAccounts`, `cash {activeCents, protectedCents, unlockedCents}`, `dailyPace`, `burnRate`, `pendingInflowsTotalCents`.
- Operations: everything exported from `stateOps.ts`, without the `state` argument. Each returns `{ ok: true, value }` or `{ ok: false, error }` and never throws. `error` is a sentence you can show the user as it is.

Always handle `ok: false`. Show `error` next to the form or in an `InlineAlert`.

## 3. Financial invariants

1. Money is an integer number of centavos in every variable, prop, and stored field. Names end in `Cents`.
2. Read typed amounts with `parseAmountToCents`. It works on the string, so there is no floating-point step. Percentages go through `percentOfCents`, which works in basis points and rounds half up. Never write `Math.round(x * 100)`.
3. Show money with `<Money>` or `formatMoney`.
4. For each account, `balanceCents === openingBalanceCents + sum of its ledger effects`. `findBalanceDrift` checks this.
5. A transfer is one `Transaction` with two sides that sum to zero. It is neither income nor spending. A balance correction (`adjustment`) is also neither. Use `getFlowTotals` for in and out totals.
6. Pending inflows are not cash until received. They are never part of `cash`, the daily pace, or a purchase check.
7. Protected money is `emergency_savings` and `goal_reserve` accounts, plus anything at or below an account's `floorCents`. `cash.unlockedCents` already excludes it.
8. Annual bills never count toward a cutoff sum. Paused bills and finished installments are never due.
9. A split adds up to exactly the payout. Rules run by `priority`; `remainder` rules run last.
10. A date is a local `YYYY-MM-DD` string. Use `today` from `useFinance()`. Never use `toISOString().slice(0, 10)`: in Manila it gives yesterday's date before 8 am.

No sample data in app code. New workspaces start empty. Fixtures live only in `__tests__` and `e2e`.

## 4. Visual direction

Apple HIG: grouped lists, one blue accent, quiet surfaces. Light and dark themes both ship.

| Need | Use |
|---|---|
| Card or list | `GroupedList` with `GroupedRow`. Never a card inside a card |
| Money and dates inside a sentence | `useFormat()` gives `money(cents)` and `date(iso)` |
| Errors by field | `useFieldErrors()` |
| On and off | `Switch` with a `label` |
| History, archive | `Disclosure` |
| One ledger entry in a list | `TransactionSummary` from `components/ledger/` |
| File download | `downloadFile` from `lib/download.ts` |
| Button | `Button` (`primary` once per view or sheet, then `secondary`, `tinted`, `plain`, `danger`), `IconButton` with a `label` |
| Form control | `TextField`, `MoneyField`, `DateField`, `SelectField`, `AccountField` |
| Dialog | `SheetModal` with a `title` |
| Message | `InlineAlert`; empty list: `EmptyState` |
| Amount | `Money` |
| Choice of 2 to 4 | `SegmentedControl` with a `label` and a unique `layoutId` |
| State of an item | `StatusBadge` |
| Undo | `useUndoToast().showToast({ message, onUndo })` |
| Account name | `getAccountLabel(account, state.accounts)` gives "Bank · Stash" |

- Colors only through `var(--apple-*)`. For colored text use `--apple-blue-text`, `--apple-green-text`, `--apple-red-text`, `--apple-orange-text`; the plain tints are too pale to read.
- Red is for errors, breached floors, and overdue. Orange is for warnings. Green is for money in and done.
- Heaviest weight is `font-semibold`. Amounts use `tabular-nums`.
- Rounded: `rounded-2xl` for cards, `rounded-xl` for controls. Icons: lucide, `strokeWidth={1.75}`, `h-4 w-4` in buttons.
- View spacing: `space-y-6` between sections.
- Do not use rainbow account cards, gradients, `shadow-xl`, `font-bold` hero numbers, or colored icon squares. `ACCOUNT_ROLE_META.colorClass` and `badgeClass` are v1 leftovers; do not use them.

Behavior:

- Forms are real `<form onSubmit>` elements with a submit button, so Enter works.
- Check fields on submit, and show the message under the field with `error`. Clear it when the field changes.
- Deleting is immediate and shows an Undo toast. Ask first only when it cannot be undone.
- Everything works by keyboard. Anything clickable is a `button` or `a`. Never put a button inside a button: a `GroupedRow` with `onClick` is a button already.
- Touch targets are at least 44px on phones. The kit handles this.
- At 375px wide nothing scrolls sideways and no amount is cut off. Long names wrap or truncate; amounts never do.
- Status is never shown by color alone.

Copy: short, plain, sentence case for text, Title Case for buttons ("Add Bill"). Say what happened and what to do. No exclamation marks.

## 5. File ownership

Change only your files. If you need a change elsewhere, describe it in your final message.

| Owner | Files |
|---|---|
| A · Dashboard | `components/DashboardView.tsx`, `components/AccountModal.tsx`, `components/dashboard/*` |
| B · Bills and Planned | `components/BillsAndAutomationView.tsx`, `components/PlannedAndInflowsView.tsx`, `components/bills/*`, `components/planned/*` |
| C · Ledger | `components/LedgerView.tsx`, `components/ledger/*`, `lib/ledgerCsv.ts`, `lib/__tests__/ledgerCsv.test.ts` |
| D · E2E, after merge | `e2e/*` |
| Lead | everything else: `types`, `lib`, `context`, `components/ui`, `components/payday`, `components/ai`, `app`, configs, this file |

View props are fixed: `DashboardView({ onNavigate, onOpenSettings, onOpenQuickLog })`,
`LedgerView({ onOpenQuickLog })`, `PaydayRouterView({ onNavigate })`. The other two take none.

## 6. Worktree rules

1. In your worktree run once: `ln -s "/Users/pjohanzen/Documents/stuff/Finance app/node_modules" node_modules`. Do not run `npm install`.
2. Before you finish, all three must pass: `npx tsc --noEmit`, `npx eslint src`, `npx vitest run`.
3. Do not run `next dev`, `next build`, or a browser. This machine has 8 GB of memory. The lead runs those after merging.
4. Commit to your worktree's branch in small steps. Do not add the `node_modules` link. Do not merge, push, or touch another branch.
5. Stay inside the repository. Do not open `.env.local`.
6. If something is unclear, pick the choice closest to this document, and list it as a question in your final message.

## 7. Model routing

| Work | Model | Status |
|---|---|---|
| Architecture, core logic, payday, assistant, integration, sign-off | Claude Opus 5.6 | in progress |
| A · Dashboard | Gemini Neon, then Gemini Helium, now Claude Opus 5.6 | see section 8 |
| B · Bills and Planned | Gemini Neon, then Gemini Helium, now Claude Opus 5.6 | see section 8 |
| C · Ledger and CSV | Gemini Neon, then Gemini Helium, now Claude Opus 5.6 | see section 8 |
| D · E2E | Claude Opus 5.6 | waits for A to C |
| Independent cross-review | Gemini, once the quota resets | waiting |

If a model is rate-limited or fails twice: UI and test work goes to Gemini Helium, core logic stays with Opus. Every switch is logged here.

### Failover log

| When (2026-12-24) | Work | From | To | Reason |
|---|---|---|---|---|
| 15:40 | A, B, C | Gemini Neon | Gemini Helium (tried with A) | Antigravity quota used up seconds after the start; no files changed |
| 15:42 | A, B, C, D | Gemini Helium | Claude Opus 5.6 | Same quota: it covers every Gemini model on the account and resets around 20:15 |

The four worktrees held no changes and were removed. Opus built A and half of B directly on `release/v2`. The rest runs in parallel as Claude delegates.

## 8. Progress

- [x] V1 audited, repository initialised, `v1-baseline` tagged
- [x] Core logic, storage migration, shared UI kit, Payday Router
- [x] Shell, onboarding, settings, error pages, assistant hardening
- [x] A · Dashboard
- [x] B1 · Bills, pay dates, rules, email script
- [ ] B2 · Planned and Inflows (Claude delegate, own worktree)
- [ ] C · Ledger and CSV (Claude delegate, own worktree)
- [ ] Independent review of the money logic (Claude delegate, read only)
- [ ] E2E at 375×812 and 1280×800
- [ ] All gates passed
- [ ] Worktrees pruned

## 9. QA log

Found in V1:

| Problem | Status |
|---|---|
| Payday checklist was lost when switching tabs, so a payout could be logged twice | Fixed: runs are saved, and confirming is idempotent |
| Unreadable saved data was overwritten with an empty workspace | Fixed: the original is set aside and can be recovered |
| Undoing an installment payment did not give the month back | Fixed |
| Balances could be edited with no ledger entry | Fixed: `reconcileAccount` logs the difference |
| Archiving or deleting an account made its money vanish from totals | Fixed: refused until the balance is zero |
| Buying a planned item did not log an expense | Fixed |
| Deleting a cutoff left its bills pointing nowhere | Fixed: they become unassigned |
| Received inflows were dated in UTC, one day early before 8 am in Manila | Fixed |
| The Apps Script split payouts in a different order from the app | Fixed, with a parity test |
| Undo after "Confirm All" in the assistant reversed only the last action | Fixed |
| ESLint was configured but not installed | Fixed |
| Settings opened with default values, so saving overwrote the user's own | Fixed: fields load when the sheet opens |
| Anyone who found a deployed copy could use the owner's Gemini key | Fixed: off in production until an access code is set |
| Provider error text was shown in the browser | Fixed |
| High-severity advisory in a build dependency (`postcss`) | Fixed |

Found in V2 while building:

| Problem | Status |
|---|---|
| A bill paid from Bills stayed unticked in an open payday checklist, so it could be paid twice | Fixed, with a test |
| A bill paid early was listed again on the next payday | Fixed, with a test |

## 10. Blockers

Gemini quota on Antigravity is used up until about 20:15 on 2026-12-24. Work continues on Claude.
