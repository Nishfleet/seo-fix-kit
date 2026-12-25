import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 4321);

export default defineConfig({
  testDir: "e2e/browsers",
  testMatch: "**/*.browsers.mjs",
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 240_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "safari-desktop", use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } } },
    { name: "safari-iphone", use: { ...devices["iPhone 13"] } },
    { name: "safari-iphone-se", use: { ...devices["iPhone SE"] } },
    { name: "safari-ipad", use: { ...devices["iPad Mini"] } },
    { name: "firefox-desktop", use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } } },
    { name: "firefox-narrow", use: { ...devices["Desktop Firefox"], viewport: { width: 1024, height: 768 } } }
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
