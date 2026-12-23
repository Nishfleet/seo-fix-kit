import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { CLIENT_LANGUAGES, clientText, hasClientStrings } from "../shared/client-locale.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { reportInsights } from "../worker/lib/agency-insights.js";
import { aiTrafficRows } from "../worker/lib/ai-traffic.js";
import { BIGQUERY_TABLES, BIGQUERY_VIEWS, collectRows, insertRequests } from "../worker/lib/bigquery.js";
import { buildClientReportEmail } from "../worker/lib/client-reports.js";
import { saveAiSearchImport } from "../worker/routes/ai-search-performance.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@acme.dev";
const PORTAL_ID = "0123456789abcdef";
const DAY = 86_400_000;
const NOW = Date.now();
const day = (back) => new Date(NOW - back * DAY).toISOString().slice(0, 10);
const iso = (ahead = 0) => new Date(NOW + ahead * DAY).toISOString();
const sha = (value) => createHash("sha256").update(value).digest("hex");
const ctx = { waitUntil() {}, passThroughOnException() {} };
const NEW_KEYS = [
  "aiTrafficEyebrow",
  "aiTrafficTitle",
  "aiTrafficTitleNoVisits",
  "aiSessions",
  "aiKeyEvents",
  "aiCrawls",
  "aiOverviewImpressions",
  "copilotCitations",
  "aiOverviewClicks",
  "aiOverviewCtr",
  "aiIncludesEstimates",
  "aiColAssistant",
  "aiColVisits",
  "aiColRatio",
  "aiCrawlsTitle",
  "aiCrawlerSource",
  "aiTrafficLine"
];

const REPORT = {
  url: "https://client.example/",
  score: 62,
  summary: { critical: 0, warnings: 0, notices: 0, pagesScanned: 1 },
  findings: [],
  repairPlan: [],
  searchPerformance: {
    status: "ready",
    range: { startDate: day(29), endDate: day(1) },
    aiReferrals: {
      sessions: 42,
      keyEvents: 5,
      sources: [
        { source: "ChatGPT", sessions: 30, keyEvents: 4 },
        { source: "Perplexity", sessions: 12, keyEvents: 1 }
      ]
    }
  }
};
const BARE_REPORT = { ...REPORT, searchPerformance: null };

function seedTraffic(db, owner = OWNER, host = "client.example") {
  const hit = (back, crawler, hits) =>
    db.insert("crawler_hits", {
      owner_email: owner,
      target_host: host,
      day: day(back),
      crawler,
      path: "/",
      status: 200,
      hits
    });
  hit(2, "GPTBot", 30);
  hit(2, "Googlebot", 50);
  hit(3, "PerplexityBot", 4);
  hit(0, "GPTBot", 9);
  db.insert("rum_ai_visits", {
    owner_email: owner,
    target_host: host,
    day: day(2),
    path: "/",
    engine: "ChatGPT",
    views: 6
  });
  const answers = (back, source, impressions, citations, clicks = 0) =>
    db.insert("gsc_ai_history", {
      owner_email: owner,
      target_host: host,
      source,
      day: day(back),
      impressions,
      clicks,
      citations,
      imported_at: iso()
    });
  answers(5, "google", 1200, 0, 18);
  answers(5, "bing", 0, 17);
  answers(80, "google", 999, 0, 7);
}

function world({ traffic = true } = {}) {
  const db = createTestD1();
  const lookerToken = `sfk_live_${randomBytes(24).toString("hex")}`;
  const portalToken = randomBytes(32).toString("hex");
  db.insert("api_tokens", {
    id: "key-1",
    owner_email: OWNER,
    token_hash: sha(lookerToken),
    token_prefix: lookerToken.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: iso(),
    updated_at: iso()
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: iso(),
    updated_at: iso()
  });
  db.insert("audit_reports", {
    id: "client-report-0001",
    url: REPORT.url,
    origin: "https://client.example",
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify(traffic ? REPORT : BARE_REPORT),
    created_at: iso(-1),
    updated_at: iso(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: iso(30)
  });
  db.insert("agency_clients", {
    owner_email: OWNER,
    host: "client.example",
    name: "Client Co",
    created_at: iso(),
    updated_at: iso()
  });
  db.insert("agency_portals", { owner_email: OWNER, id: PORTAL_ID, created_at: iso() });
  db.insert("client_portal_users", {
    id: "pu-1",
    owner_email: OWNER,
    host: "client.example",
    email: "boss@client.example",
    created_at: iso()
  });
  db.insert("client_portal_tokens", {
    token_hash: sha(portalToken),
    owner_email: OWNER,
    email: "boss@client.example",
    kind: "session",
    expires_at: iso(1),
    created_at: iso()
  });
  if (traffic) {
    seedTraffic(db);
    seedTraffic(db, "rival@other.example", "rival.example");
  }
  const env = { WAITLIST_DB: db };
  const fetch = (path, headers) => app.fetch(new Request(`${ORIGIN}${path}`, { headers }), env, ctx);
  return {
    db,
    env,
    portal: async (path) =>
      (await fetch(`/portal/${PORTAL_ID}${path}`, { cookie: `sfk_portal=${portalToken}` })).text(),
    looker: (query = "", bearer = lookerToken) =>
      fetch(`/v1/looker/ai-traffic${query}`, bearer ? { authorization: `Bearer ${bearer}` } : {})
  };
}

const row = (back, engine, sessions, crawls, aiImpressions, aiClicks = 0) => ({
  day: day(back),
  host: "client.example",
  engine,
  sessions,
  crawls,
  ai_impressions: aiImpressions,
  ai_clicks: aiClicks,
  ai_estimated: false,
  clarity_sessions: 0
});
const EXPECTED_ROWS = [
  row(80, "Google AI Overviews", 0, 0, 999, 7),
  row(5, "Copilot", 0, 0, 17),
  row(5, "Google AI Overviews", 0, 0, 1200, 18),
  row(3, "Perplexity", 0, 4, 0),
  row(2, "ChatGPT", 6, 30, 0)
];

test("the client report, its link and the portal show AI traffic: GA4 sessions, crawls per visit and AI search", async () => {
  const { env, portal } = world();
  const { aiTraffic } = await reportInsights(env, OWNER, REPORT);
  assert.deepEqual(aiTraffic.referrals.engines, [
    { engine: "ChatGPT", sessions: 30, keyEvents: 4 },
    { engine: "Perplexity", sessions: 12, keyEvents: 1 }
  ]);
  assert.deepEqual(
    aiTraffic.crawlers.engines.map((row) => [row.engine, row.crawls, row.visits, row.ratio]),
    [
      ["ChatGPT", 39, 6, 6.5],
      ["Perplexity", 4, 0, null]
    ],
    "Googlebot is not an AI engine"
  );
  assert.equal(aiTraffic.answers.google.impressions, 1200, "only the latest 28 imported days count");
  assert.equal(aiTraffic.answers.bing.citations, 17);
  assert.equal(aiTraffic.answers.google.clicks, 18);

  const html = buildWhiteLabelReportHtml({ report: REPORT, branding: {}, share: {}, origin: ORIGIN, aiTraffic });
  assert.match(html, /<p class="eyebrow">AI traffic<\/p>\s*<h2>42 visits from AI assistants<\/h2>/);
  assert.match(html, /<td>ChatGPT<\/td><td>30<\/td><td>4<\/td>/);
  assert.match(html, /<td>ChatGPT<\/td><td>39<\/td><td>6<\/td><td>6.5<\/td>/);
  assert.match(html, /<td>Perplexity<\/td><td>4<\/td><td>0<\/td><td>–<\/td>/);
  assert.match(html, /<strong>1,200<\/strong><span>AI Overview impressions<\/span>/);
  assert.match(html, /<strong>17<\/strong><span>Copilot citations<\/span>/);
  assert.match(html, /<strong>18<\/strong><span>AI Overview and AI Mode clicks<\/span>/);
  assert.match(html, /<strong>1.5%<\/strong><span>AI Overview and AI Mode CTR<\/span>/);
  const noClicks = {
    ...aiTraffic,
    answers: { ...aiTraffic.answers, google: { ...aiTraffic.answers.google, clicks: 0 } }
  };
  assert.doesNotMatch(
    buildWhiteLabelReportHtml({ report: REPORT, aiTraffic: noClicks }),
    /AI Mode/,
    "imports from before Search Console reported clicks show no clicks or CTR"
  );
  assert.match(html, /Source: Google Analytics 4/);
  assert.match(html, /Source: Google Search Console, Bing Webmaster Tools/);

  const german = buildWhiteLabelReportHtml({ report: REPORT, share: { locale: { language: "de" } }, aiTraffic });
  assert.ok(german.includes(clientText("de", "aiTrafficEyebrow")));
  assert.ok(german.includes(clientText("de", "aiTrafficTitle", { count: "42" })));
  assert.ok(german.includes(clientText("de", "aiColRatio")));
  assert.ok(german.includes(clientText("de", "aiOverviewClicks")));
  assert.ok(german.includes(clientText("de", "aiOverviewCtr")));

  const portalReport = await portal("/reports/client-report-0001");
  assert.match(portalReport, /42 visits from AI assistants/);
  const missing = await portal("/reports/no-such-report");
  assert.match(missing, /<h2>This report isn’t available<\/h2>/);
  assert.match(missing, /<a href="[^"]*\/portal\/[^"]+">Back to your reports<\/a>/, "the dead end links home");
  const home = await portal("");
  assert.match(home, /<h3>AI traffic<\/h3>/);
  assert.match(home, /<strong>42<\/strong><span>AI assistant sessions<\/span>/);
  assert.match(home, /<strong>43<\/strong><span>AI crawler visits<\/span>/);
  assert.match(home, /<strong>18<\/strong><span>AI Overview and AI Mode clicks<\/span>/);
  assert.match(home, /<strong>1.5%<\/strong><span>AI Overview and AI Mode CTR<\/span>/);
  assert.doesNotMatch(home, /Crawls per visit/, "the portal home stays compact");

  const email = buildClientReportEmail({
    report: REPORT,
    branding: { agencyName: "Acme" },
    clientName: "Sam",
    shareUrl: "https://r.example/s",
    pdfUrl: "https://r.example/s.pdf",
    unsubscribeUrl: "https://r.example/u",
    aiTraffic
  });
  assert.match(email.text, /AI assistants sent 42 visits, with 5 key events\./);
});

test("a client link carries the AI traffic section", async () => {
  const { db, env } = world();
  const id = crypto.randomUUID();
  db.insert("report_share_links", {
    id,
    report_id: "client-report-0001",
    owner_email: OWNER,
    client_name: "Client Co",
    status: "active",
    expires_at: iso(30),
    created_at: iso(),
    updated_at: iso()
  });
  const html = await (await app.fetch(new Request(`${ORIGIN}/r/${id}`), env, ctx)).text();
  assert.match(html, /42 visits from AI assistants/);
  assert.match(html, /AI crawler visits, last 28 days/);
});

test("without AI traffic data no section, block, email line or rows appear", async () => {
  const { env, portal, looker } = world({ traffic: false });
  const { aiTraffic } = await reportInsights(env, OWNER, BARE_REPORT);
  assert.equal(aiTraffic, null);
  const html = buildWhiteLabelReportHtml({ report: BARE_REPORT, aiTraffic });
  assert.doesNotMatch(html, /AI traffic|AI assistant sessions|AI crawler visits/);
  assert.doesNotMatch(await portal(""), /AI traffic/);
  assert.doesNotMatch(await portal("/reports/client-report-0001"), /AI traffic/);
  assert.doesNotMatch(
    buildClientReportEmail({
      report: BARE_REPORT,
      branding: {},
      shareUrl: "s",
      pdfUrl: "p",
      unsubscribeUrl: "u",
      aiTraffic
    }).text,
    /AI assistants/
  );
  const empty = await (await looker()).json();
  assert.deepEqual([empty.rows, empty.truncated], [[], false]);
  assert.ok(empty.coverage.sources.includes("SEO Fix Kit crawler beacon"));
  const batch = await collectRows(env, { owner_email: OWNER, target_host: "client.example" }, {}, NOW);
  assert.deepEqual(batch.tables.ai_traffic, []);
  assert.equal(batch.cursors.ai_traffic, "");
});

test("Looker AI traffic rows: one per day, site and engine, scoped to the key's owner", async () => {
  const { looker } = world();
  assert.equal((await looker("", "")).status, 401);
  const all = await (await looker()).json();
  assert.equal(all.truncated, false);
  assert.deepEqual(all.rows, [...EXPECTED_ROWS, row(0, "ChatGPT", 0, 9, 0)]);
  const ranged = await (await looker(`?site=www.client.example&from=${day(4)}&to=${day(1)}`)).json();
  assert.deepEqual(
    ranged.rows.map((row) => [row.day, row.engine]),
    [
      [day(3), "Perplexity"],
      [day(2), "ChatGPT"]
    ]
  );
  assert.deepEqual((await (await looker("?site=rival.example")).json()).rows, []);
  assert.equal((await looker("?from=1/11/2026")).status, 400);
});

test("BigQuery exports finished AI traffic days with the same rows as Looker, re-sending the last 3 days", async () => {
  const { env } = world();
  assert.deepEqual(
    BIGQUERY_TABLES.ai_traffic.fields.map((field) => field.name),
    [
      "day",
      "host",
      "engine",
      "sessions",
      "crawls",
      "ai_impressions",
      "ai_clicks",
      "exported_at",
      "ai_estimated",
      "clarity_sessions"
    ]
  );
  assert.equal(BIGQUERY_TABLES.ai_traffic.partitionBy, "day");
  const connection = { owner_email: OWNER, target_host: "client.example" };
  const first = await collectRows(env, connection, {}, NOW);
  assert.deepEqual(
    first.tables.ai_traffic,
    EXPECTED_ROWS.map((row) => ({
      ...row,
      ...(row.day < day(60) ? { sessions: null } : {}),
      ...(row.day < day(120) ? { crawls: null } : {}),
      exported_at: iso()
    })),
    "today is left for the next export; columns past their source's retention go out empty"
  );
  assert.equal(first.cursors.ai_traffic, day(2));
  const again = await collectRows(env, connection, first.cursors, NOW);
  assert.deepEqual(
    again.tables.ai_traffic.map((row) => [row.day, row.engine]),
    [
      [day(3), "Perplexity"],
      [day(2), "ChatGPT"]
    ],
    "late crawler and visitor hits for the last 3 finished days are picked up"
  );
  const tomorrow = await collectRows(env, connection, first.cursors, NOW + DAY);
  assert.deepEqual(
    tomorrow.tables.ai_traffic.map((row) => [row.day, row.crawls]),
    [
      [day(2), 30],
      [day(0), 9]
    ]
  );
});

test("AI search imports for past days reach BigQuery after the first export, and a re-sent day replaces the old one", async () => {
  const { db, env } = world();
  const connection = { owner_email: OWNER, target_host: "client.example" };
  const first = await collectRows(env, connection, {}, NOW);
  const later = new Date(NOW + 2000).toISOString();
  await saveAiSearchImport(
    env,
    OWNER,
    "client.example",
    "google",
    {
      daily: [
        { day: day(40), impressions: 50, clicks: 2 },
        { day: day(5), impressions: 1500, clicks: 9 }
      ]
    },
    new Date(NOW + 1000).toISOString()
  );
  db.insert("crawler_hits", {
    owner_email: OWNER,
    target_host: "client.example",
    day: day(2),
    crawler: "GPTBot",
    path: "/late",
    status: 200,
    hits: 5
  });
  const second = await collectRows(env, connection, first.cursors, NOW + 2000);
  const sent = (rows, back, engine) => rows.find((row) => row.day === day(back) && row.engine === engine);
  assert.deepEqual(sent(second.tables.ai_traffic, 40, "Google AI Overviews"), {
    day: day(40),
    host: "client.example",
    engine: "Google AI Overviews",
    sessions: 0,
    crawls: 0,
    ai_impressions: 50,
    ai_clicks: 2,
    ai_estimated: false,
    clarity_sessions: 0,
    exported_at: later
  });
  assert.equal(sent(second.tables.ai_traffic, 5, "Google AI Overviews").ai_impressions, 1500);
  assert.equal(sent(second.tables.ai_traffic, 5, "Copilot").ai_impressions, 17, "the whole day is sent again");
  assert.equal(sent(second.tables.ai_traffic, 2, "ChatGPT").crawls, 35);
  assert.equal(sent(second.tables.ai_traffic, 80, "Google AI Overviews"), undefined, "older days stay as they were");

  const ids = async (rows) =>
    (await insertRequests({ projectId: "acme-data", datasetId: "seo" }, "ai_traffic", rows))[0].body.rows.map(
      (row) => row.insertId
    );
  const firstIds = new Set(await ids(first.tables.ai_traffic));
  assert.equal(
    (await ids(second.tables.ai_traffic)).some((id) => firstIds.has(id)),
    false,
    "BigQuery's insert dedupe never drops a replacement"
  );
  const latestOf = (rows) => {
    const latest = new Map();
    for (const row of [...rows].sort((a, b) => String(b.exported_at).localeCompare(String(a.exported_at)))) {
      const key = `${row.day}|${row.host}|${row.engine}`;
      const kept = latest.get(key) || {};
      for (const [column, value] of Object.entries(row))
        if (kept[column] == null && value != null) kept[column] = value;
      latest.set(key, kept);
    }
    return latest;
  };
  const latest = latestOf([...first.tables.ai_traffic, ...second.tables.ai_traffic]);
  assert.equal(latest.get(`${day(5)}|client.example|Google AI Overviews`).ai_impressions, 1500);
  assert.equal(latest.get(`${day(80)}|client.example|Google AI Overviews`).ai_impressions, 999);
  const view = BIGQUERY_VIEWS.ai_traffic_latest({ projectId: "acme-data", datasetId: "seo" });
  assert.match(view, /FROM `acme-data\.seo\.ai_traffic` GROUP BY day, host, engine/);
  for (const column of ["sessions", "crawls", "ai_impressions", "ai_clicks", "ai_estimated"])
    assert.match(view, new RegExp(`ARRAY_AGG\\(${column} IGNORE NULLS ORDER BY exported_at DESC LIMIT 1\\)`));

  const third = await collectRows(env, connection, second.cursors, NOW + 3000);
  assert.equal(sent(third.tables.ai_traffic, 40, "Google AI Overviews"), undefined, "an import is sent once");

  const months = NOW + 70 * DAY;
  await saveAiSearchImport(
    env,
    OWNER,
    "client.example",
    "google",
    { daily: [{ day: day(2), impressions: 40, clicks: 1 }] },
    new Date(months - 1000).toISOString()
  );
  const late = await collectRows(env, connection, third.cursors, months);
  const resent = late.tables.ai_traffic.find((row) => row.day === day(2) && row.engine === "ChatGPT");
  assert.equal(resent.sessions, null, "visits past their 60-day keep are not re-sent as 0");
  assert.equal(resent.crawls, 35, "crawler hits are still kept at 72 days");
  const before = sent(second.tables.ai_traffic, 2, "ChatGPT");
  assert.ok(before.sessions > 0);
  const merged = latestOf([...first.tables.ai_traffic, ...second.tables.ai_traffic, ...late.tables.ai_traffic]);
  assert.equal(
    merged.get(`${day(2)}|client.example|ChatGPT`).sessions,
    before.sessions,
    "the view keeps the earlier visits"
  );
});

test("AI search days removed by a newer weekly total or by clearing reach BigQuery as zero rows", async () => {
  const { clearAiSearchImports } = await import("../worker/routes/ai-search-performance.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const connection = { owner_email: OWNER, target_host: "client.example" };
  const at = (ms) => new Date(ms).toISOString();
  const week = (from, to, impressions) => ({ periods: [{ from: day(from), to: day(to), impressions, clicks: 0 }] });
  await saveAiSearchImport(env, OWNER, "client.example", "google", week(16, 10, 7000), at(NOW - 3000));
  const first = await collectRows(env, connection, {}, NOW);
  const google = (batch, back) =>
    batch.tables.ai_traffic.find((row) => row.day === day(back) && row.engine === "Google AI Overviews");
  assert.equal(google(first, 16).ai_impressions, 1000);
  await saveAiSearchImport(env, OWNER, "client.example", "google", week(15, 9, 1400), at(NOW + 1000));
  const second = await collectRows(env, connection, first.cursors, NOW + 2000);
  assert.equal(google(second, 16).ai_impressions, 0, "the old week's first day is sent again as 0");
  assert.equal(google(second, 15).ai_impressions, 200);
  await clearAiSearchImports(env, OWNER, "client.example", { source: "google" }, at(NOW + 3000));
  const third = await collectRows(env, connection, second.cursors, NOW + 4000);
  assert.deepEqual(
    third.tables.ai_traffic
      .filter((row) => row.engine === "Google AI Overviews")
      .map((row) => [row.day, row.ai_impressions]),
    [15, 14, 13, 12, 11, 10, 9].map((back) => [day(back), 0]),
    "every cleared day goes out as 0, so ai_traffic_latest drops the old numbers"
  );
  const looker = await aiTrafficRows(env, OWNER, { hosts: ["client.example"], from: day(20), to: day(1) });
  assert.deepEqual(looker.rows, [], "Looker rows don't list cleared days");
  await saveAiSearchImport(
    env,
    OWNER,
    "client.example",
    "google",
    { daily: [{ day: day(12), impressions: 30, clicks: 1 }] },
    at(NOW + 5000)
  );
  const fourth = await collectRows(env, connection, third.cursors, NOW + 6000);
  assert.equal(google(fourth, 12).ai_impressions, 30, "a day imported again is sent with its new numbers");
  assert.equal(db.rows("SELECT * FROM gsc_ai_cleared").length, 8);
});

test("a capped AI traffic read keeps whole days only, so a paged export never splits a day", async () => {
  const { env } = world();
  const capped = await aiTrafficRows(env, OWNER, { hosts: ["client.example"], limit: 2 });
  assert.equal(capped.truncated, true);
  assert.deepEqual(
    capped.rows.map((row) => [row.day, row.engine]),
    [[day(80), "Google AI Overviews"]]
  );
});

test("AI traffic strings are written for every client language, not left in English", () => {
  for (const language of Object.keys(CLIENT_LANGUAGES).filter((code) => code !== "en" && hasClientStrings(code))) {
    for (const key of NEW_KEYS) {
      const vars = { count: "7", days: 28, sessions: "7", events: "2" };
      assert.notEqual(clientText(language, key, vars), clientText("en", key, vars), `${language} ${key}`);
    }
  }
});
