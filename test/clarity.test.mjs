import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import {
  CLARITY_OTHER_AI,
  clarityAiEngine,
  clarityRequest,
  cleanClarityToken,
  frictionFindings,
  parseChannels,
  parsePages
} from "../shared/clarity.js";
import { teamAccessDecision } from "../shared/team-access.js";
import { app } from "../worker/index.js";
import { aiTrafficRows } from "../worker/lib/ai-traffic.js";
import { syncDueClarity } from "../worker/lib/clarity.js";
import { connectReportClarity, getReportClarity, syncReportClarity } from "../worker/routes/clarity.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "shop-example-com-clarity";
const TOKEN = `eyJhbGciOiJSUzI1NiJ9.${"a".repeat(40)}.${"b".repeat(20)}`;
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const isoDay = (ms) => iso(ms).slice(0, 10);
const TODAY = Date.parse(`${isoDay(Date.now())}T00:00:00Z`);
const ctx = { waitUntil() {}, passThroughOnException() {} };

const PAGES = [
  {
    metricName: "Traffic",
    information: [
      { totalSessionCount: "200", totalBotSessionCount: "5", Url: "https://www.shop.example.com/pricing?utm_source=x" },
      { totalSessionCount: "100", Url: "https://shop.example.com/pricing/" },
      { totalSessionCount: "500", Url: "https://shop.example.com/" },
      { totalSessionCount: "999", Url: "https://other.example/" }
    ]
  },
  {
    metricName: "RageClickCount",
    information: [
      {
        sessionsCount: "300",
        sessionsWithMetricPercentage: 10,
        sessionsWithoutMetricPercentage: 90,
        subTotal: "55",
        Url: "https://shop.example.com/pricing"
      }
    ]
  },
  {
    metricName: "Dead Click Count",
    information: [{ sessionsCount: "500", sessionsWithMetricPercentage: 4, Url: "https://shop.example.com/" }]
  },
  {
    metricName: "ScriptErrorCount",
    information: [{ sessionsCount: "500", sessionsWithMetricPercentage: 6, Url: "https://shop.example.com/" }]
  },
  { metricName: "ScrollDepth", information: [{ averageScrollDepth: 55.5, Url: "https://shop.example.com/pricing" }] },
  {
    metricName: "EngagementTime",
    information: [{ totalTime: "120", activeTime: "45", Url: "https://shop.example.com/pricing" }]
  }
];

const CHANNELS = [
  {
    metricName: "Traffic",
    information: [
      { totalSessionCount: "40", Channel: "AIPlatform", Source: "chatgpt.com" },
      { totalSessionCount: "12", Channel: "AIPlatform", Source: "Copilot" },
      { totalSessionCount: "3", Channel: "AIPlatform", Source: "new-assistant" },
      { totalSessionCount: "500", Channel: "OrganicSearch", Source: "google" },
      { totalSessionCount: "245", Channel: "Direct", Source: "" }
    ]
  }
];

function fakeClarity({ status = 200 } = {}) {
  const sent = [];
  const fetcher = async (url, init) => {
    const params = new URL(url).searchParams;
    sent.push({ url, auth: init.headers.authorization, dimension: params.get("dimension1") });
    if (status !== 200) return Response.json({ message: "nope" }, { status });
    return Response.json(params.get("dimension1") === "URL" ? PAGES : CHANNELS);
  };
  return { sent, fetcher };
}

function world() {
  const db = createTestD1();
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(session).digest("hex"),
    owner_email: OWNER,
    created_at: iso(Date.now()),
    expires_at: iso(Date.now() + DAY),
    last_seen_at: iso(Date.now()),
    access_mode: "self-serve"
  });
  db.seed("audit_reports", {
    id: REPORT_ID,
    url: "https://shop.example.com/",
    origin: "https://shop.example.com",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://shop.example.com/" }),
    created_at: iso(Date.now() - DAY),
    updated_at: iso(Date.now() - DAY),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "www.shop.example.com",
    expires_at: iso(Date.now() + 30 * DAY)
  });
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  const request = (path, method = "GET", body) =>
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { cookie: `sfk_beta_session=${session}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
  return { db, env, request, params: { id: REPORT_ID } };
}

test("Clarity tokens are checked and each export asks for 1 day with up to 3 dimensions and a bearer token", () => {
  assert.match(cleanClarityToken("not a token").error, /Data Export/);
  assert.equal(cleanClarityToken(`Bearer ${TOKEN} `).token, TOKEN);
  const request = clarityRequest(TOKEN, ["Channel", "Source", "Device", "Browser"], 7);
  const url = new URL(request.url);
  assert.equal(url.origin + url.pathname, "https://www.clarity.ms/export-data/api/v1/project-live-insights");
  assert.equal(url.searchParams.get("numOfDays"), "3");
  assert.deepEqual(
    [1, 2, 3, 4].map((index) => url.searchParams.get(`dimension${index}`)),
    ["Channel", "Source", "Device", null]
  );
  assert.equal(request.init.headers.authorization, `Bearer ${TOKEN}`);
});

test("page metrics merge by path on the site only, and friction becomes sessions affected", () => {
  const { rows, seen } = parsePages(PAGES, "shop.example.com");
  assert.equal(seen, 9);
  const pricing = rows.find((row) => row.path === "/pricing");
  assert.equal(pricing.sessions, 300);
  assert.equal(pricing.rage, 30);
  assert.equal(pricing.scrollDepth, 55.5);
  assert.equal(pricing.activeSeconds, 45);
  assert.deepEqual(
    rows.map((row) => row.path),
    ["/pricing", "/"]
  );
  const findings = frictionFindings(rows, "shop.example.com");
  assert.deepEqual(
    findings.map((finding) => [finding.path, finding.severity, finding.problems.map((problem) => problem.kind)]),
    [
      ["/pricing", "warning", ["rage"]],
      ["/", "notice", ["scriptError"]]
    ]
  );
  assert.equal(findings[0].url, "https://shop.example.com/pricing");
  assert.equal(findings[0].problems[0].share, 0.1);
  assert.deepEqual(frictionFindings([{ path: "/tiny", sessions: 5, rage: 5 }]), [], "too few sessions to judge");
});

test("Clarity's AI channel and sources map to engines, and other traffic stays out", () => {
  assert.equal(clarityAiEngine("AIPlatform", "chatgpt.com"), "ChatGPT");
  assert.equal(clarityAiEngine("Referral", "https://www.perplexity.ai/search"), "Perplexity");
  assert.equal(clarityAiEngine("AI Platform", "Gemini"), "Gemini");
  assert.equal(clarityAiEngine("AIPlatform", "new-assistant"), CLARITY_OTHER_AI);
  assert.equal(clarityAiEngine("OrganicSearch", "google"), "");
  assert.equal(clarityAiEngine("Affiliates", "partner"), "");
  assert.deepEqual(
    parseChannels(CHANNELS).map((row) => [row.source, row.engine, row.sessions]),
    [
      ["chatgpt.com", "ChatGPT", 40],
      ["Copilot", "Copilot", 12],
      ["new-assistant", CLARITY_OTHER_AI, 3],
      ["google", "", 500],
      ["(none)", "", 245]
    ]
  );
});

test("an owner connects Clarity: 2 exports, a sealed token, UX problems and AI sessions kept apart", async () => {
  const { db, env, request, params } = world();
  const fake = fakeClarity();
  const now = TODAY + 10 * 60_000;
  const response = await connectReportClarity(
    request(`/api/reports/${REPORT_ID}/clarity`, "POST", { token: TOKEN }),
    env,
    params,
    ctx,
    { fetcher: fake.fetcher, now }
  );
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.deepEqual(
    fake.sent.map((entry) => [entry.dimension, entry.auth]),
    [
      ["URL", `Bearer ${TOKEN}`],
      ["Channel", `Bearer ${TOKEN}`]
    ]
  );
  assert.equal(body.firstImport.day, isoDay(now - DAY));
  assert.equal(body.summary.sessions, 800);
  assert.equal(body.summary.ai.sessions, 55);
  assert.deepEqual(body.summary.problems[0].problems[0].kind, "rage");
  assert.equal(body.connection.callsLeftToday, 4);
  const stored = db.rows("SELECT * FROM clarity_connections")[0];
  assert.equal(stored.target_host, "shop.example.com");
  assert.ok(!stored.token_sealed.includes(TOKEN.split(".")[1]), "the token is sealed");
  assert.equal(stored.token_hint, `…${TOKEN.slice(-4)}`);

  const rows = await aiTrafficRows(env, OWNER, { hosts: ["shop.example.com"] });
  const chatgpt = rows.rows.find((row) => row.engine === "ChatGPT");
  assert.equal(chatgpt.clarity_sessions, 40);
  assert.equal(chatgpt.sessions, 0, "Clarity sessions never add to real-visitor sessions");

  const visitors = await app.fetch(request(`/api/reports/${REPORT_ID}/real-visitors`), env, ctx);
  const seen = await visitors.json();
  assert.equal(seen.connected, false);
  assert.equal(seen.clarityAi.sessions, 55);

  const view = await (await getReportClarity(request(`/api/reports/${REPORT_ID}/clarity`), env, params)).json();
  assert.equal(view.connected, true);
  assert.equal(view.summary.daysImported, 1);
});

test("imports stop at 6 of the project's 10 daily exports and the cron pulls once per UTC day", async () => {
  const { db, env, request, params } = world();
  const fake = fakeClarity();
  let now = TODAY + 5 * 60_000;
  await connectReportClarity(request(`/api/reports/${REPORT_ID}/clarity`, "POST", { token: TOKEN }), env, params, ctx, {
    fetcher: fake.fetcher,
    now
  });
  assert.deepEqual(await syncDueClarity(env, { fetcher: fake.fetcher, now: now + 60 * 60_000 }), []);
  for (const step of [1, 2]) {
    now += 10 * 60_000 * step;
    const synced = await syncReportClarity(
      request(`/api/reports/${REPORT_ID}/clarity/sync`, "POST", {}),
      env,
      params,
      ctx,
      { fetcher: fake.fetcher, now }
    );
    assert.equal(synced.status, 200);
  }
  now += 20 * 60_000;
  const refused = await syncReportClarity(
    request(`/api/reports/${REPORT_ID}/clarity/sync`, "POST", {}),
    env,
    params,
    ctx,
    { fetcher: fake.fetcher, now }
  );
  assert.equal(refused.status, 429);
  assert.equal(fake.sent.length, 6, "never more than 6 exports in a day");
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM clarity_channels")[0].n, 5, "one snapshot per day");

  const tomorrow = TODAY + DAY + 15 * 60_000;
  const results = await syncDueClarity(env, { fetcher: fake.fetcher, now: tomorrow });
  assert.equal(results.length, 1);
  assert.equal(results[0].day, isoDay(TODAY));
  assert.deepEqual(await syncDueClarity(env, { fetcher: fake.fetcher, now: tomorrow + 4 * 60 * 60_000 }), []);
  assert.equal(fake.sent.length, 8);
  assert.deepEqual(
    db.rows("SELECT DISTINCT day FROM clarity_pages ORDER BY day").map((row) => row.day),
    [isoDay(TODAY - DAY), isoDay(TODAY)]
  );
});

test("a token Clarity refuses is not kept, and the v1 API and MCP read stored days only", async () => {
  const { db, env, request, params } = world();
  const refused = await connectReportClarity(
    request(`/api/reports/${REPORT_ID}/clarity`, "POST", { token: TOKEN }),
    env,
    params,
    ctx,
    { fetcher: fakeClarity({ status: 401 }).fetcher, now: TODAY + 60_000 }
  );
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /didn’t accept/);
  const row = db.rows("SELECT token_sealed, status FROM clarity_connections")[0];
  assert.deepEqual([row.token_sealed, row.status], ["", "needs_reconnect"]);
  assert.deepEqual(await syncDueClarity(env, { now: TODAY + DAY }), []);

  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  const v1 = (path) =>
    app.fetch(new Request(`${ORIGIN}${path}`, { headers: { authorization: `Bearer ${secret}` } }), env, ctx);
  assert.equal((await v1("/v1/sites/shop.example.com/clarity?days=0")).status, 400);
  const missing = await (await v1("/v1/sites/other.example/clarity")).json();
  assert.equal(missing.connected, false);
  assert.match(missing.message, /Data Export/);
  const read = await (await v1("/v1/sites/shop.example.com/clarity?days=7")).json();
  assert.equal(read.connected, true);
  assert.equal(read.connection.status, "needs_reconnect");
  assert.equal(read.summary.windowDays, 7);
});

test("only the owner or an admin connects or removes Clarity; editors can still import", () => {
  const path = `/api/reports/${REPORT_ID}/clarity`;
  assert.equal(teamAccessDecision({ path, method: "POST", role: "editor" }).ok, false);
  assert.equal(teamAccessDecision({ path, method: "DELETE", role: "admin" }).ok, true);
  assert.equal(teamAccessDecision({ path: `${path}/sync`, method: "POST", role: "editor" }).ok, true);
  assert.equal(teamAccessDecision({ path, method: "GET", role: "viewer" }).ok, true);
});
