import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { app } from "../worker/index.js";
import { OPENAPI } from "../shared/openapi.js";
import { WEBHOOK_EVENTS } from "../shared/webhook-events.js";
import { VERSION, ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { SDK_FILES } from "../server/generate-sdk.js";
import { sdkOperations } from "../shared/sdk-generator.js";
import { createTestD1 } from "./support/d1.mjs";
import { SOCIAL_LEADS_ENABLED } from "../shared/feature-switches.js";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: createTestD1() }, ctx);
const WORKER_ONLY = SOCIAL_LEADS_ENABLED ? /\/batches\// : /\/batches\/|\/social-leads/;

const API_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

function workerRoutes() {
  return app.routes
    .filter((entry) => API_METHODS.has(entry.method) && entry.path.startsWith("/v1/"))
    .map((entry) => `${entry.method.toLowerCase()} ${entry.path.replace(/:(\w+)/g, "{}")}`)
    .filter((route) => !WORKER_ONLY.test(route));
}

test("the OpenAPI spec documents every public /v1 route and nothing else", async () => {
  const documented = sdkOperations(OPENAPI).map(
    (operation) => `${operation.method.toLowerCase()} ${operation.path.replace(/\{\w+\}/g, "{}")}`
  );
  assert.deepEqual([...documented].sort(), [...new Set(workerRoutes())].sort());
  const ids = documented.map((_, index) => sdkOperations(OPENAPI)[index].id);
  assert.equal(new Set(ids).size, ids.length, "operationIds are unique");
  assert.equal(OPENAPI.info.version, VERSION);
  const refs = [...JSON.stringify(OPENAPI).matchAll(/"\$ref":"#\/components\/(\w+)\/(\w+)"/g)];
  for (const [, group, name] of refs) assert.ok(OPENAPI.components[group]?.[name], `${group}/${name} exists`);
  for (const operation of sdkOperations(OPENAPI)) {
    for (const name of operation.path.match(/\{(\w+)\}/g) || []) {
      assert.ok(operation.pathParams.includes(name.slice(1, -1)), `${operation.id} declares ${name}`);
    }
  }
});

test("/openapi.json and the API reference page serve the spec, and the SDKs are generated from it", async () => {
  const response = await get("/openapi.json");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const served = await response.json();
  assert.equal(served.openapi, "3.1.0");
  assert.deepEqual(Object.keys(served.paths), Object.keys(OPENAPI.paths));
  const page = await get("/docs/api");
  assert.equal(page.status, 200);
  const html = await page.text();
  for (const operation of sdkOperations(OPENAPI)) assert.ok(html.includes(`id="${operation.id}"`), operation.id);
  assert.ok(ROOT_PUBLIC_PATHS.includes("/docs/api"));
  assert.match(await (await get("/llms.txt")).text(), /\/openapi\.json/);
  for (const [file, build] of Object.entries(SDK_FILES)) {
    const committed = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.equal(committed, await build(), `${file} is stale: run npm run sdk`);
  }
});

test("the JavaScript SDK sends the key, fills path and query parameters, and throws API errors", async () => {
  const { SeoFixKit, SeoFixKitError } = await import("../integrations/sdk-js/index.js");
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("missing"))
      return new Response(JSON.stringify({ error: "Audit not found.", code: "NOT_FOUND" }), { status: 404 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const seo = new SeoFixKit({ apiKey: "sfk_live_test", baseUrl: "https://api.test/", fetch });
  await seo.createAudit({ url: "https://example.com/" });
  await seo.getAuditIssues({ audit_id: "a b" });
  assert.equal(calls[0].url, "https://api.test/v1/audits");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer sfk_live_test");
  assert.deepEqual(JSON.parse(calls[0].init.body), { url: "https://example.com/" });
  assert.equal(calls[1].url, "https://api.test/v1/audits/a%20b/issues");
  const query = sdkOperations(OPENAPI).find(
    (operation) => operation.queryParams.length && !operation.pathParams.length
  );
  await seo[query.id]({ [query.queryParams[0]]: "x y" });
  assert.match(calls[2].url, new RegExp(`\\?${query.queryParams[0]}=x\\+y`));
  await assert.rejects(seo.getAudit({ audit_id: "missing" }), (error) => {
    assert.ok(error instanceof SeoFixKitError);
    assert.equal(error.status, 404);
    assert.equal(error.code, "NOT_FOUND");
    return true;
  });
  assert.throws(() => seo.getAudit({}), /audit_id is required/);
});

test("every webhook event has a documented payload, and rank.dropped shows its Google update fields", () => {
  assert.deepEqual(Object.keys(OPENAPI.webhooks), [...WEBHOOK_EVENTS]);
  for (const event of WEBHOOK_EVENTS) {
    const body = OPENAPI.webhooks[event].post.requestBody.content["application/json"];
    assert.equal(body.schema.$ref, "#/components/schemas/WebhookDelivery", event);
    assert.equal(body.example.event, event);
    assert.ok(body.example.data && Object.keys(body.example.data).length > 0, `${event} has no sample data`);
  }
  const drop = OPENAPI.webhooks["rank.dropped"].post.requestBody.content["application/json"].example.data;
  assert.ok(drop.google_update?.name && Array.isArray(drop.google_updates));
  assert.ok(OPENAPI.components.schemas.WebhookDelivery);
});
