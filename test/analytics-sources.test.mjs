import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { buildSearchPerformance, searchPerformanceBriefLines } from "../shared/search-data.js";
import {
  analyticsPagesFromTraffic,
  cleanSourceConfig,
  fetchSourceTraffic,
  mapSourceResponses,
  sourceRequests,
  trafficSourceForAudit
} from "../worker/lib/analytics-sources.js";
import { deleteSource, listSources, saveSource } from "../worker/routes/analytics-sources.js";
import { createTestD1 } from "./support/d1.mjs";

const RANGE = { startDate: "2026-11-01", endDate: "2026-11-03" };
const publicDns = { privateAddressResolver: async () => false };

test("customer addresses must be public https before anything is stored", () => {
  for (const baseUrl of [
    "http://analytics.example.com",
    "https://localhost",
    "https://10.0.0.5",
    "https://169.254.169.254",
    "https://matomo.internal",
    "https://[::1]",
    "https://user:pass@analytics.example.com",
    "https://analytics.example.com:8443"
  ]) {
    assert.ok(cleanSourceConfig("matomo", { baseUrl, siteId: "1", token: "a".repeat(32) }).error, baseUrl);
  }
  const matomo = cleanSourceConfig("matomo", {
    baseUrl: "https://Stats.Example.com/matomo/index.php",
    siteId: "3",
    token: "a".repeat(32)
  });
  assert.equal(matomo.config.baseUrl, "https://stats.example.com/matomo");
  assert.equal(
    cleanSourceConfig("plausible", { siteId: "https://Example.com/", apiKey: "k" }).config.baseUrl,
    "https://plausible.io"
  );
  assert.equal(cleanSourceConfig("plausible", { siteId: "example.com", apiKey: "k" }).config.siteId, "example.com");
  assert.match(cleanSourceConfig("fathom", { siteId: "not an id!", apiKey: "k" }).error, /site ID/);
  assert.match(cleanSourceConfig("ga5", {}).error, /Pick/);
});

test("each provider gets the documented request, and the Matomo token never sits in the URL", () => {
  const plausible = sourceRequests(
    "plausible",
    { baseUrl: "https://plausible.io", siteId: "example.com", apiKey: "pk" },
    RANGE
  );
  assert.equal(plausible.daily.url, "https://plausible.io/api/v2/query");
  assert.equal(plausible.daily.init.headers.authorization, "Bearer pk");
  const body = JSON.parse(plausible.daily.init.body);
  assert.deepEqual(body.date_range, ["2026-11-01", "2026-11-03"]);
  assert.deepEqual(body.dimensions, ["time:day"]);
  assert.equal(body.filters[0][1], "visit:source");
  assert.ok(body.filters[0][2].includes("Google"));

  const token = "t0ken".repeat(8);
  const matomo = sourceRequests("matomo", { baseUrl: "https://stats.example.com", siteId: "3", token }, RANGE);
  for (const request of Object.values(matomo)) {
    assert.doesNotMatch(request.url, new RegExp(token));
    assert.equal(request.init.method, "POST");
    assert.equal(new URLSearchParams(request.init.body).get("token_auth"), token);
  }
  const daily = new URL(matomo.daily.url);
  assert.equal(daily.searchParams.get("method"), "VisitsSummary.get");
  assert.equal(daily.searchParams.get("segment"), "referrerType==search");
  assert.equal(daily.searchParams.get("date"), "2026-11-01,2026-11-03");
  assert.equal(new URL(matomo.pages.url).searchParams.get("method"), "Actions.getEntryPageUrls");
  assert.equal(new URL(matomo.engines.url).searchParams.get("method"), "Referrers.getSearchEngines");

  const fathom = sourceRequests("fathom", { siteId: "ABCDEFG", apiKey: "fk" }, RANGE);
  const url = new URL(fathom.daily.url);
  assert.equal(url.origin + url.pathname, "https://api.usefathom.com/v1/aggregations");
  assert.equal(url.searchParams.get("entity_id"), "ABCDEFG");
  assert.equal(url.searchParams.get("date_grouping"), "day");
  assert.equal(new URL(fathom.pages.url).searchParams.get("field_grouping"), "pathname,referrer_hostname");
});

test("every provider's answer maps into the same daily and per-page shape", () => {
  const plausible = mapSourceResponses("plausible", {
    daily: {
      results: [
        { dimensions: ["2026-11-01"], metrics: [10, 12] },
        { dimensions: ["2026-11-02"], metrics: [5, 6] }
      ]
    },
    pages: {
      results: [
        { dimensions: ["/blog?x=1"], metrics: [8, 9] },
        { dimensions: ["/"], metrics: [7, 9] }
      ]
    },
    engines: { results: [{ dimensions: ["Google"], metrics: [14, 17] }] }
  });
  assert.deepEqual(plausible.daily[0], { date: "2026-11-01", visitors: 10, sessions: 12 });
  assert.deepEqual(plausible.totals, { visitors: 15, sessions: 18 });
  assert.deepEqual(plausible.pages[0], { path: "/blog", visitors: 8, sessions: 9 });
  assert.equal(plausible.engines[0].source, "Google");

  const matomo = mapSourceResponses("matomo", {
    daily: { "2026-11-01": { nb_visits: 4, nb_uniq_visitors: 3 }, "2026-11-02": [] },
    pages: [
      { label: "/pricing", entry_nb_visits: 3, url: "https://shop.example.com/pricing" },
      { label: "index", entry_nb_visits: 1 }
    ],
    engines: [{ label: "Bing", nb_visits: 4 }]
  });
  assert.deepEqual(matomo.daily, [
    { date: "2026-11-01", visitors: 3, sessions: 4 },
    { date: "2026-11-02", visitors: 0, sessions: 0 }
  ]);
  assert.deepEqual(
    matomo.pages.map((page) => page.path),
    ["/pricing", "/"]
  );

  const fathom = mapSourceResponses("fathom", {
    daily: [
      { date: "2026-11-01", referrer_hostname: "https://www.google.com", visits: "6", uniques: "5" },
      { date: "2026-11-01", referrer_hostname: "https://news.ycombinator.com", visits: "40", uniques: "40" },
      { date: "2026-11-02", referrer_hostname: "https://duckduckgo.com", visits: "2", uniques: "2" }
    ],
    pages: [
      { pathname: "/a", referrer_hostname: "https://www.bing.com", visits: "3", uniques: "3" },
      { pathname: "/a", referrer_hostname: "https://www.google.co.uk", visits: "2", uniques: "2" },
      { pathname: "/b", referrer_hostname: "https://twitter.com", visits: "90", uniques: "80" }
    ]
  });
  assert.deepEqual(fathom.totals, { visitors: 7, sessions: 8 });
  assert.deepEqual(fathom.pages, [{ path: "/a", visitors: 5, sessions: 5 }]);
  assert.deepEqual(
    fathom.engines.map((engine) => engine.source),
    ["Google", "DuckDuckGo"]
  );
});

test("fake fetch per provider, errors read plainly, and private addresses are refused at fetch time", async () => {
  const seen = [];
  const plausibleFetch = async (url, init) => {
    seen.push({ url, init });
    return Response.json({ results: [{ dimensions: ["2026-11-01"], metrics: [3, 4] }] });
  };
  const traffic = await fetchSourceTraffic(
    "plausible",
    { baseUrl: "https://plausible.io", siteId: "example.com", apiKey: "pk" },
    RANGE,
    { fetcher: plausibleFetch, privateAddressResolver: async () => assert.fail("fixed host needs no DNS check") }
  );
  assert.equal(seen.length, 4, "search days, pages, engines and AI referrals");
  assert.equal(traffic.label, "Plausible");

  const matomoFetch = async (url) => {
    const method = new URL(url).searchParams.get("method");
    if (method === "VisitsSummary.get") return Response.json({ "2026-11-01": { nb_visits: 9, nb_uniq_visitors: 8 } });
    return Response.json([]);
  };
  const matomoConfig = { baseUrl: "https://stats.example.com", siteId: "1", token: "a".repeat(32) };
  assert.equal(
    (await fetchSourceTraffic("matomo", matomoConfig, RANGE, { fetcher: matomoFetch, ...publicDns })).totals.sessions,
    9
  );

  await assert.rejects(
    fetchSourceTraffic("matomo", matomoConfig, RANGE, {
      fetcher: matomoFetch,
      privateAddressResolver: async () => true
    }),
    /private/
  );
  await assert.rejects(
    fetchSourceTraffic("matomo", matomoConfig, RANGE, {
      fetcher: async () => new Response(null, { status: 302, headers: { location: "http://10.0.0.1/" } }),
      ...publicDns
    }),
    /private|redirect/
  );
  await assert.rejects(
    fetchSourceTraffic("matomo", matomoConfig, RANGE, {
      fetcher: async () =>
        Response.json({ result: "error", message: "You can't access this resource as it requires view access" }),
      ...publicDns
    }),
    /view access/
  );
  await assert.rejects(
    fetchSourceTraffic("fathom", { siteId: "ABCDEFG", apiKey: "bad" }, RANGE, {
      fetcher: async () => Response.json({ error: "Unauthenticated" }, { status: 401 })
    }),
    /did not accept that key/
  );
});

test("a privacy source labels the proof and never invents key events", () => {
  const traffic = mapSourceResponses("plausible", {
    daily: { results: [{ dimensions: ["2026-11-01"], metrics: [60, 70] }] },
    pages: { results: [{ dimensions: ["/guide"], metrics: [60, 70] }] }
  });
  const performance = buildSearchPerformance({
    host: "example.com",
    ranges: { current: RANGE, previous: RANGE },
    analyticsProperty: { property: "plausible", displayName: "Plausible", provider: "plausible", label: "Plausible" },
    ga4Pages: analyticsPagesFromTraffic(traffic),
    analyticsDaily: traffic.daily
  });
  assert.equal(performance.status, "ready");
  assert.deepEqual(performance.sources.analytics, {
    property: "plausible",
    name: "Plausible",
    provider: "plausible",
    label: "Plausible",
    keyEvents: false
  });
  assert.equal(performance.totals.sessions, 70);
  assert.equal(performance.analyticsDaily.length, 1);
  const brief = searchPerformanceBriefLines(performance).join("\n");
  assert.match(brief, /## Search Console and Plausible/);
  assert.match(brief, /traffic from Plausible/);
  assert.doesNotMatch(brief, /key events/);

  const ga4 = buildSearchPerformance({
    host: "example.com",
    analyticsProperty: { property: "properties/1", displayName: "Shop" },
    ga4Pages: [{ path: "/", sessions: 5, keyEvents: 1, revenue: 0 }]
  });
  assert.equal(ga4.sources.analytics.label, "GA4");
  assert.equal(ga4.sources.analytics.keyEvents, true);
  assert.equal(ga4.analyticsDaily, undefined);
});

const OWNER = "owner@example.com";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: Buffer.from(randomBytes(32)).toString("base64url") };
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "founder-override"
  });
  const request = (method, body) =>
    new Request("https://seofixkit.com/api/analytics-sources", {
      method,
      headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  return { db, env, request };
}

test("an owner connects Plausible for a site, the key is sealed, audits use it, and removing it falls back", async () => {
  const { db, env, request } = world();
  const fetcher = async () => Response.json({ results: [{ dimensions: ["/"], metrics: [5, 6] }] });
  const saved = await saveSource(
    request("PUT", {
      host: "www.Example.com",
      provider: "plausible",
      config: { siteId: "example.com", apiKey: "secret-key" }
    }),
    env,
    { fetcher }
  );
  assert.equal(saved.status, 200);
  const payload = await saved.json();
  assert.equal(payload.source.host, "example.com");
  const row = await db.prepare("SELECT config_sealed FROM analytics_sources").first();
  assert.doesNotMatch(row.config_sealed, /secret-key/);

  const listed = await (await listSources(request("GET"), env)).json();
  assert.equal(listed.sources[0].providerLabel, "Plausible");

  const chosen = await trafficSourceForAudit(
    env,
    { ownerEmail: OWNER, host: "example.com", accessMode: "founder-override", range: RANGE },
    { fetcher }
  );
  assert.equal(chosen.label, "Plausible");
  assert.equal(chosen.traffic.pages[0].sessions, 6);

  const failing = await trafficSourceForAudit(
    env,
    { ownerEmail: OWNER, host: "example.com", accessMode: "founder-override", range: RANGE },
    { fetcher: async () => Response.json({ error: "Invalid API key" }, { status: 401 }) }
  );
  assert.equal(failing.traffic, null);
  assert.match(failing.warning, /Plausible data could not be read/);
  const brokenRows = () => db.rows("SELECT service, ref, label FROM broken_connections");
  assert.deepEqual(brokenRows(), [{ service: "analytics", ref: "example.com", label: "Plausible" }]);
  await trafficSourceForAudit(
    env,
    { ownerEmail: OWNER, host: "example.com", accessMode: "founder-override", range: RANGE },
    { fetcher: async () => new Response("busy", { status: 503 }) }
  );
  assert.equal(brokenRows().length, 1, "an outage at the analytics tool doesn't clear or re-mark it");
  await trafficSourceForAudit(
    env,
    { ownerEmail: OWNER, host: "example.com", accessMode: "founder-override", range: RANGE },
    { fetcher }
  );
  assert.deepEqual(brokenRows(), [], "a working key clears the broken mark");

  await deleteSource(request("DELETE"), env, { host: "example.com" });
  assert.equal(
    await trafficSourceForAudit(env, {
      ownerEmail: OWNER,
      host: "example.com",
      accessMode: "founder-override",
      range: RANGE
    }),
    null
  );
});

test("connections refuse private hosts, bad keys and a missing seal key calmly", async () => {
  const { env, request } = world();
  const ssrf = await saveSource(
    request("PUT", {
      host: "example.com",
      provider: "matomo",
      config: { baseUrl: "https://127.0.0.1", siteId: "1", token: "a".repeat(32) }
    }),
    env,
    { fetcher: async () => assert.fail("must not fetch") }
  );
  assert.equal(ssrf.status, 400);
  const rejected = await saveSource(
    request("PUT", { host: "example.com", provider: "fathom", config: { siteId: "ABCDEFG", apiKey: "nope" } }),
    env,
    { fetcher: async () => Response.json({ error: "Unauthenticated" }, { status: 401 }) }
  );
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /did not accept/);
  const off = await saveSource(
    request("PUT", { host: "example.com", provider: "fathom", config: { siteId: "ABCDEFG", apiKey: "k" } }),
    { ...env, FIX_APPLY_ENCRYPTION_KEY: "" }
  );
  assert.equal(off.status, 503);
  assert.match((await off.json()).error, /switching on soon/);
});

test("PostHog and Umami: keys checked, documented requests, search visits and AI referrals", async () => {
  const phx = `phx_${"a".repeat(40)}`;
  assert.match(cleanSourceConfig("posthog", { projectId: "abc", apiKey: phx }).error, /project ID/);
  assert.match(cleanSourceConfig("posthog", { projectId: "123", apiKey: "phc_public" }).error, /personal API key/);
  const posthog = cleanSourceConfig("posthog", { projectId: "123", apiKey: phx, baseUrl: "https://eu.posthog.com" });
  assert.equal(posthog.config.baseUrl, "https://eu.posthog.com");
  assert.equal(
    cleanSourceConfig("posthog", { projectId: "123", apiKey: phx }).config.baseUrl,
    "https://us.posthog.com"
  );
  const websiteId = "4fb7fa4c-5b46-438d-94b3-3a8fb9bc2e8b";
  assert.match(cleanSourceConfig("umami", { websiteId: "nope", apiKey: "k".repeat(20) }).error, /website ID/);
  const umami = cleanSourceConfig("umami", { websiteId, apiKey: "k".repeat(20) }).config;
  assert.equal(umami.baseUrl, "https://api.umami.is/v1");

  const hog = sourceRequests("posthog", posthog.config, RANGE);
  assert.equal(hog.daily.url, "https://eu.posthog.com/api/projects/123/query/");
  assert.equal(hog.daily.init.headers.authorization, `Bearer ${phx}`);
  const sql = JSON.parse(hog.daily.init.body).query;
  assert.equal(sql.kind, "HogQLQuery");
  assert.match(sql.query, /toDateTime\('2026-11-01 00:00:00'\)/);
  assert.match(sql.query, /toDateTime\('2026-11-04 00:00:00'\)/);
  assert.equal(
    new URL(sourceRequests("umami", umami, RANGE).referrers.url).pathname,
    `/v1/websites/${websiteId}/metrics`
  );
  assert.equal(
    new URL(sourceRequests("umami", { ...umami, baseUrl: "https://stats.example.com" }, RANGE).referrers.url).pathname,
    `/api/websites/${websiteId}/metrics`
  );

  const hogFetch = async (url, init) => {
    const query = JSON.parse(init.body).query.query;
    return Response.json({
      results: query.includes("toDate(timestamp)")
        ? [
            ["2026-11-01", "www.google.com", 5, 6],
            ["2026-11-02", "duckduckgo.com", 1, 1],
            ["2026-11-01", "chatgpt.com", 2, 3],
            ["2026-11-01", "news.ycombinator.com", 9, 9]
          ]
        : [
            ["/pricing", "www.google.com", 4, 5],
            ["/guide", "perplexity.ai", 1, 2]
          ]
    });
  };
  const hogTraffic = await fetchSourceTraffic("posthog", posthog.config, RANGE, { fetcher: hogFetch, ...publicDns });
  assert.deepEqual(hogTraffic.totals, { visitors: 6, sessions: 7 });
  assert.deepEqual(
    hogTraffic.engines.map((row) => row.source),
    ["Google", "DuckDuckGo"]
  );
  assert.deepEqual(hogTraffic.pages[0], { path: "/pricing", visitors: 4, sessions: 5 });
  assert.equal(hogTraffic.aiReferrals.sessions, 3);
  assert.deepEqual(hogTraffic.aiReferrals.sources, [{ source: "ChatGPT", sessions: 3 }]);
  assert.deepEqual(hogTraffic.aiReferrals.pages, [{ path: "/guide", sessions: 2 }]);

  const asked = [];
  const umamiFetch = async (url, init) => {
    const parsed = new URL(url);
    asked.push(
      `${parsed.pathname.split("/").at(-1)}:${parsed.searchParams.get("referrer") || parsed.searchParams.get("type")}`
    );
    assert.equal(init.headers["x-umami-api-key"], "k".repeat(20));
    if (parsed.searchParams.get("type") === "referrer")
      return Response.json([
        { x: "google.com", y: 12 },
        { x: "bing.com", y: 3 },
        { x: "claude.ai", y: 4 },
        { x: "github.com", y: 7 }
      ]);
    if (parsed.pathname.endsWith("/pageviews"))
      return Response.json({
        pageviews: [],
        sessions: [{ x: "2026-11-01 00:00:00", y: parsed.searchParams.get("referrer") === "google.com" ? 12 : 3 }]
      });
    return Response.json([{ x: "/", y: 2 }]);
  };
  const umamiTraffic = await fetchSourceTraffic("umami", umami, RANGE, { fetcher: umamiFetch, ...publicDns });
  assert.deepEqual(asked.sort(), [
    "metrics:bing.com",
    "metrics:google.com",
    "metrics:referrer",
    "pageviews:bing.com",
    "pageviews:google.com"
  ]);
  assert.deepEqual(umamiTraffic.totals, { visitors: 15, sessions: 15 });
  assert.deepEqual(umamiTraffic.daily, [{ date: "2026-11-01", visitors: 15, sessions: 15 }]);
  assert.deepEqual(umamiTraffic.aiReferrals.sources, [{ source: "Claude", sessions: 4 }]);
});

test("the older sources report AI assistant visits too", () => {
  const plausible = mapSourceResponses("plausible", {
    ai: {
      results: [
        { dimensions: ["ChatGPT", "/blog/a"], metrics: [4, 5] },
        { dimensions: ["Twitter", "/"], metrics: [9, 9] }
      ]
    }
  });
  assert.deepEqual(plausible.aiReferrals, {
    sessions: 5,
    sources: [{ source: "ChatGPT", sessions: 5 }],
    pages: [{ path: "/blog/a", sessions: 5 }]
  });
  const fathom = mapSourceResponses("fathom", {
    daily: [{ date: "2026-11-01", referrer_hostname: "www.perplexity.ai", visits: 2, uniques: 2 }],
    pages: [{ pathname: "/x", referrer_hostname: "www.perplexity.ai", visits: 2, uniques: 2 }]
  });
  assert.equal(fathom.aiReferrals.sources[0].source, "Perplexity");
  const matomo = mapSourceResponses("matomo", { ai: [{ label: "gemini.google.com", nb_visits: 6 }] });
  assert.equal(matomo.aiReferrals.sessions, 6);
});
