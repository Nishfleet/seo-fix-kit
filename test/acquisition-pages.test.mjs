import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { COMPARISONS } from "../shared/acquisition-pages.js";
import { ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: createTestD1() }, ctx);

test("docs, changelog and every comparison page render and are in the sitemap", async () => {
  const paths = ["/docs", "/changelog", ...COMPARISONS.map((item) => `/vs/${item.slug}`)];
  for (const path of paths) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /<h1/, path);
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
  }
  assert.match(await (await get("/docs")).text(), /id="api"/);
});
