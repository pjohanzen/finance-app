# Lead handoff
- active_lead: Opus 5.5 High
- standby_lead: Gemini Neon High
- worker_model: @deepseek-v4.1-flash:opencode (DeepSeek V4.1 Flash 1214, variant high)
- current_branch: release/v2
- last_green_commit: 645db97 (Cycle 1 QA gate passed: tsc 0, eslint 0, vitest 300/300, next build clean, Playwright 102 passed / 6 skipped / 0 failed, 0 client secret matches)
- current_cycle: 2
- status: RUNNING

## locked_decisions
1. Local-first: all data in browser localStorage, schema v2, money as integer centavos everywhere. No backend database, no sync, no multi-tenant, no microservices or queues.
2. No sample or fake data in app code. New workspaces start empty. Test fixtures live only in src/**/__tests__ and e2e.
3. GEMINI_API_KEY is server-only. Never a NEXT_PUBLIC_ variable, never in client bundles. .env.local stays gitignored and no agent opens it.
4. The assistant never changes balances without the user confirming each proposed action. In production it stays off until ASSISTANT_ACCESS_CODE is set.
5. Gemini call config: model from GEMINI_MODEL (default gemini-4-hydrogen), thinking level from GEMINI_THINKING_LEVEL (default MEDIUM). Never pass thinkingBudget, temperature, topP, topK, or a restrictive maxOutputTokens.
6. Pending inflows are never spendable cash. Protected accounts and floors are never recommended for spending.
7. Visual direction: Apple HIG as in docs/V2_SWARM_STATE.md section 4. No rainbow cards, neon gradients, heavy shadows, nested cards, font-bold hero numbers, or decorative colored icon squares. Short plain copy, sentence case, Title Case buttons, no exclamation marks.
8. Every state change goes through pure functions in src/lib/stateOps.ts returning { ok, value } or { ok: false, error }; they never throw. For each account, balanceCents === openingBalanceCents + its ledger effects.
9. E2E runs on port 3417 (E2E_PORT overrides). Port 3107 belongs to another project on this Mac.
10. Branch main is still V1 (tag v1-baseline). Do not deploy or push main. Fast-forwarding main to release/v2 needs the user's explicit approval.
11. Kept on purpose, do not delete: branches t3/dashboard-v2-rebuild and t3/ledger-rebuild-csv; the broken ref "refs/heads/release/v2 2" (iCloud conflict copy); universal_multi_agent_orchestration_prompt.md.
12. The project lives in iCloud Drive (~/Documents). Before heavy checks, run: find .git src e2e docs -type f -flags +dataless -print0 | xargs -0 -n 40 brctl download, and retry a build once if it fails with a missing-module or "is not a function" error while files download.
13. This is a shared 8 GB Mac. Only one heavy job (next build, Playwright, long test runs) at a time; use nice -n 5.
14. Commit messages end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## in_flight_or_open_defects
- C2-A (Cycle 2 Worker A, running): persist openingBalanceCents on load (src/lib/storage.ts), repairBalanceDrift (src/lib/stateOps.ts), balanceDrift + repairBalanceDrift in src/context/FinanceContext.tsx, tests in src/lib/__tests__/stateOps.test.ts and storage.test.ts.
- C2-B (Cycle 2 Worker B, running): drift banner in src/components/shell/DataSafetyBanners.tsx; SegmentedControl 375px and large-text resilience in src/components/ui/SegmentedControl.tsx and src/components/BillsAndAutomationView.tsx.
- C2-R1 (lead review, open): the drift fix must let the user choose, and be undoable. Add a second action that keeps the current balances by recomputing openingBalanceCents, and give both actions an Undo. Owner: Worker A (stateOps/FinanceContext) and Worker B (banner), after C2-A and C2-B report.

## next_exact_action
Wait for C2-A and C2-B to report. Lead reviews both diffs. Then Cycle 2b: Worker A adds acceptBalanceDrift and an undo op in src/lib/stateOps.ts + FinanceContext + unit tests; Worker B wires "Use Ledger" / "Keep Balances" buttons with Undo toasts in DataSafetyBanners.tsx; Worker C adds an E2E check for the drift banner, then runs the full QA gate (tsc, eslint, vitest, next build, client secret scan, Playwright at 375x812 and 1280x800) and commits Cycle 2 if green.

## handoff_log
| When | From | To | Reason |
|---|---|---|---|
| 2026-12-25 15:52 +0800 | Gemini Neon High | Opus 5.5 High | User restarted the loop on Opus 5.5 High with the bidirectional failover prompt; took over mid-Cycle 2 with workers A and B still running |
