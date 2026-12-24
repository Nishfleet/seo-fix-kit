import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { openDuringMaintenance } from "../worker/lib/error-pages.js";
import { runChecks } from "../server/smoke-production.mjs";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ADMIN_TOKEN = "admin-test-token-0123456789";

/** @param {string} path @param {{ env?: Record<string, any>, headers?: Record<string, string>, method?: string }} [options] */
function call(path, { env = {}, headers = {}, method = "GET" } = {}) {
  return app.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers: { accept: "application/json", ...headers } }),
    {
      MAINTENANCE_MODE: "true",
      ADMIN_EXPORT_TOKEN: ADMIN_TOKEN,
      WAITLIST_DB: createTestD1(),
      ASSETS: {
        fetch: () => new Response("<!doctype html><div id=root></div>", { headers: { "content-type": "text/html" } })
      },
      ...env
    },
    { waitUntil() {}, passThroughOnException() {} }
  );
}

test("admin, deep health and the ops endpoints stay reachable during maintenance", async () => {
  const summary = await call("/admin/summary", { headers: { authorization: `Bearer ${ADMIN_TOKEN}` } });
  assert.equal(summary.status, 200);
  assert.equal((await call("/admin/summary")).status, 401, "admin still refuses a request without a token");
  const deep = await (await call("/api/deep-health")).json();
  assert.notEqual(deep.code, "MAINTENANCE");
  assert.equal(typeof deep.ok, "boolean", "deep health answers with its own report");
  assert.equal((await call("/api/ops/report", { method: "POST" })).status, 404, "the ops token check still answers");
  const health = await (await call("/api/health")).json();
  assert.equal(health.maintenance, true);
  assert.equal((await call("/pricing")).status, 503, "the rest of the site is still closed");
  for (const path of [
    "/admin/summary",
    "/admin/fix-requests/abc",
    "/beta/admin",
    "/api/deep-health",
    "/api/ops/report"
  ]) {
    assert.equal(openDuringMaintenance(path), true, path);
  }
  for (const path of ["/admin", "/beta/admin/x", "/api/ops/", "/beta", "/api/deep-health/x"]) {
    assert.equal(openDuringMaintenance(path), false, path);
  }
});

/** @param {{ maintenance: boolean }} options */
function productionDuringMaintenance({ maintenance }) {
  const closed = () => Response.json({ error: "maintenance", code: "MAINTENANCE" }, { status: 503 });
  const routes = {
    "/api/health": () =>
      Response.json({ ok: true, browserRun: true, waitlistDb: true, emailNotifications: true, maintenance }),
    "/api/deep-health": () =>
      Response.json({
        ok: true,
        bindings: { waitlistDb: true },
        billing: { checkoutReady: true, webhookReady: true, webhookSelfTest: true },
        schema: { criticalOk: true }
      }),
    "/check": closed,
    "/mcp": closed,
    "/admin/summary": () => Response.json({ error: "Unauthorized" }, { status: 401 })
  };
  return async (/** @type {string} */ url) => routes[new URL(url).pathname]();
}

test("a deploy smoke during maintenance passes on health and admin, so the deploy is not rolled back", async () => {
  const results = await runChecks({
    base: ORIGIN,
    mode: "deploy",
    fetcher: productionDuringMaintenance({ maintenance: true })
  });
  assert.deepEqual(
    results.map((result) => [result.name, result.ok]),
    [
      ["health", true],
      ["check-page", true],
      ["mcp", true],
      ["admin", true]
    ]
  );
  assert.match(results[1].detail, /maintenance/);
});

test("the deploy smoke still fails a closed /check when maintenance is off, and an admin that answers 503", async () => {
  const results = await runChecks({
    base: ORIGIN,
    mode: "deploy",
    fetcher: productionDuringMaintenance({ maintenance: false })
  });
  assert.deepEqual(
    results.filter((result) => !result.ok).map((result) => result.name),
    ["check-page", "mcp"]
  );
  const closedAdmin = await runChecks({
    base: ORIGIN,
    mode: "deploy",
    fetcher: async (url) =>
      new URL(url).pathname === "/admin/summary"
        ? new Response("", { status: 503 })
        : productionDuringMaintenance({ maintenance: true })(url)
  });
  assert.match(closedAdmin.find((result) => result.name === "admin").detail, /HTTP 503/);
});
