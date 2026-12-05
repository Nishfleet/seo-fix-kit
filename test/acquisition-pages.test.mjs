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

test("integrations, glossary, templates, comparisons and alternatives render, link up and carry clean schema", async () => {
  const { GROWTH_PATHS } = await import("../shared/growth-paths.js");
  const { GLOSSARY, GLOSSARY_BY_SLUG } = await import("../shared/glossary.js");
  const { TEMPLATES } = await import("../shared/templates.js");
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  for (const entry of GLOSSARY)
    for (const key of entry.related || []) assert.ok(GLOSSARY_BY_SLUG.has(key), `${entry.slug} -> ${key}`);
  assert.ok(GLOSSARY.length >= 60);
  for (const path of GROWTH_PATHS) {
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
    const response = await get(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.equal((html.match(/<h1/g) || []).length, 1, path);
    const description = (html.match(/<meta name="description" content="([^"]*)"/)?.[1] || "").replace(
      /&[a-z#0-9]+;/g,
      "'"
    );
    assert.ok(
      description.length >= 50 && description.length <= 170,
      `${path} description is ${description.length} chars`
    );
    assert.match(html, new RegExp(`<link rel="canonical" href="https://seofixkit.com${path}"`), path);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.deepEqual(structuredDataProblems(blocks), [], path);
    for (const [, href] of html.matchAll(/href="https:\/\/seofixkit\.com(\/[^"#?]*)/g)) {
      if (/^\/(integrations|glossary|alternatives|vs)\//.test(href) || /^\/templates\/[^/]+$/.test(href))
        assert.ok(ROOT_PUBLIC_PATHS.includes(href), `${path} links to unknown page ${href}`);
    }
  }
  for (const item of TEMPLATES) {
    const response = await get(`/templates/${item.slug}/${item.filename}`);
    assert.equal(response.status, 200, item.slug);
    assert.match(response.headers.get("content-disposition"), /attachment/);
    assert.equal(await response.text(), item.content);
  }
  const assets = { fetch: async () => new Response("", { status: 404 }) };
  for (const path of ["/glossary/not-a-term", "/templates/seo-fix-tracker/other.csv", "/alternatives/nobody"]) {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`),
      { WAITLIST_DB: createTestD1(), ASSETS: assets },
      ctx
    );
    assert.equal(response.status, 404, path);
  }
});
