import assert from "node:assert/strict";
import test from "node:test";
import { SOCIAL_LEADS_ENABLED } from "../shared/feature-switches.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

test("every /v1 route answers a caller with no API key with 401, whatever the input", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const routes = new Map();
  for (const { method, path } of app.routes) {
    if (path.startsWith("/v1/") && method !== "ALL" && (SOCIAL_LEADS_ENABLED || !path.startsWith("/v1/social-leads")))
      routes.set(`${method} ${path}`, { method, path });
  }
  assert.ok(routes.size > 100, `only ${routes.size} /v1 routes found`);
  const wrong = [];
  for (const [name, { method, path }] of routes) {
    const url = `https://seofixkit.com${path.replace(/:[A-Za-z_]+(\{[^}]*\})?/g, "x")}?kind=nope&period=nope&site=x`;
    const body = ["GET", "HEAD"].includes(method) ? undefined : JSON.stringify({ period: "nope", urls: [], junk: 1 });
    const response = await app.fetch(
      new Request(url, { method, body, headers: body ? { "content-type": "application/json" } : {} }),
      env,
      ctx
    );
    if (response.status !== 401) wrong.push(`${response.status} ${name}`);
  }
  assert.deepEqual(wrong, []);
});
