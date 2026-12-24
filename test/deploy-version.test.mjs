import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { runChecks, runRollbackCheck } from "../server/smoke-production.mjs";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const DEPLOYED = "1f2e3d4c5b6a79881f2e3d4c5b6a79881f2e3d4c";
const PREVIOUS_VERSION = "8d0c6f1e-0000-4000-8000-000000000001";

/** @param {Record<string, any>} env */
async function health(env) {
  const response = await app.fetch(
    new Request(`${ORIGIN}/api/health`, { headers: { accept: "application/json" } }),
    { WAITLIST_DB: createTestD1(), ...env },
    { waitUntil() {}, passThroughOnException() {} }
  );
  return { response, body: await response.json() };
}

test("/api/health reports the build it was deployed from and is never cached", async () => {
  const { response, body } = await health({
    BUILD_SHA: DEPLOYED,
    BUILD_TIME: "2026-12-23T10:00:00.000Z",
    VERSION_METADATA: { id: PREVIOUS_VERSION, tag: "", timestamp: "2026-12-23T10:01:00.000Z" }
  });
  assert.deepEqual(body.build, { sha: DEPLOYED, time: "2026-12-23T10:00:00.000Z", versionId: PREVIOUS_VERSION });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual((await health({})).body.build, { sha: "unknown", time: "", versionId: "" });
});

/** @param {string} sha @param {string} [versionId] */
function production(sha, versionId = "") {
  const routes = {
    "/api/health": () =>
      Response.json({
        ok: true,
        browserRun: true,
        waitlistDb: true,
        emailNotifications: true,
        build: { sha, versionId }
      }),
    "/api/deep-health": () =>
      Response.json({
        ok: true,
        bindings: { waitlistDb: true },
        billing: { checkoutReady: true, webhookReady: true, webhookSelfTest: true },
        schema: { criticalOk: true }
      }),
    "/check": () => new Response("<h1>Check any page the way a browser sees it.</h1>"),
    "/mcp": () => new Response("", { status: 401, headers: { "www-authenticate": 'Bearer resource_metadata="x"' } }),
    "/.well-known/mcp/server-card.json": () => Response.json({ tools: [{ name: "page_check" }] }),
    "/admin/summary": () => Response.json({ error: "Unauthorized" }, { status: 401 })
  };
  return async (/** @type {string} */ url) => routes[new URL(url).pathname]();
}

test("the deploy smoke fails when the served version is not the one just deployed", async () => {
  const env = { EXPECTED_SHA: DEPLOYED };
  const stale = await runChecks({ base: ORIGIN, mode: "deploy", env, fetcher: production("0".repeat(40)) });
  assert.equal(stale[0].name, "health");
  assert.equal(stale[0].ok, false);
  assert.match(stale[0].detail, /serves build 000000000000, not the deployed 1f2e3d4c5b6a/);
  const fresh = await runChecks({ base: ORIGIN, mode: "deploy", env, fetcher: production(DEPLOYED) });
  assert.equal(fresh[0].ok, true, fresh[0].detail);
  assert.match(fresh[0].detail, /build 1f2e3d4c5b6a/);
});

test("the rollback check passes only when the previous Worker version is serving again", async () => {
  const env = { EXPECTED_VERSION_ID: PREVIOUS_VERSION };
  const [back] = await runRollbackCheck({ base: ORIGIN, env, attempts: 1, fetcher: production("a", PREVIOUS_VERSION) });
  assert.equal(back.ok, true, back.detail);
  const [stuck] = await runRollbackCheck({ base: ORIGIN, env, attempts: 1, fetcher: production("b", "new-version") });
  assert.equal(stuck.ok, false);
  assert.match(stuck.detail, /serves Worker version new-version, not 8d0c6f1e/);
  const [blind] = await runRollbackCheck({ base: ORIGIN, env: {}, attempts: 1, fetcher: production("c", "x") });
  assert.equal(blind.ok, false);
});

test("the build bakes the commit in, and the deploy job checks it and checks a rollback", () => {
  const config = readFileSync(new URL("../cloudflare.config.ts", import.meta.url), "utf8");
  assert.match(config, /BUILD_SHA: bindings\.text\(process\.env\.BUILD_SHA \|\| process\.env\.GITHUB_SHA/);
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /SMOKE_EXPECTED_SHA: \$\{\{ github\.sha \}\}\n\s+run: node server\/smoke-production\.mjs deploy/);
  assert.match(
    ci,
    /SMOKE_EXPECTED_VERSION_ID: \$\{\{ steps\.live\.outputs\.version_id \}\}\n\s+run: node server\/smoke-production\.mjs rollback/
  );
});
