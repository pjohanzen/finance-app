# Payday Router

A personal finance app for one person: track accounts and stashes, split each payday by your own rules, and keep bills and savings floors on course. Built for a Philippine peso, semi-monthly setup (MariBank, GoTyme, UnionBank), and usable with any banks, pay dates, and currency.

All data stays in your browser. There is no database, no sign-up, and no bank connection.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev        # http://localhost:3000
```

The development server answers only on this computer. To try it on your phone, set `ASSISTANT_ACCESS_CODE` first, then run `npx next dev`.

The app starts empty. Choose the 3-bank layout, build your own, or restore a backup.

## What it does

| View | |
|---|---|
| Dashboard | Total, free, and protected cash; daily amount until the next payday; floor warnings; accounts by bank |
| Payday Router | Splits a payout in order (savings first), then logs it in one click or step by step |
| Ledger | Every entry, with filters, editing, undo, and CSV export and import |
| Planned & Inflows | What-if check for purchases; money on the way, kept apart from cash |
| Bills & Subscriptions | Bills by cutoff, annual renewals, installments, pay dates, split rules, Gmail script |

## Your data

- It is saved in this browser's `localStorage`. Another browser or device does not see it.
- Clearing site data erases it. Safari can also clear it after a week without a visit, unless the app is on your Home Screen. Download a backup from **Settings & Backup** regularly.
- A new address (for example, moving from localhost to a hosted copy) starts empty. Move your data with a backup file.

## Assistant (optional)

Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. The key stays on the server. Each message sends your account names, balances, bills, and planned items to Google Gemini. The assistant only suggests entries; nothing is saved until you confirm.

| Variable | Needed | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | For the assistant | Google AI Studio key |
| `ASSISTANT_ACCESS_CODE` | For the assistant in production | Stops strangers from using your key. Without it the assistant stays off in production |
| `GEMINI_MODEL` | No | Default `gemini-4-hydrogen` |
| `GEMINI_THINKING_LEVEL` | No | `LOW`, `MEDIUM` (default), `HIGH`, `XHIGH` |

## Deploy

Any host that runs Next.js 15 on Node 22 works.

1. `main` still holds version 1, which does not protect your Gemini key. Only the owner decides when to replace it. When ready: `git switch main && git merge --ff-only release/v2`, then push.
2. On the host, set `GEMINI_API_KEY` (server-only) and `ASSISTANT_ACCESS_CODE` as environment variables. Create a code with `openssl rand -base64 24`. Without both, the assistant stays off in production. On Vercel, import the repository and add them under Environment Variables; no build settings are needed.
3. Elsewhere, run `npm ci`, `npm run build`, then `npm start`.
4. Data lives in each browser and does not move to a new address by itself. Make a backup in Settings on the old address and restore it on the new one. Safari may clear site data after 7 days without a visit unless the app is added to the Home Screen.

## Checks

```bash
npm run typecheck
npm run lint
npm test           # unit and property tests
npm run e2e        # production build, then Playwright at 1280×800 and 375×812
npm run check      # all of the above
```

The first E2E run needs a browser: `npx playwright install chromium`.

How the code is organised, and the rules money must follow, are in [docs/V2_SWARM_STATE.md](docs/V2_SWARM_STATE.md).
