import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createAuditEngine } from "../../shared/audit-engine.js";
import { launchAuditBrowser } from "./playwright-browser.js";

const AXE_SOURCE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

/** @param {Parameters<typeof createAuditEngine>[0]} [overrides] */
export function localAuditEngine(overrides = {}) {
  return createAuditEngine({
    launchBrowser: launchAuditBrowser,
    pagespeedApiKey: process.env.GOOGLE_PAGESPEED_API_KEY || process.env.PAGESPEED_API_KEY || "",
    pagespeedDisabled: process.env.SEOFIXKIT_PAGESPEED_DISABLED === "1",
    allowLocalAudits: true,
    axeSource: AXE_SOURCE,
    ...overrides
  });
}

const engine = localAuditEngine();

export function auditUrl(inputUrl, options = {}) {
  return engine.auditUrl(inputUrl, options);
}
