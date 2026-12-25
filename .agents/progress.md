# Payday Router V2 — Swarm Progress

## Governance

- Branch: `release/v2` (audit baseline commit `e52da0d`)
- Lead: Gemini Neon High
- Active workers: DeepSeek V4.1 Flash 1214 High (Workers A, B, C)
- Baseline unit tests: 289 passing

## Cycle 0 — Audit (Complete)

- Audited `release/v2` at commit `e52da0d`.
- Baseline unit test count: 289.
- Confirmed open P0 tasks: full QA gate verification (`typecheck`, `lint`, `vitest`, `next build`, Playwright E2E at `375×812` and `1280×800`), stale `qa` worktree pruning, and iCloud Drive offload risk documentation.
- Identified P1 fixes: CSV formula-injection escaping gaps for leading `\n` and full-width formula prefixes (`\uFF1D`, `\uFF0B`, `\uFF0D`, `\uFF20`); live floor-breach/negative-balance warning in Edit Entry; persisted balance drift detection on load.
- Identified P2 fixes: mobile date-field stacking on `< sm` viewports, and 3-tab Bills `SegmentedControl` large-text/wrapping check at `375px`.
- Identified P3 work: expanded E2E/unit coverage, client-bundle secret leak check, and final `docs/V2_SWARM_STATE.md` updates.

## Cycle 1 — Complete (QA Gate Passed)

- **[Worker A · Backend / Data / Security]** Complete: hardened CSV `defuse` / `undefuse` escaping in `src/lib/ledgerCsv.ts` for leading `\n` and full-width formula prefixes (`\uFF1D`, `\uFF0B`, `\uFF0D`, `\uFF20`), with lossless round-trip and unit coverage in `src/lib/__tests__/ledgerCsv.test.ts`.
- **[Worker B · UI/UX]** Complete: live floor-breach and negative-balance preview in `EntrySheet.tsx` (warning text plus `Save Anyway`), and mobile date-field stacking (`grid-cols-1 sm:grid-cols-2` / `col-span-2 sm:col-span-1`) in `QuickLogSheet.tsx`, `EntrySheet.tsx`, and `LedgerFilterBar.tsx`.
- **[Worker C · QA / Release]** Complete:
  - Added focused E2E test in `e2e/ledger.spec.ts` (`with entries` describe, after the existing edit test) verifying the live overdraft warning, `Save Changes` → `Save Anyway` switch, warning clearing when the amount is lowered, and persistence after `Save Anyway` (`daily_expense` balance `-10_000` centavos).
  - Pruned stale `qa` worktree. `git worktree prune` alone did not remove it because its directory still existed; removed with `git worktree remove --force` at `/Users/pjohanzen/.t3/worktrees/Finance app/qa` (HEAD `460359e`, already an ancestor of `release/v2`; only stale/merged files remained). `git worktree list` now shows only `/Users/pjohanzen/Documents/stuff/Finance app  e52da0d [release/v2]` before this commit.
  - Full QA gate results:
    - Typecheck (`./node_modules/.bin/tsc --noEmit`): **PASS** (exit 0).
    - Linter (`./node_modules/.bin/eslint src e2e`): **PASS** (exit 0, 0 errors/warnings).
    - Unit tests (`./node_modules/.bin/vitest run`): **PASS** — 16 test files passed, **300 tests passed** (0 failed).
    - Production build (`./node_modules/.bin/next build`): **PASS** — Next.js 15.5.31 compiled and generated all 5 static pages; routes `/`, `/_not-found`, `/api/assistant`, `/icon.svg`. Note: first attempt failed immediately with `(0 , _css.css) is not a function` while iCloud was materializing `node_modules`; immediate retry compiled cleanly.
    - Secret-leak check (`.next/static`, 24 files): **PASS** — 0 matches for `NEXT_PUBLIC_GEMINI`, `AIza`, and `AQ.` (did not open `.env.local`).
    - Playwright E2E (`./node_modules/.bin/playwright test --workers=1`, `E2E_PORT=3417`, desktop `1280×800` + mobile `375×812`): **PASS** — **102 passed, 6 skipped, 0 failed** (3 mobile-skipped layout tests that set their own viewports, 3 mobile-skipped keyboard-only shell tests).
  - Cycle 1 commit created on `release/v2` (Worker A/B/C changes + updated `.agents/`).
- **[Cycle 2 · Ready to start]** Persisted balance drift detection (`findBalanceDrift`) on load with reconciliation notice in `DataSafetyBanners` / `FinanceContext`; 3-tab Bills `SegmentedControl` resilience at `375px`; Cycle 2 test coverage; final `docs/V2_SWARM_STATE.md` checkbox/limitation updates owned by Lead.

## Cycle 2 — In progress (lead handoff)
- Lead changed from Gemini Neon High to Opus 5.5 High at 2026-12-25 15:52 +0800. Workers A and B kept running.
- Lead review of Worker A's diff: approach accepted (keep saved opening balances so drift stays visible across reloads). Open item C2-R1: give the user a choice between the ledger and the current balances, both undoable.

## Cycle 2 — Complete (QA gate passed)

- **[Worker A]** `src/lib/storage.ts` keeps a saved `openingBalanceCents` on load so drift stays visible after reload; `repairBalanceDrift`, `acceptBalanceDrift`, and `undoBalanceDriftFix` in `src/lib/stateOps.ts` with FinanceContext bindings, unit tests, and random-sequence steps.
- **[Worker B]** `DataSafetyBanners.tsx` warning with "Use Entries" / "Keep Balances" buttons and Undo toasts; `SegmentedControl.tsx` / `BillsAndAutomationView.tsx` tabs wrap instead of clipping at 375px with large text.
- **[Worker C · QA / Release]** Added `e2e/drift.spec.ts` (3 tests covering clean workspace, Use Entries + Undo + reload persistence, Keep Balances + opening-balance shift + quiet reload). Focused run `./node_modules/.bin/playwright test e2e/drift.spec.ts --workers=1`: **PASS** — 6 passed (desktop + mobile).
- Full QA gate results:
  - Typecheck (`./node_modules/.bin/tsc --noEmit`): **PASS** (exit 0).
  - Linter (`./node_modules/.bin/eslint .`): **PASS** (exit 0).
  - Unit tests (`./node_modules/.bin/vitest run`): **PASS** — 16 test files passed, **309 tests passed** (0 failed).
  - Clean production build (`rm -rf .next && nice -n 5 ./node_modules/.bin/next build`): **PASS** — Next.js 15.5.31 compiled and generated all 5 static pages.
  - Secret-leak check (`grep -rlE "AIza[0-9A-Za-z_-]{20}|NEXT_PUBLIC_GEMINI" .next/static | wc -l`): **PASS** — 0 matches (did not open `.env.local`).
  - Playwright E2E (`nice -n 5 ./node_modules/.bin/playwright test --workers=2`, port 3417, desktop 1280×800 + mobile 375×812): **PASS** — **108 passed, 6 skipped, 0 failed**.
  - Dependency audit (`nice -n 5 npm audit --omit=dev`): **PASS** — `found 0 vulnerabilities`.
  - `git diff --stat` / `git status --short`: only Cycle 2 files plus Worker C's `e2e/drift.spec.ts`, docs, and `.agents/` updates; untracked `universal_multi_agent_orchestration_prompt.md` left untouched and unstaged.
- Cycle 2 commit created on `release/v2`.

## Cycle 3 — Complete (QA gate passed)

- **[Worker C · QA / Release]** Full QA gate results:
  - Typecheck (`./node_modules/.bin/tsc --noEmit`): **PASS** (exit 0).
  - Linter (`./node_modules/.bin/eslint .`): **PASS** (exit 0).
  - Unit tests (`./node_modules/.bin/vitest run`): **PASS** — 16 test files passed, **309 tests passed** (0 failed).
  - Clean production build (`rm -rf .next && nice -n 5 ./node_modules/.bin/next build`): **PASS** — Next.js 15.5.31 compiled and generated all 5 static pages. Routes: `/` (56.4 kB, 233 kB First Load JS), `/_not-found` (128 B, 103 kB), `/api/assistant` (128 B, 103 kB), `/icon.svg` (0 B); shared First Load JS 103 kB.
  - Secret-leak check (`grep -rlE "AIza[0-9A-Za-z_-]{20}|NEXT_PUBLIC_GEMINI|GoogleGenAI" .next/static | wc -l`): **PASS** — 0 matches (did not open `.env.local`).
  - Playwright E2E (`nice -n 5 ./node_modules/.bin/playwright test --workers=2`, port 3417, desktop 1280×800 + mobile 375×812): **PASS** — **108 passed, 6 skipped, 0 failed**.
  - Dependency audit (`nice -n 5 npm audit --omit=dev`): **PASS** — `found 0 vulnerabilities`.
  - Bundle measurement: main page loads 233 kB of JavaScript on first visit (Next.js 15 production build); the Gemini SDK is not in any client file.
  - `git diff --stat` / `git status --short`: only the four Cycle 3 files (`.env.example`, `README.md`, `docs/V2_SWARM_STATE.md`, `src/lib/ai/types.ts`); untracked `universal_multi_agent_orchestration_prompt.md` left untouched and unstaged.
- Cycle 3 commit created on `release/v2`.

## Release — main fast-forwarded locally

- 2026-12-25 16:57 +0800: with the owner's approval, `release/v2` recorded the local release and `main` was fast-forwarded locally (main moves from a9fdece to this commit), not pushed. Lazy-loading optimization skipped by owner decision; V2 ships as-is.

