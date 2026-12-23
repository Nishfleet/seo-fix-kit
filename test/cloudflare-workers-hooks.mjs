import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

register("./cloudflare-workers-stub.mjs", import.meta.url);

const MARKER_PREFIX = "seo-fix-kit-browser-check-";

/** @description Claims the one browser check for this test run, keyed by the runner's pid, and removes the claims of
 * runs that have ended. Only the test file process that wins the claim runs the check. */
function claimBrowserCheck() {
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith(MARKER_PREFIX)) continue;
    try {
      process.kill(Number(name.slice(MARKER_PREFIX.length)), 0);
    } catch (error) {
      if (error?.code === "ESRCH") rmSync(join(tmpdir(), name), { force: true });
    }
  }
  try {
    writeFileSync(join(tmpdir(), `${MARKER_PREFIX}${process.ppid}`), "", { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

/** @description Starts the headless Chromium that the audit engine and page tests use, once per test run. When it
 * cannot start, those tests fail with the customer-facing "check couldn't run" copy, which hides the cause, so the
 * cause is printed in the test output instead. Customer copy is unchanged. */
async function browserPreflight() {
  let reason = "";
  try {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true, timeout: 20_000 });
    await browser.close();
  } catch (error) {
    reason = String(error?.message || error)
      .split("\n")
      .find((line) => line.trim())
      .trim();
  }
  if (!reason) return;
  process.stderr.write(
    [
      "Test setup: headless Chromium could not start, so every browser and audit-engine test will fail with",
      `"The check couldn't run right now". Cause: ${reason}`,
      "Fix: run `npx playwright install chromium`, or set PLAYWRIGHT_BROWSERS_PATH to where it is installed.",
      ""
    ].join("\n")
  );
}

if (process.env.NODE_TEST_CONTEXT && claimBrowserCheck()) await browserPreflight();
