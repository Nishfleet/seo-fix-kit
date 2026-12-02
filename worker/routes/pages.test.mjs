import assert from "node:assert/strict";
import test from "node:test";
import cloudflareConfig from "../../cloudflare.config.ts";

test("Cloudflare asset routing sends public proof pages through the Worker", () => {
  const runWorkerFirst = cloudflareConfig({ isPreview: false }).worker.assets?.runWorkerFirst;

  assert.equal(
    runWorkerFirst === true || Array.isArray(runWorkerFirst),
    true,
    "run_worker_first must be true or cover the public proof pages"
  );
  if (Array.isArray(runWorkerFirst)) {
    const covered = new Set(runWorkerFirst);
    for (const path of [
      "/demo",
      "/methodology",
      "/pricing",
      "/check",
      "/proof",
      "/support",
      "/terms",
      "/privacy",
      "/small-business-seo-audit",
      "/rendered-vs-static-seo-audit",
      "/ai-answer-readiness",
      "/shopify-seo-audit"
    ]) {
      assert.equal(covered.has(path), true, `${path} must be served by the Worker before SPA assets`);
    }
  }
});
