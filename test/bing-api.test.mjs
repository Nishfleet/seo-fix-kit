import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { saveBingConnection } from "../worker/lib/bing-webmaster.js";
import { authorizationUrl, saveGoogleConnection } from "../worker/lib/google.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const BING_KEY = "bing-key-1234567890abcdef";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const msDate = (daysAgo) => `/Date(${Date.now() - daysAgo * 86_400_000})/`;

function world({ paid = true } = {}) {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64"),
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const now = new Date().toISOString();
  if (paid)
    db.insert("offer_entitlements", {
      id: "ent-pro",
      owner_email: OWNER,
      offer_key: "proof_monitoring",
      status: "active",
      source: "dodo_subscription",
      created_at: now,
      updated_at: now
    });
  const key = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(key).digest("hex"),
    token_prefix: key.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: now,
    updated_at: now
  });
  return { db, env, key };
}

function fakeServices(t, { quota = 10, sitemapStatus = 204 } = {}) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const method = url.pathname.split("/").at(-1);
    calls.push({ host: url.hostname, method, verb: init.method || "GET", url, body: init.body });
    if (url.hostname === "ssl.bing.com") {
      assert.equal(url.searchParams.get("apikey"), BING_KEY);
      const d = {
        GetUserSites: [{ Url: "https://acme.dev/", IsVerified: true }],
        GetQueryStats: [
          { Query: "acme pricing", Date: msDate(2), Clicks: 40, Impressions: 400, AvgImpressionPosition: 2 },
          { Query: "acme review", Date: msDate(3), Clicks: 5, Impressions: 500, AvgImpressionPosition: 11 },
          { Query: "too old", Date: msDate(60), Clicks: 99, Impressions: 999, AvgImpressionPosition: 1 }
        ],
        GetPageStats: [{ Query: "https://acme.dev/pricing", Date: msDate(2), Clicks: 30, Impressions: 300 }],
        GetRankAndTrafficStats: [
          { Date: msDate(1), Clicks: 10, Impressions: 100 },
          { Date: msDate(2), Clicks: 20, Impressions: 200 }
        ],
        GetCrawlIssues: [{ Url: "https://acme.dev/old", HttpCode: 404, Issues: 4, InLinks: 3 }],
        GetCrawlStats: [{ Date: msDate(1), CrawledPages: 50, InIndex: 120 }],
        GetUrlInfo: {
          Url: url.searchParams.get("url"),
          HttpStatus: 200,
          LastCrawledDate: "/Date(1764892800000)/",
          DiscoveryDate: "/Date(1764806400000)/",
          AnchorCount: 4
        },
        GetUrlSubmissionQuota: { DailyQuota: quota, MonthlyQuota: 300 },
        GetFeeds: [{ Url: "https://acme.dev/sitemap.xml", Status: "Success", UrlCount: 42, Submitted: msDate(5) }],
        SubmitUrlBatch: null,
        SubmitFeed: null
      }[method];
      return Response.json({ d });
    }
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "ya29" });
    if (url.hostname === "searchconsole.googleapis.com" && url.pathname.endsWith("/sites"))
      return Response.json({ siteEntry: [{ siteUrl: "sc-domain:acme.dev", permissionLevel: "siteOwner" }] });
    if (url.hostname === "searchconsole.googleapis.com" && init.method === "PUT")
      return new Response(null, { status: sitemapStatus });
    throw new Error(`Unexpected fetch to ${url}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return calls;
}

const call = (w, path, body) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${w.key}`,
        "cf-connecting-ip": "203.0.113.4",
        ...(body ? { "content-type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    }),
    w.env,
    ctx
  );

test("Bing data reaches the API: queries, pages, traffic, crawl problems, sitemaps and one URL", async (t) => {
  const w = world();
  const calls = fakeServices(t);
  const notConnected = await call(w, "/v1/bing/queries?site=acme.dev");
  assert.equal(notConnected.status, 409);
  assert.equal((await notConnected.json()).code, "BING_NOT_CONNECTED");
  await saveBingConnection(w.env, OWNER, BING_KEY);

  const sites = await (await call(w, "/v1/bing/sites")).json();
  assert.deepEqual(sites.sites, [{ siteUrl: "https://acme.dev/", verified: true }]);

  const queries = await (await call(w, "/v1/bing/queries?site=acme.dev&period=28d")).json();
  assert.equal(queries.siteUrl, "https://acme.dev/");
  assert.deepEqual(
    queries.rows.map((row) => [row.query, row.clicks, row.position]),
    [
      ["acme pricing", 40, 2],
      ["acme review", 5, 11]
    ],
    "rows outside the period are left out"
  );
  const pages = await (await call(w, "/v1/bing/pages")).json();
  assert.equal(pages.rows[0].url, "https://acme.dev/pricing");
  const traffic = await (await call(w, "/v1/bing/traffic?period=7d")).json();
  assert.equal(traffic.clicks, 30);
  assert.equal(traffic.daily.length, 2);
  const crawl = await (await call(w, "/v1/bing/crawl-issues")).json();
  assert.equal(crawl.issues.total, 1);
  assert.equal(crawl.crawl.inIndex, 120);
  const sitemaps = await (await call(w, "/v1/bing/sitemaps")).json();
  assert.equal(sitemaps.sitemaps[0].urlCount, 42);

  const info = await (await call(w, "/v1/bing/url-info", { url: "https://acme.dev/pricing" })).json();
  assert.equal(info.info.httpStatus, 200);
  assert.equal(info.info.lastCrawled, "2025-12-05");
  assert.equal(
    (await call(w, "/v1/bing/url-info", { site: "acme.dev", url: "https://evil.example/x" })).status,
    400,
    "only URLs on the site"
  );
  assert.equal((await call(w, "/v1/bing/queries?site=other.example")).status, 404);
  assert.equal((await call(w, "/v1/bing/queries?period=1y")).status, 400);
  assert.ok(calls.every((entry) => entry.host === "ssl.bing.com"));
});

test("URLs and sitemaps are submitted to Bing within the daily quota", async (t) => {
  const w = world();
  const calls = fakeServices(t, { quota: 2 });
  await saveBingConnection(w.env, OWNER, BING_KEY);
  const urls = ["https://acme.dev/a", "https://acme.dev/b"];
  const sent = await call(w, "/v1/bing/submit-urls", { urls });
  assert.equal(sent.status, 200, await sent.clone().text());
  assert.deepEqual(await sent.json(), { ok: true, siteUrl: "https://acme.dev/", submitted: 2, quotaLeftToday: 0 });
  const batch = calls.find((entry) => entry.method === "SubmitUrlBatch");
  assert.equal(batch.verb, "POST");
  assert.deepEqual(JSON.parse(batch.body), { siteUrl: "https://acme.dev/", urlList: urls });

  const over = await call(w, "/v1/bing/submit-urls", { urls: [...urls, "https://acme.dev/c"] });
  assert.equal(over.status, 502);
  assert.match((await over.json()).error, /allows 2 more/);
  assert.equal(calls.filter((entry) => entry.method === "SubmitUrlBatch").length, 1, "nothing sent over quota");
  assert.equal((await call(w, "/v1/bing/submit-urls", { urls: ["https://evil.example/"] })).status, 404);

  const sitemap = await call(w, "/v1/bing/sitemaps", { sitemap: "https://acme.dev/sitemap.xml" });
  assert.equal(sitemap.status, 200);
  const feed = calls.find((entry) => entry.method === "SubmitFeed");
  assert.deepEqual(JSON.parse(feed.body), { siteUrl: "https://acme.dev/", feedUrl: "https://acme.dev/sitemap.xml" });
  assert.equal(
    (await call(w, "/v1/bing/sitemaps", { site: "acme.dev", sitemap: "https://cdn.other.example/s.xml" })).status,
    400
  );
});

test("Bing tools need a paid plan, and AI citations come from an exported CSV", async (t) => {
  fakeServices(t);
  const unpaid = world({ paid: false });
  await saveBingConnection(unpaid.env, OWNER, BING_KEY);
  assert.equal((await call(unpaid, "/v1/bing/sites")).status, 402);

  const w = world();
  const csv =
    "Query,Citations,Cited pages\nbest steel widgets,12,https://acme.dev/widgets\nacme pricing,3,https://acme.dev/pricing\n";
  const response = await call(w, "/v1/bing/ai-citations", { site: "acme.dev", csv });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).analysis.status, "ready");
  assert.equal((await call(w, "/v1/bing/ai-citations", { csv: "a,b\n1,2\n" })).status, 422);
});

test("Google sitemap submit needs the opt-in permission, which is only offered when switched on", async (t) => {
  const w = world();
  const calls = fakeServices(t);
  await saveGoogleConnection(w.env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@acme.dev"
  });
  const missing = await call(w, "/v1/search-console/sitemaps", { sitemap: "https://acme.dev/sitemap.xml" });
  assert.equal(missing.status, 409);
  const body = await missing.json();
  assert.equal(body.code, "GOOGLE_SITEMAP_SCOPE");
  assert.match(body.error, /isn't switched on yet/);

  const offered = new URL(
    authorizationUrl(w.env, { redirectUri: "https://x/cb", state: "s", challenge: "c", extras: ["sitemaps"] })
  );
  assert.match(offered.searchParams.get("scope"), /auth\/webmasters( |$)/);

  await saveGoogleConnection(w.env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/webmasters",
    googleEmail: "owner@acme.dev"
  });
  const submitted = await call(w, "/v1/search-console/sitemaps", { sitemap: "https://acme.dev/sitemap.xml" });
  assert.equal(submitted.status, 200, await submitted.clone().text());
  assert.deepEqual(await submitted.json(), {
    ok: true,
    siteUrl: "sc-domain:acme.dev",
    submitted: "https://acme.dev/sitemap.xml"
  });
  const put = calls.find((entry) => entry.verb === "PUT");
  assert.equal(
    put.url.pathname,
    `/webmasters/v3/sites/${encodeURIComponent("sc-domain:acme.dev")}/sitemaps/${encodeURIComponent("https://acme.dev/sitemap.xml")}`
  );
  assert.equal(
    (await call(w, "/v1/search-console/sitemaps", { sitemap: "https://evil.example/sitemap.xml" })).status,
    400
  );
});

test("Bing calls a key invalid only when Bing says so, not when a throttle message mentions the key", async (t) => {
  const { BingApiError, bingGet } = await import("../worker/lib/bing-webmaster.js");
  const answers = [
    [400, { ErrorCode: 4, Message: "ThrottleUser: this API key has made too many calls" }, false],
    [400, { ErrorCode: 3, Message: "ERROR!!! InvalidApiKey" }, true],
    [401, { Message: "Unauthorized" }, true],
    [403, {}, true],
    [500, { Message: "Internal error for api key lookup" }, false]
  ];
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  for (const [status, body, invalid] of answers) {
    globalThis.fetch = async () => Response.json(body, { status });
    await assert.rejects(
      bingGet("GetUserSites", {}, "k".repeat(32)),
      (error) => error instanceof BingApiError && error.invalidKey === invalid,
      `${status} ${JSON.stringify(body)}`
    );
  }
});
