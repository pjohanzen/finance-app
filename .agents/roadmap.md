# Payday Router V2 — Prioritized Backlog

Grounded in the Cycle 0 audit on branch `release/v2` (commit `e52da0d`).

## P0 — Stability & Build Health

- [x] Verify the full QA gate on `release/v2`: `typecheck`, `lint`, `vitest`, `next build`, and Playwright E2E at `375×812` and `1280×800`.
- [x] Prune the stale prunable `qa` git worktree.
- [x] Document the iCloud Drive offload risk (project living under `~/Documents`, iCloud moving files under disk pressure and creating conflict copies). *(Documented in `docs/V2_SWARM_STATE.md` §10; docs update owned by Lead.)*

## P1 — Core Functionality & Production Readiness

- [x] **[Cycle 1 · Worker A]** Harden CSV spreadsheet formula-injection escaping (`defuse` / `undefuse`) in `src/lib/ledgerCsv.ts` for cells starting with `\n` (line feed) or full-width formula prefixes (`\uFF1D`, `\uFF0B`, `\uFF0D`, `\uFF20`), preserving lossless export -> import round-trip.
- [x] **[Cycle 1 · Worker B]** Add live floor-breach and negative-balance warning preview inside Ledger Edit Entry (`src/components/ledger/EntrySheet.tsx`) before saving.
- [x] **[Cycle 2]** Detect and surface persisted balance drift (`findBalanceDrift`) on app load/hydration with an actionable reconciliation notice in `DataSafetyBanners` / `FinanceContext`.

## P2 — UI/UX & Multi-Device Polish

- [x] **[Cycle 1 · Worker B]** Stack date fields cleanly on `< sm` mobile viewports (`375px` iOS Safari) in `QuickLogSheet.tsx`, `EntrySheet.tsx`, and `LedgerFilterBar.tsx` so native date pickers never clip.
- [x] **[Cycle 2]** Verify and harden 3-tab Bills `SegmentedControl` wrapping / large-text resilience at `375px`.
- [x] Optional: load the assistant drawer and rarely used sheets on demand to cut the 233 kB first load. Skipped (owner decision 2026-12-25: ship V2 as-is)

## P3 — Performance, Tests & Hardening

- [x] **[Cycle 1/2 · Worker C]** Expand E2E and unit coverage for Cycle 1 and Cycle 2 fixes. *(Cycle 1 coverage complete: CSV escaping unit tests and Edit Entry live-warning E2E test; Cycle 2 coverage complete: drift banner E2E spec in `e2e/drift.spec.ts` and stateOps/storage/stateMachine unit tests.)*
- [x] **[Cycle 1/2 · Worker C]** Verify zero client-bundle secret leaks.
- [x] **[Cycle 1/2 · Worker C]** Update `docs/V2_SWARM_STATE.md` final checkboxes and accepted limitations. *(Cycle 2 added the improvement-cycles findings table and removed the fixed §11 bullets.)*
- [x] **[Cycle 3]** Dead code removed (`ProposedActionType`), runbook and `.env.example` verified, release status written.
