import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { rateLimitedRequest, retryAfterMs } from "../shared/fix-apply/rate-limit.js";
import { createWebflowAdapter } from "../shared/fix-apply/webflow.js";

const clock = () => {
  let at = 1_000_000;
  return { now: () => at, sleep: async (ms) => void (at += ms), waits: [] };
};

test("retryAfterMs reads Retry-After seconds or date, X-RateLimit-Reset and BigCommerce's reset header", () => {
  const response = (headers) => new Response(null, { status: 429, headers });
  assert.equal(retryAfterMs(response({ "retry-after": "7" })), 7000);
  assert.equal(retryAfterMs(response({ "retry-after": new Date(1_010_000).toUTCString() }), 1_000_000), 10_000);
  assert.equal(retryAfterMs(response({ "x-ratelimit-reset": "3" })), 3000);
  assert.equal(retryAfterMs(response({ "x-ratelimit-reset": "2000000000" }), 1_999_999_000_000), 1_000_000);
  assert.equal(retryAfterMs(response({ "x-rate-limit-time-reset-ms": "1500" })), 1500);
  assert.equal(retryAfterMs(response({})), 0);
});

test("a 429 is retried after Retry-After, and gives up after three tries", async () => {
  const time = clock();
  const waits = [];
  let calls = 0;
  const limited = rateLimitedRequest(
    async () => {
      calls += 1;
      return calls < 3
        ? new Response("{}", { status: 429, headers: { "retry-after": "2" } })
        : Response.json({ ok: 1 });
    },
    { now: time.now, sleep: async (ms) => (waits.push(ms), time.sleep(ms)) }
  );
  assert.equal((await limited("https://api.example.com/x", { method: "PUT", body: "{}" })).status, 200);
  assert.deepEqual(waits, [2000, 2000]);
  calls = -10;
  assert.equal((await limited("https://api.example.com/x")).status, 429, "three tries, then the 429 is returned");
});

test("Storyblok calls are spaced to stay under 3 requests a second", async () => {
  const time = clock();
  const stamps = [];
  const limited = rateLimitedRequest(
    async () => {
      stamps.push(time.now());
      return Response.json({});
    },
    { now: time.now, sleep: time.sleep }
  );
  for (let index = 0; index < 6; index += 1) await limited("https://mapi.storyblok.com/v1/spaces/1/stories/2");
  for (let index = 1; index < stamps.length; index += 1) assert.ok(stamps[index] - stamps[index - 1] >= 350);
});

function webflowAt60PerMinute(time, pageCount) {
  const seo = new Map();
  const calls = [];
  const pages = Array.from({ length: pageCount }, (_, index) => ({
    id: `p${index}`,
    title: `Page ${index}`,
    slug: `page-${index}`,
    publishedPath: `/page-${index}`
  }));
  for (const page of pages) seo.set(page.id, { title: `Old ${page.id}`, description: "" });
  let refuseRestores = 0;
  const request = async (url, init = {}) => {
    const method = init.method || "GET";
    calls.push(time.now());
    const recent = calls.filter((at) => at > time.now() - 60_000);
    if (recent.length > 60) {
      const wait = Math.ceil((recent[recent.length - 61] + 60_000 - time.now()) / 1000);
      return Response.json({ message: "Too many requests" }, { status: 429, headers: { "retry-after": String(wait) } });
    }
    const headers = { "x-ratelimit-limit": "60", "x-ratelimit-remaining": String(60 - recent.length) };
    const { pathname } = new URL(url);
    if (pathname.endsWith("/sites/site1/pages"))
      return Response.json({ pages, pagination: { total: pages.length } }, { headers });
    if (pathname.endsWith("/sites/site1")) return Response.json({ lastPublished: null }, { headers });
    if (pathname.endsWith("/sites/site1/collections")) return Response.json({ collections: [] }, { headers });
    const id = pathname.match(/\/pages\/(p\d+)$/)?.[1];
    if (id) {
      if (method === "PUT") {
        const next = JSON.parse(init.body).seo;
        if (refuseRestores > 0 && next.title?.startsWith("Old")) {
          refuseRestores -= 1;
          return Response.json({ message: "Too many requests" }, { status: 429, headers: { "retry-after": "1" } });
        }
        seo.set(id, { ...seo.get(id), ...next });
      }
      return Response.json({ id, seo: seo.get(id), openGraph: {} }, { headers });
    }
    return Response.json({ message: `unexpected ${pathname}` }, { status: 404 });
  };
  return { request, seo, pages, refuse: (count) => (refuseRestores = count) };
}

test("a 25-page Webflow batch on a 60-a-minute site finishes, and undo survives a 429", async () => {
  const time = clock();
  const site = webflowAt60PerMinute(time, 25);
  const adapter = createWebflowAdapter({
    request: rateLimitedRequest(site.request, { now: time.now, sleep: time.sleep })
  });
  const connection = { id: "wf1", siteHost: "acme.com", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const ops = site.pages.map((page) => ({
    pageUrl: `https://acme.com/page-${page.id.slice(1)}`,
    key: "title",
    value: `New title for ${page.id} | Acme`
  }));
  const applied = await applyFixes(adapter, connection, ops);
  assert.equal(applied.ok, true, applied.error);
  for (const page of site.pages) assert.equal(site.seo.get(page.id).title, `New title for ${page.id} | Acme`);
  site.refuse(2);
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(undone.ok, true, JSON.stringify(undone.failed));
  for (const page of site.pages) assert.equal(site.seo.get(page.id).title, `Old ${page.id}`);
});

test("when the limit outlasts every retry, the batch is put back and the owner is told to wait", async () => {
  const time = clock();
  let writes = 0;
  const seo = { p1: { title: "Old 1" }, p2: { title: "Old 2" } };
  const request = async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname.endsWith("/pages"))
      return Response.json({
        pages: [
          { id: "p1", slug: "one", publishedPath: "/one" },
          { id: "p2", slug: "two", publishedPath: "/two" }
        ]
      });
    if (pathname.endsWith("/collections")) return Response.json({ collections: [] });
    const id = pathname.split("/").pop();
    if (init.method === "PUT") {
      const next = JSON.parse(init.body).seo;
      if (id === "p2" && !next.title.startsWith("Old"))
        return Response.json({ message: "Too many requests" }, { status: 429, headers: { "retry-after": "5" } });
      writes += 1;
      seo[id] = { ...seo[id], ...next };
    }
    return Response.json({ id, seo: seo[id], openGraph: {} });
  };
  const adapter = createWebflowAdapter({ request: rateLimitedRequest(request, { now: time.now, sleep: time.sleep }) });
  const result = await applyFixes(
    adapter,
    { id: "wf2", siteHost: "acme.com", meta: { siteId: "site1" }, credentials: {} },
    [
      { pageUrl: "https://acme.com/one", key: "title", value: "New one | Acme" },
      { pageUrl: "https://acme.com/two", key: "title", value: "New two | Acme" }
    ],
    { sleep: time.sleep }
  );
  assert.equal(result.ok, false);
  assert.equal(result.rateLimited, true);
  assert.equal(result.rolledBack, true);
  assert.match(result.error, /API limit was reached.*put back.*Wait a minute/);
  assert.equal(seo.p1.title, "Old 1");
  assert.ok(writes >= 2);
});

function webflowLimitedFor(time, { refuseFrom = Infinity, windowMs = 60_000, header = false } = {}) {
  const seo = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`p${i}`, { title: `Old ${i}` }]));
  let calls = 0;
  let blockedUntil = 0;
  const request = async (url, init = {}) => {
    calls += 1;
    if (calls >= refuseFrom && !blockedUntil) blockedUntil = time.now() + windowMs;
    if (blockedUntil && time.now() < blockedUntil)
      return Response.json(
        { message: "Too many requests" },
        { status: 429, headers: header ? { "retry-after": String((blockedUntil - time.now()) / 1000) } : {} }
      );
    const { pathname } = new URL(url);
    if (pathname.endsWith("/pages"))
      return Response.json({ pages: Object.keys(seo).map((id) => ({ id, slug: id, publishedPath: `/${id}` })) });
    if (pathname.endsWith("/collections")) return Response.json({ collections: [] });
    const id = pathname.split("/").pop();
    if (init.method === "PUT") seo[id] = { ...seo[id], ...JSON.parse(init.body).seo };
    return Response.json({ id, seo: seo[id], openGraph: {} });
  };
  return { request, seo, calls: () => calls };
}

const connection = { id: "wf3", siteHost: "acme.com", meta: { siteId: "site1" }, credentials: {} };
const opsFor = (count) =>
  Array.from({ length: count }, (_, i) => ({ pageUrl: `https://acme.com/p${i}`, key: "title", value: `New ${i}` }));

test("a limit while pages are found or read stops the whole batch instead of listing hand edits", async () => {
  const time = clock();
  const site = webflowLimitedFor(time, { refuseFrom: 1 });
  const adapter = createWebflowAdapter({ request: rateLimitedRequest(site.request, time) });
  const preview = await previewFixes(adapter, connection, opsFor(2));
  assert.equal(preview.rateLimited, true);
  assert.equal(preview.status, 429);
  assert.deepEqual(preview.unsupported, []);
  assert.match(preview.error, /Webflow's API limit was reached.*Nothing was changed.*preview again/);

  const reading = webflowLimitedFor(time, { refuseFrom: 3 });
  const applied = await applyFixes(
    createWebflowAdapter({ request: rateLimitedRequest(reading.request, time) }),
    connection,
    opsFor(2),
    { sleep: time.sleep }
  );
  assert.equal(applied.status, 429);
  assert.equal(applied.code, "CMS_RATE_LIMITED");
  assert.equal(applied.rateLimited, true);
  assert.deepEqual(
    Object.values(reading.seo).map((page) => page.title),
    Array.from({ length: 8 }, (_, i) => `Old ${i}`)
  );
});

test("after a limit mid-batch with no Retry-After, the restore waits a minute and puts every page back", async () => {
  const time = clock();
  const site = webflowLimitedFor(time, { refuseFrom: 15 });
  const adapter = createWebflowAdapter({ request: rateLimitedRequest(site.request, time) });
  const waits = [];
  const result = await applyFixes(adapter, connection, opsFor(6), {
    sleep: async (ms) => (waits.push(ms), time.sleep(ms))
  });
  assert.equal(result.rateLimited, true);
  assert.equal(result.rolledBack, true, JSON.stringify(result.restoreErrors));
  assert.deepEqual(waits, [60_000]);
  for (let i = 0; i < 8; i += 1) assert.equal(site.seo[`p${i}`].title, `Old ${i}`);
});

test("pages that can't be put back are counted, and the owner is told to use Undo", async () => {
  const time = clock();
  const site = webflowLimitedFor(time, { refuseFrom: 15, windowMs: 600_000, header: true });
  const limits = {};
  const adapter = createWebflowAdapter({ request: rateLimitedRequest(site.request, { ...time, limits }) });
  adapter.rateLimitWaitMs = () => limits.waitMs;
  const waits = [];
  const result = await applyFixes(adapter, connection, opsFor(6), {
    sleep: async (ms) => (waits.push(ms), time.sleep(ms))
  });
  assert.deepEqual(waits, [60_000], "the restore wait is capped at a minute");
  assert.equal(result.rolledBack, false);
  assert.equal(result.restoreErrors.length, 3, "the half-written page is counted when it cannot be read");
  assert.equal(site.seo.p0.title, "New 0");
  assert.match(
    result.error,
    new RegExp(`${result.restoreErrors.length} pages? still ha(s|ve) the new values; use Undo`)
  );
});

test("HubSpot's window and Contentful's reset header set the wait when Retry-After is missing", () => {
  const response = (headers) => new Response("", { status: 429, headers });
  assert.equal(retryAfterMs(response({ "x-hubspot-ratelimit-interval-milliseconds": "10000" })), 10_000);
  assert.equal(retryAfterMs(response({ "x-contentful-ratelimit-reset": "2" })), 2_000);
});

test("a page whose write was half done when the limit hit is put back too", async () => {
  const time = clock();
  const store = {
    "https://acme.com/a": { title: "Old a", description: "Old a text" },
    "https://acme.com/b": { title: "Old b", description: "Old b text" }
  };
  let limitedUntil = 0;
  const adapter = {
    label: "Fake",
    resolve: async (_connection, pageUrl) => ({ ok: true, target: { pageUrl } }),
    supportedKeys: () => ["title", "description"],
    read: async (_connection, target, keys) => Object.fromEntries(keys.map((key) => [key, store[target.pageUrl][key]])),
    async write(_connection, target, values) {
      for (const [key, value] of Object.entries(values)) {
        if (time.now() < limitedUntil) throw Object.assign(new Error("Too Many Requests"), { status: 429 });
        store[target.pageUrl][key] = value;
        if (target.pageUrl.endsWith("/b") && key === "title" && value.startsWith("New"))
          limitedUntil = time.now() + 30_000;
      }
    }
  };
  const ops = ["a", "b"].flatMap((page) => [
    { pageUrl: `https://acme.com/${page}`, key: "title", value: `New ${page}` },
    { pageUrl: `https://acme.com/${page}`, key: "description", value: `New ${page} text` }
  ]);
  const result = await applyFixes(adapter, { id: "f1", siteHost: "acme.com" }, ops, { sleep: time.sleep });
  assert.equal(result.rateLimited, true);
  assert.equal(result.rolledBack, true, JSON.stringify(result.restoreErrors));
  assert.deepEqual(store, {
    "https://acme.com/a": { title: "Old a", description: "Old a text" },
    "https://acme.com/b": { title: "Old b", description: "Old b text" }
  });
});

test("undo waits out a limit once, then stops with a plain message instead of hitting every page", async () => {
  const time = clock();
  const store = Object.fromEntries(
    ["a", "b", "c", "d"].map((id) => [`https://acme.com/${id}`, { title: `New ${id}` }])
  );
  let limitedFrom = Infinity;
  let calls = 0;
  const guard = () => {
    calls += 1;
    if (time.now() >= limitedFrom) throw Object.assign(new Error("Fake: Too Many Requests"), { status: 429 });
  };
  const adapter = {
    label: "Fake",
    read: async (_connection, target) => (guard(), { title: store[target.pageUrl].title }),
    async write(_connection, target, values) {
      guard();
      Object.assign(store[target.pageUrl], values);
      if (target.pageUrl.endsWith("/a")) limitedFrom = time.now();
    }
  };
  const changes = Object.keys(store).map((pageUrl) => ({
    pageUrl,
    key: "title",
    before: `Old ${pageUrl.slice(-1)}`,
    after: `New ${pageUrl.slice(-1)}`,
    target: { pageUrl }
  }));
  const waits = [];
  const result = await rollbackFixes(adapter, { id: "f2" }, changes, {
    sleep: async (ms) => (waits.push(ms), time.sleep(ms))
  });
  assert.equal(store["https://acme.com/a"].title, "Old a");
  assert.deepEqual(waits, [60_000]);
  assert.equal(result.rateLimited, true);
  assert.equal(result.failed.length, 3);
  assert.match(
    result.error,
    /^Fake's API limit was reached, even after waiting\. 3 changes were not undone yet\. Wait a minute/
  );
  assert.ok(calls <= 5, `stopped after the second refusal (${calls} calls)`);
});
