import assert from "node:assert/strict";
import test from "node:test";
import { app, MARKETING_HTML_CACHE } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, init = {}) =>
  app.fetch(new Request(`https://seofixkit.com${path}`, init), { WAITLIST_DB: createTestD1() }, ctx);

test("static marketing HTML is cached briefly and served stale while it revalidates", async () => {
  assert.match(MARKETING_HTML_CACHE, /^private, max-age=\d{1,3}, stale-while-revalidate=\d+$/);
  const maxAge = Number(MARKETING_HTML_CACHE.match(/max-age=(\d+)/)[1]);
  assert.ok(maxAge > 0 && maxAge <= 300, "a short max-age");
  for (const path of ["/privacy", "/methodology", "/check", "/docs", "/blog", "/changelog"]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type") || "", /^text\/html/, path);
    assert.equal(response.headers.get("cache-control"), MARKETING_HTML_CACHE, path);
  }
});

test("personalised pages and the API keep no-store", async () => {
  for (const path of ["/api/beta/session", "/api/account/security", "/v1/audits", "/status"]) {
    const response = await get(path);
    assert.equal(response.headers.get("cache-control"), "no-store", `${path} (${response.status})`);
  }
});
