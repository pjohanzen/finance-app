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

- Data: `state`, `today`, `usableAccounts`, `cash {activeCents, protectedCents, unlockedCents, heldCents, overdrawnCents}` (unlocked + protected + held - overdrawn = active), `dailyPace`, `burnRate`, `pendingInflowsTotalCents`.
- Operations: everything exported from `stateOps.ts`, without the `state` argument. Each returns `{ ok: true, value }` or `{ ok: false, error }` and never throws. `error` is a sentence you can show the user as it is.

Behavior that is easy to miss:

- `Bill.settledThrough` is the last due date that needs no payment. `skipBillPeriod` sets it for a due date settled outside the app, and takes one month off an installment.
- `undoBillEdit(before, after)` puts back only the fields an edit changed. `restoreBill` is for undoing a delete.
- `Transaction.paidSeparately` marks a bill paid from the Bills page while a payday checklist was open. Discarding the checklist keeps that payment.
- `reopenPaydayRun` turns the newest finished payday back into the open checklist.
- Loading never saves. `storage.ts` sets `needsSave` only when a migration or repair changed the data, and saving is held while the browser holds the only copy of data the app could not read.
- Money never moves into an archived account, not even through Undo.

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

The standing rule from the user (since 2026-12-25 afternoon): leads (Gemini Neon High or
Opus 5.5 High) plan and review only; DeepSeek V4.1 Flash 1214 (high) does all edits, commands
and QA. The evening before it was Gemini Helium for subagents, and Claude Opus 5.5 when
Helium was not available.

| Work | Started with | Shipped by |
|---|---|---|
| Architecture, core logic, payday, assistant, integration, sign-off | Claude Opus 5.6 | Claude Opus 5.6 |
| A · Dashboard | Gemini Neon | Claude Opus 5.6 |
| B1 · Bills, pay dates, rules, email script | Gemini Neon | Claude Opus 5.6, then hardened by Gemini Neon |
| B2 · Planned and Inflows | Gemini Neon | Claude delegate |
| C · Ledger and CSV | Gemini Neon | Claude delegate |
| Review of the money logic | Claude delegate | Claude delegate; fixes by Claude Opus 5.6 |
| Review of the merged screens | Gemini Helium | Both Claude Opus 5.5 and Gemini Helium, independently; fixes by Claude Opus 5.6 |
| Final checks: review of the last fixes, attack on the money logic, security and deployment | Claude Opus 5.6 | Three Claude Opus 5.6 delegates; fixes by the lead |
| D · E2E and final QA | Claude Opus 5.6 | Claude Opus 5.6 |

### Failover log

All times are 2026-12-24. The Antigravity quota covers every Gemini model on the account, so when it is used up Neon and Helium stop together.

| When | Work | From | To | Reason |
|---|---|---|---|---|
| 15:40 | A, B, C | Gemini Neon | Gemini Helium (tried with A) | Quota used up seconds after the start; no files changed |
| 15:42 | A, B, C, D | Gemini Helium | Claude Opus 5.6 | Same quota |
| 16:01, 16:08 | All | | | The Mac restarted; delegates resumed from their commits |
| 20:19 | Bills hardening | Gemini Neon | Claude Opus 5.6 | Quota used up again after most of the work was done; reviewed, finished and merged |
| 20:21 | Lead thread | Gemini | Claude Opus 5.6 | Quota; resets around 01:12 |
| 20:56 | Review of the merged screens | Gemini Helium | Claude Opus 5.5 | Same quota. Helium resumed by itself after the reset and finished its own review on 2026-12-25 |
| 02:11, 2026-12-25 | All further work | Mixed | Claude Opus 5.6, high effort | The user asked for this model only |
| 02:36, 2026-12-25 | Attack on the money logic | Claude Opus 5.6 delegate | Claude Opus 5.6 lead | Claude's 5-hour limit, then no reply from the API after the reset. Its test file was complete; the lead adopted it, extended it, and fixed what it found |
| 15:52, 2026-12-25 | Lead | Gemini Neon High | Opus 5.5 High | The user restarted the loop with a bidirectional lead pool; DeepSeek V4.1 Flash does all execution |

Two Gemini results were not merged because finished work already covered them: a dashboard rebuild
(`t3/dashboard-v2-rebuild`) and a second ledger CSV attempt (`t3/ledger-rebuild-csv`). Both branches are kept.

## 8. Progress

- [x] V1 audited, repository initialised, `v1-baseline` tagged
- [x] Core logic, storage migration, shared UI kit, Payday Router
- [x] Shell, onboarding, settings, error pages, assistant hardening
- [x] A · Dashboard
- [x] B1 · Bills, pay dates, rules, email script
- [x] B2 · Planned and Inflows
- [x] C · Ledger and CSV
- [x] Independent review of the money logic: 15 findings and 4 extras, all fixed or listed in section 11
- [x] Two independent reviews of the merged screens: 10 findings from Opus 5.5, 14 from Helium, about half shared. All fixed except the two in section 11
- [x] Three final reviews on Opus 5.6: security and deployment (10 findings), the last fixes (6), money logic with random sequences (5). All fixed or listed in section 11
- [x] E2E at 375×812 and 1280×800
- [x] All gates passed
- [x] Worktrees pruned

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
| Undo or restore could move money into an archived account | Fixed, with a test |
| Discarding a payday checklist also removed bills paid from the Bills page | Fixed, with a test |
| A bill settled outside the app stayed overdue for good | Fixed: "Skip this due date" |
| Old unpaid due dates were lost after one cycle | Fixed, with a test |
| Two open tabs could overwrite each other's data | Fixed: a tab reloads its data when another one saves or when it comes back into view |
| The default email pattern missed amounts such as 21,250.75 in some mails | Fixed, and repaired in saved settings |
| The generated Apps Script could read its own summary mail as a payout | Fixed, with a test |
| Other sites could call the assistant route from the user's browser | Fixed: same-origin JSON requests only |
| "12k" was read as 12 | Fixed: refused with a message |
| The page title was overwritten after loading | Fixed, with an E2E check |
| Focus was lost after closing a sheet whose first field takes focus | Fixed, with an E2E check |
| Secondary text was below 4.5:1 contrast | Fixed in both themes |
| Overdrawn accounts were hidden inside the cash total | Fixed: shown as their own line |
| A refused Undo in the assistant showed Confirm again, so an entry could be logged twice | Fixed, with an E2E check |
| Undo could not be reached by keyboard while a sheet was open, and left after 5 seconds | Fixed: Tab reaches it, and it stays while in use |
| Settings kept old preferences after a restore or an erase, and could save them back | Fixed, with an E2E check |
| Backdated quick entries got today's cutoff | Fixed, with an E2E check |
| Undo moved bills and planned items to another place, and lost their waiting status | Fixed, with tests |
| A hidden invalid field stopped a new bank from being added, with no message | Fixed |
| Refused "Finish Payday" and "Reopen" were not shown | Fixed |
| Focus dropped to the top of the page when a row was removed | Fixed, with an E2E check |
| Several controls were smaller than 44px on phones | Fixed |
| Quick Log lost its text when the type changed, or kept it when reopened quickly | Fixed, with an E2E check |

Found by the three final reviews:

| Problem | Status |
|---|---|
| A bill due on the 29th or 30th, paid from a cutoff one or two days later, was paid a day late from February on | Fixed, with a test |
| The email script ignored mail that was already opened, and ten mails without an amount could block it | Fixed: it checks the last 3 days, opened or not, and remembers what it handled |
| "Your payout for Dec 24: PHP 21,250.00" could be read as 24 | Fixed in the app and the script, with tests |
| The assistant could match an unknown account to a similar name, or fall back to daily money | Fixed: the entry is dropped and the reply says so |
| Long pasted messages to the assistant were cut without notice | Fixed: refused above 20,000 characters |
| The assistant route read a whole request before checking its size | Fixed: it stops at the limit |
| A damaged year in a backup could freeze the app | Fixed, with a test |
| A huge adjustment in a CSV file could make the saved data unreadable | Fixed: refused, with a test |
| Undoing a bill edit also reverted what happened to the bill since | Fixed, with a test |
| Skipping an installment month that was settled elsewhere left the count unchanged | Fixed, with a test |
| Quick Log saved a hidden category on transfers, and could suggest the same account twice | Fixed, with an E2E check |
| Clicking Undo twice showed a false error | Fixed, with an E2E check |
| A toast could stay for good or leave while in use | Fixed, with an E2E check |
| The assistant could open on top of a sheet and trap the keyboard | Fixed, with an E2E check |
| Deleting an account did not say that its balance leaves the totals | Fixed |
| The development server was reachable from the local network | Fixed: it listens on this computer only |

Found in the improvement cycles:

| Problem | Status |
|---|---|
| A balance that no longer matched its entries was hidden again on the next load | Fixed: kept across reloads, with a warning that offers Use Entries or Keep Balances, both undoable |
| Bills tabs could clip at 375px with large text | Fixed: tabs wrap instead of clipping |

## 10. Blockers

None for the product. The Gemini quota on Antigravity reset at about 01:12 on 2026-12-25.

The project folder is inside iCloud Drive (`~/Documents`). iCloud leaves conflict copies named "... 2" in `.next` and `.git`, and with little disk space left it moves files out to the cloud. On 2026-12-25 that included tool files in `node_modules` and git objects, which broke ESLint and made `tsc` hang. Final QA ran in a worktree outside iCloud with a clean `npm ci`. Moving the project out of `~/Documents` is the real fix.

## 11. Accepted limitations

- Data lives in one browser. There is no sync. Backups are made by hand in Settings.
- If the last month of an installment is paid early, the next payday does not refill it.
- Deleting an entry and undoing it can change the order among entries logged in the same instant.
- Deleting the expense of a bought item leaves the item marked as bought. Undo in "Bought" still works.
- A payday pays one due date per bill. A bill that is already behind stays one behind, and shows as overdue, until the extra month is paid or skipped on Bills.
- A paused bill that is switched on again shows the due dates it missed. Skip the ones that need no payment.
- The assistant was tested with a stand-in for Gemini, not with long live conversations.

## 12. Release status

Last green commit: the commit that adds this section (see `.agents/handoff.md` for its hash). Cycle 3 gate results:

- Typecheck (`./node_modules/.bin/tsc --noEmit`): **PASS** (exit 0).
- Linter (`./node_modules/.bin/eslint .`): **PASS** (exit 0).
- Unit tests (`./node_modules/.bin/vitest run`): **PASS** — 16 test files passed, **309 tests passed** (0 failed).
- Clean production build (`rm -rf .next && nice -n 5 ./node_modules/.bin/next build`): **PASS** — Next.js 15.5.31 compiled and generated all 5 static pages.
- Secret-leak check (`grep -rlE "AIza[0-9A-Za-z_-]{20}|NEXT_PUBLIC_GEMINI|GoogleGenAI" .next/static | wc -l`): **PASS** — 0 matches (did not open `.env.local`).
- Playwright E2E (`nice -n 5 ./node_modules/.bin/playwright test --workers=2`, port 3417, desktop 1280×800 + mobile 375×812): **PASS** — **108 passed, 6 skipped, 0 failed**.
- Dependency audit (`nice -n 5 npm audit --omit=dev`): **PASS** — `found 0 vulnerabilities`.
- Main page loads 233 kB of JavaScript on first visit (Next.js 15 production build); the Gemini SDK is not in any client file.

Still needs the owner:

- push main (fast-forwarded locally on 2026-12-25)
- Set `ASSISTANT_ACCESS_CODE` and `GEMINI_API_KEY` on the host.
- Move the project out of iCloud Drive (`~/Documents`), because iCloud offloads git and `node_modules` files.
- Run a first live test of the assistant against Gemini.

Kept items:

- Branches `t3/dashboard-v2-rebuild` and `t3/ledger-rebuild-csv`.
- Broken ref `refs/heads/release/v2 2`.
