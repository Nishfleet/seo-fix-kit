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

test("the blog index, every post and the RSS feed render, and posts carry complete article schema", async () => {
  const { BLOG_POSTS } = await import("../shared/blog-posts.js");
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  for (const path of ["/blog", ...BLOG_POSTS.map((post) => `/blog/${post.slug}`)]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
    const html = await response.text();
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (match) => match[1]
    );
    assert.deepEqual(structuredDataProblems(blocks), [], path);
  }
  const feed = await get("/blog/feed.xml");
  assert.match(feed.headers.get("content-type"), /rss/);
  assert.equal(((await feed.text()).match(/<item>/g) || []).length, BLOG_POSTS.length);
});
