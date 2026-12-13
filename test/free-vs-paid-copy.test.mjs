import { test } from "node:test";
import assert from "node:assert/strict";
import { checkHtml } from "../worker/routes/public-check.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const origin = "https://seofixkit.com";

test("with teaser reports on, the free check page never promises fixes it won't show", () => {
  const html = checkHtml(origin, { teaser: true });
  assert.doesNotMatch(html, /each with a (concrete )?fix/);
  assert.doesNotMatch(html, /SEO problems with fixes/);
  assert.match(html, /where the real problems are/);
  assert.match(html, /evidence and fix come with a Fix Pack or a plan/);
});

test("with teaser reports off, the free check page says it shows each fix", () => {
  const html = checkHtml(origin, { teaser: false });
  assert.match(html, /each with a concrete fix/);
  assert.doesNotMatch(html, /where the real problems are/);
});

test("the check form note fits a page you don't own, since the result offers a competitor comparison", () => {
  const html = checkHtml(origin);
  assert.doesNotMatch(html, /Use only pages you own/);
  assert.match(html, /Check public pages only, and never use it to load-test a site\./);
});

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, env = {}) =>
  app.fetch(new Request(`${origin}${path}`), { WAITLIST_DB: createTestD1(), ...env }, ctx);

test("the /check route follows the teaser setting, and llms.txt matches the teaser model", async () => {
  const teaserPage = await (await get("/check", { SEOFIXKIT_TEASER_REPORTS: "true" })).text();
  assert.match(teaserPage, /where the real problems are/);
  const openPage = await (await get("/check")).text();
  assert.match(openPage, /each with a concrete fix/);
  const llms = await (await get("/llms.txt")).text();
  assert.doesNotMatch(llms, /real problems with fixes/);
});

test("the pricing FAQ compares approaches without naming or pricing another company's product", async () => {
  const html = await (await get("/pricing", { SEOFIXKIT_TEASER_REPORTS: "true" })).text();
  assert.doesNotMatch(html, /GEO Auditor/);
  assert.match(html, /an AI agent applies every fix in one command/);
});
