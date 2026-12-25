// End-to-end suite: Playwright drives the real Worker and database
// (e2e/server.mjs) on a desktop and a phone viewport. Run `npm run test:e2e`.
import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 4321);

/**
 * Quarantined tests (e2e/quarantine.json) are left out of CI's blocking e2e run, and CI runs them in a
 * step of their own that reports without blocking (E2E_QUARANTINE=only). Off CI everything runs.
 */
const QUARANTINE_MODE = process.env.E2E_QUARANTINE || (process.env.CI ? "exclude" : "include");
const quarantined = JSON.parse(readFileSync(new URL("./e2e/quarantine.json", import.meta.url), "utf8")).tests;
const quarantinePattern = quarantined.length
  ? new RegExp(quarantined.map(({ title }) => title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"))
  : /(?!)/;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.mjs",
  ...(QUARANTINE_MODE === "only" ? { grep: quarantinePattern } : {}),
  ...(QUARANTINE_MODE === "exclude" && quarantined.length ? { grepInvert: quarantinePattern } : {}),
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 30_000,
  expect: { timeout: 7_500 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } }
  ],
  webServer: {
    command: "node --import ./test/cloudflare-workers-hooks.mjs e2e/server.mjs",
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    env: { E2E_PORT: String(PORT), E2E_DB_PER_TEST: "required" },
    stdout: "ignore",
    stderr: "pipe"
  }
});
