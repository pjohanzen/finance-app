# Payday Router

A local-first personal finance app for planning payday-to-payday cash flow. Track accounts and savings stashes, split each payout through a configurable waterfall of rules, and keep bills, spending pace, planned purchases, and pending inflows in view — without connecting a bank.

All financial data stays in the browser's `localStorage`. There is no sign-up, database, or bank integration; an optional server route proxies assistant requests to Google Gemini.

![Next.js 15](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Vitest 3](https://img.shields.io/badge/Vitest-3-6E9F18?logo=vitest&logoColor=white)
![Playwright 1.66](https://img.shields.io/badge/Playwright-1.66-2EAD33?logo=playwright&logoColor=white)
![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-5FA04E?logo=nodedotjs&logoColor=white)

## Key Features

- **Dashboard** — total, spendable, and protected cash; daily spending pace to the next payday; protected-floor and outflow alerts; account groups; recent activity.
- **Payday Router** — priority-ordered waterfall split (bills total, fixed amount, percent of net, percent of remaining, remainder) with due-bill funding, a step-by-step checklist, saved and reopenable runs, and payout amount extraction from pasted email text.
- **Ledger** — expenses, income, transfers, bill payments, and balance adjustments; search, filters, and filtered totals; editing, deletion, and single-step Undo; balance-drift detection and resolution; CSV export of filtered rows and all-or-nothing CSV import with validation and formula-injection protection.
- **Planned & Inflows** — what-if purchase evaluation against discretionary and daily balances without spending protected reserves or account floors; planned purchases bought across multiple accounts with splits and Undo; pending inflows kept out of spendable cash and daily pace until received.
- **Bills & Subscriptions** — monthly and annual bills grouped by cutoff; installments with remaining months; due-date tracking; paid and skipped occurrences; per-cutoff payment plan and allocation rules; Google Apps Script generator that reads payroll email in Gmail and emails the scheduled split (runs in the user's own Google account).
- **Backup & data safety** — JSON backup download, copy, and restore from file or pasted text with Undo; schema migration from v1 to v2; preservation of unreadable stored data; cross-tab synchronization; storage persistence request where supported.
- **Interface & accessibility** — responsive desktop sidebar and mobile tab bar; light and dark themes applied before first paint; keyboard shortcuts (`N` for quick log, `Ctrl/⌘ + K` for assistant); skip link, focus management, focus recovery, and reduced-motion support.
- **Optional Gemini assistant** — server-only API key, production access-code gate with timing-safe comparison, same-origin and JSON content-type checks, request and message size limits, and structured action proposals that require explicit confirmation before any data changes.

## Tech Stack & Architecture

| Layer | Technology | Notes |
| --- | --- | --- |
| Framework | Next.js 15 (App Router), React 19, TypeScript 5.8 (strict) | Single client workspace with hash-based view routing |
| Styling | Tailwind CSS 4, CSS custom properties | Dark and light themes; responsive mobile-first layout |
| Motion & icons | Framer Motion, Lucide React | Modal and sheet transitions, undo toasts, icons |
| State | React Context + pure functions in `src/lib/stateOps.ts` | Every mutation returns `{ ok: true, state, value }` or `{ ok: false, error }` |
| Persistence | Browser `localStorage` | Schema v2 with migration, unreadable-data quarantine, backup JSON, cross-tab sync |
| Server API | Next.js Route Handler `src/app/api/assistant/route.ts` | Gemini proxy via `@google/genai`; no server-side persistence |
| Testing | Vitest 3, Playwright 1.66 | Unit/component tests in `src/**/__tests__`; E2E in `e2e/` |

### Architecture notes

- **Money handling:** all amounts are stored and calculated as integer cents in pure modules under `src/lib/` (allocation, schedules, ledger, CSV, purchase evaluation). Input parsing works on digit strings to avoid floating-point rounding.
- **State flow:** `src/context/FinanceContext.tsx` binds pure operations from `src/lib/stateOps.ts`, validates and migrates persisted state, and saves back to `localStorage`.
- **Assistant route:** `GET /api/assistant` reports whether a key is configured and which access mode is active without returning credentials. `POST /api/assistant` accepts same-origin JSON only, enforces body (`200,000` chars) and message (`20,000` chars) limits, checks `ASSISTANT_ACCESS_CODE` when configured (and locks the route in production without one), sends a read-only snapshot of the user's finance state to Gemini, and returns a reply plus proposed actions for confirmation in the UI. Upstream quota errors are mapped to `429 RATE_LIMITED`, and provider error details stay on the server.
- **Security headers:** `next.config.ts` applies a Content Security Policy restricted to same-origin connections, plus `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` headers.

## Getting Started

### Prerequisites

- Node.js 22 or newer (`engines.node >= 22`)
- npm (a `package-lock.json` is included for reproducible installs)

### Setup

```bash
git clone https://github.com/pjohanzen/finance-app.git
cd finance-app
npm install
cp .env.example .env.local
npm run dev
```

Open `http://127.0.0.1:3000`. The development script binds to `127.0.0.1` only.

The app starts empty. You can use the optional starter layout, build accounts and rules manually, or restore a backup file.

### Environment Variables

All settings are optional; the core app works without any of them. Server-side values must not use a `NEXT_PUBLIC_` prefix.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For the assistant | None | Google AI Studio key, read on the server only. The assistant stays off without it. |
| `GEMINI_MODEL` | No | `gemini-4-hydrogen` | Gemini model name, server only. |
| `GEMINI_THINKING_LEVEL` | No | `MEDIUM` | `LOW`, `MEDIUM`, `HIGH`, or `XHIGH`; invalid values fall back to `MEDIUM`. |
| `ASSISTANT_ACCESS_CODE` | For the assistant in production | None | Server-side access code checked with a timing-safe hash comparison. Without it, the assistant is locked in production. |
| `E2E_PORT` | No (test only) | `3417` | Port for Playwright's production server; read from the shell, not `.env.local`. |
| `E2E_WORKERS` | No (test only) | `2` | Playwright worker count; read from the shell, not `.env.local`. |

### Production build

```bash
npm run build
npm start
```

Set environment variables on the host (not in a committed file). In production, the assistant requires both `GEMINI_API_KEY` and `ASSISTANT_ACCESS_CODE`.

## Project Structure

```text
.
├── e2e/                          # Playwright end-to-end specs and fixtures
├── src/
│   ├── app/                      # App Router shell, layout, styles, error/loading routes
│   │   └── api/assistant/        # Gemini proxy route handler
│   ├── components/
│   │   ├── ai/                   # Assistant drawer, access-code form, action proposal cards
│   │   ├── bills/                # Bill, cutoff, payment, plan, rule and email-script UI
│   │   ├── dashboard/            # Cash, pace, payday, alerts and activity cards
│   │   ├── ledger/               # Entry list, filters, import/export, spreadsheet helpers
│   │   ├── onboarding/           # Starter setup sheet
│   │   ├── payday/               # Payday planner, checklist and history
│   │   ├── planned/              # Planned purchases, inflows, splits, what-if checker
│   │   ├── shell/                # Loading, crash and data-safety banners
│   │   └── ui/                   # Buttons, fields, modals, money, motion, toasts
│   ├── context/                  # Finance state provider and undo-toast context
│   ├── lib/                      # Pure domain logic, storage, CSV, parsing and AI helpers
│   │   ├── ai/                   # Gemini provider, request guard, snapshot builder, access code
│   │   └── __tests__/            # Vitest unit tests
│   └── types/                    # Domain types and schema version
├── .env.example
├── package.json
├── next.config.ts
├── playwright.config.ts
├── vitest.config.ts
├── tsconfig.json
├── eslint.config.mjs
└── postcss.config.mjs
```

## Scripts & Quality Checks

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server on `127.0.0.1` (port 3000) |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint 9 over the repository |
| `npm run typecheck` | TypeScript check with `tsc --noEmit` |
| `npm test` | Run the Vitest suite once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run e2e` | Production build, then Playwright E2E at desktop (1280×800) and mobile (375×812) viewports |
| `npm run check` | `typecheck` → `lint` → `test` → `e2e` |

The first E2E run needs a Chromium browser:

```bash
npx playwright install chromium
```

Playwright starts its own production server on port `3417` with `GEMINI_API_KEY` and `ASSISTANT_ACCESS_CODE` set to empty strings, so tests never use real credentials.

## License & Notes

- **License:** No license file is included in this repository. All rights reserved.
- **Data storage:** Data is saved in the current browser's `localStorage`. Another browser or device will not see it, and clearing site data erases it. Download a backup from Settings & Backup regularly.
- **AI assistant:** Optional and disabled by default. When enabled, each request sends the finance snapshot described above to Google Gemini. Assistant output is informational only and is not financial advice; proposed entries are saved only after explicit confirmation.
- **Not affiliated** with any bank, financial institution, or Google.
