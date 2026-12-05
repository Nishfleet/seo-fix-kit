// Lab timing budgets: loads /, /check, /pricing and /tools on a throttled phone
// and checks LCP, TBT and CLS against e2e/perf-budgets.json. One worker, so pages
// never compete for CPU. Run `npm run build && npx playwright test -c playwright.perf.config.mjs`.
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 4399);

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.perf.mjs",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  timeout: 60_000,
  use: {
    ...devices["Pixel 7"],
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
  },
  webServer: {
    command: "node --import ./test/cloudflare-workers-hooks.mjs e2e/server.mjs",
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT) },
    stdout: "ignore",
    stderr: "pipe"
  }
});
