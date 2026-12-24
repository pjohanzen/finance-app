import { defineConfig, devices } from "@playwright/test";

/** Set E2E_PORT when another program already uses this one. */
const PORT = Number(process.env.E2E_PORT) || 3417;

/** Runs against the production build. Build first: `npm run e2e` does both. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "en-PH",
    timezoneId: "Asia/Manila",
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      },
    },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    // Set to empty here, so a real key in .env.local is never used by a test.
    env: { GEMINI_API_KEY: "", ASSISTANT_ACCESS_CODE: "" },
  },
});
