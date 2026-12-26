import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import {
  aggregateCalls,
  callSource,
  callsProof,
  callsRequest,
  impactCalls,
  cleanCallRailConfig,
  matchLandingPage,
  syncWindow
} from "../shared/callrail.js";
import { syncCallRail, syncDueCallRail } from "../worker/lib/callrail.js";
import { reportCallRail, saveCallRail, syncCallRailNow, checkCallRail } from "../worker/routes/callrail.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const KEY = "abcdef0123456789abcdef0123456789";
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-05T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();

const call = (overrides = {}) => ({
  id: "CAL1",
  customer_phone_number: "+15555550123",
  customer_name: "Pat Caller",
  customer_city: "Springfield",
  start_time: "2026-12-01T10:00:00.000-05:00",
  landing_page_url: "https://www.shop.example.com/services/?gclid=abc",
  source: "Google Organic",
  medium: "organic",
  first_call: true,
  lead_status: "good_lead",
  duration: 120,
  ...overrides
});

test("CallRail settings are checked and requests use the v3 token header", () => {
  assert.match(cleanCallRailConfig({ apiKey: "short" }).error, /API key/);
  assert.match(cleanCallRailConfig({ apiKey: KEY, accountId: "bad id!" }).error, /account/);
  const { config } = cleanCallRailConfig({ apiKey: ` ${KEY} `, accountId: "ACC123", companyId: "COM9" });
  const request = callsRequest(config, { startDate: "2026-11-01", endDate: "2026-12-05", page: 3 });
  const url = new URL(request.url);
  assert.equal(url.origin + url.pathname, "https://api.callrail.com/v3/a/ACC123/calls.json");
  assert.equal(url.searchParams.get("start_date"), "2026-11-01");
  assert.equal(url.searchParams.get("end_date"), "2026-12-05");
  assert.equal(url.searchParams.get("per_page"), "250");
  assert.equal(url.searchParams.get("page"), "3");
  assert.equal(url.searchParams.get("company_id"), "COM9");
  assert.equal(
    url.searchParams.get("fields"),
    "landing_page_url,source,medium,first_call,lead_status,duration,start_time"
  );
  assert.equal(request.init.headers.authorization, `Token token="${KEY}"`);
});

test("only landing pages on a monitored site count, by host and path", () => {
  const hosts = ["shop.example.com"];
  assert.deepEqual(matchLandingPage("https://www.shop.example.com/a/b/?q=1#x", hosts), {
    host: "shop.example.com",
    path: "/a/b"
  });
  assert.equal(matchLandingPage("https://evilshop.example.com/", hosts), null);
  assert.equal(matchLandingPage("https://shop.example.com.evil.net/", hosts), null);
  assert.equal(matchLandingPage("javascript:alert(1)", hosts), null);
  assert.equal(matchLandingPage("", hosts), null);
  assert.equal(callSource({ source: "Bing Organic" }), "organic");
  assert.equal(callSource({ source: "Google Ads", medium: "cpc" }), "other");
});

test("calls aggregate per day, page and source with counts only", () => {
  const rows = aggregateCalls(
    [
      call(),
      call({ first_call: false, lead_status: "not_a_lead" }),
      call({ source: "Google Ads", medium: "cpc" }),
      call({ landing_page_url: "https://other.example.org/" }),
      call({ landing_page_url: null })
    ],
    ["shop.example.com"]
  );
  assert.deepEqual(
    rows.sort((a, b) => a.source.localeCompare(b.source)),
    [
      {
        host: "shop.example.com",
        day: "2026-12-01",
        path: "/services",
        source: "organic",
        calls: 2,
        firstTime: 1,
        qualified: 1
      },
      {
        host: "shop.example.com",
        day: "2026-12-01",
        path: "/services",
        source: "other",
        calls: 1,
        firstTime: 1,
        qualified: 1
      }
    ]
  );
  assert.doesNotMatch(JSON.stringify(rows), /5555|Pat|Springfield|gclid/);
});

test("the sync window starts 90 days back, then resumes a day before the last sync", () => {
  assert.deepEqual(syncWindow("", NOW), { startDate: "2026-09-06", endDate: "2026-12-05" });
  assert.deepEqual(syncWindow("2026-12-04", NOW), { startDate: "2026-12-03", endDate: "2026-12-05" });
});

test("proof compares organic calls before and after a fix", () => {
  const rows = [
    { day: "2026-11-20", path: "/services", source: "organic", calls: 2, firstTime: 1, qualified: 1 },
    { day: "2026-11-30", path: "/services", source: "organic", calls: 5, firstTime: 4, qualified: 3 },
    { day: "2026-12-02", path: "/services", source: "other", calls: 9, firstTime: 0, qualified: 0 }
  ];
  const proof = callsProof({ rows, fixedPaths: ["/services"], fixedAt: "2026-11-25T09:00:00Z", now: NOW });
  assert.deepEqual(proof.totals, { calls: 16, organic: 7, firstTime: 5, qualified: 4 });
  assert.deepEqual(proof.pages, [{ path: "/services", calls: 7, firstTime: 5, qualified: 4 }]);
  assert.deepEqual(proof.fixes, [{ path: "/services", days: 10, before: 2, after: 5 }]);
});

function world({ paid = true } = {}) {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(Date.now()),
    expires_at: iso(Date.now() + DAY),
    last_seen_at: iso(Date.now()),
    access_mode: "self-serve"
  });
  db.seed("audit_reports", {
    id: "shop-example-com-calls",
    url: "https://shop.example.com/",
    origin: "https://shop.example.com",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({
      url: "https://shop.example.com/",
      reportDelta: {
        status: "ready",
        fixedIssues: [{ title: "Missing title", pageUrl: "https://shop.example.com/services/" }]
      }
    }),
    created_at: iso(NOW - 10 * DAY),
    updated_at: iso(NOW - 10 * DAY),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "shop.example.com",
    expires_at: iso(Date.now() + 30 * DAY)
  });
  if (paid)
    db.seed("offer_entitlements", {
      owner_email: OWNER,
      offer_key: "proof_monitoring",
      status: "active",
      provider: "dodo"
    });
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  const request = (path, method = "GET", body) =>
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
  return { db, env, request };
}

function fakeCallRail(pages) {
  const sent = [];
  const fetcher = async (url, init) => {
    sent.push({ url, auth: init.headers.authorization });
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/v3/a.json") return Response.json({ accounts: [{ id: "ACC1", name: "Acme Plumbing" }] });
    if (pathname.endsWith("/companies.json")) return Response.json({ companies: [{ id: "COM1", name: "Acme" }] });
    const page = Number(searchParams.get("page"));
    return Response.json({ page, per_page: 250, total_pages: pages.length, calls: pages[page - 1] || [] });
  };
  return { sent, fetcher };
}

test("an owner connects CallRail, every page is imported, no caller details are stored, and the report shows calls", async () => {
  const { db, env, request } = world();
  const days = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
  const fake = fakeCallRail([
    [call({ start_time: `${days(12)}T10:00:00-05:00` }), call({ start_time: `${days(12)}T11:00:00-05:00` })],
    [
      call({ start_time: `${days(3)}T10:00:00-05:00` }),
      call({ start_time: `${days(3)}T12:00:00-05:00`, medium: "cpc", source: "Google Ads" })
    ]
  ]);

  const checked = await (
    await checkCallRail(request("/api/callrail/check", "POST", { apiKey: KEY }), env, null, fake)
  ).json();
  assert.deepEqual(checked.accounts, [{ id: "ACC1", name: "Acme Plumbing" }]);
  assert.equal(checked.accountId, "ACC1");

  const saved = await saveCallRail(
    request("/api/callrail", "POST", { apiKey: KEY, accountId: "ACC1" }),
    env,
    null,
    fake
  );
  assert.equal((await saved.json()).connection.label, "Acme Plumbing");
  const callsFetched = fake.sent.filter((entry) => entry.url.includes("/calls.json"));
  assert.deepEqual(
    callsFetched.map((entry) => new URL(entry.url).searchParams.get("page")),
    ["1", "2"]
  );
  assert.ok(fake.sent.every((entry) => entry.auth === `Token token="${KEY}"`));

  const sealed = db.rows("SELECT config_sealed FROM callrail_connections")[0].config_sealed;
  assert.doesNotMatch(sealed, new RegExp(KEY));
  const everything = JSON.stringify(db.rows("SELECT * FROM callrail_daily_calls"));
  assert.doesNotMatch(everything, /5555550123|Pat Caller|Springfield|gclid/);
  assert.equal(db.rows("SELECT SUM(calls) AS n FROM callrail_daily_calls")[0].n, 4);

  const proof = await (
    await reportCallRail(request("/api/reports/shop-example-com-calls/callrail"), env, { id: "shop-example-com-calls" })
  ).json();
  assert.equal(proof.connected, true);
  assert.equal(proof.totals.organic, 3);
  assert.equal(proof.pages[0].path, "/services");
  assert.equal(proof.fixes[0].path, "/services");

  const again = await syncCallRailNow(request("/api/callrail/sync", "POST", {}), env, null, fake);
  assert.equal(again.status, 429);
});

test("unpaid owners can't connect, and the daily sync is bounded and incremental", async () => {
  const unpaid = world({ paid: false });
  const fake = fakeCallRail([[]]);
  const refused = await saveCallRail(
    unpaid.request("/api/callrail", "POST", { apiKey: KEY, accountId: "ACC1" }),
    unpaid.env,
    null,
    fake
  );
  assert.equal(refused.status, 402);
  assert.equal(fake.sent.length, 0);

  const { db, env, request } = world();
  const busyDay = new Date(Date.now() - 4 * DAY).toISOString().slice(0, 10);
  const dayBefore = new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10);
  const big = fakeCallRail(Array.from({ length: 30 }, () => [call({ start_time: `${busyDay}T10:00:00Z` })]));
  await saveCallRail(request("/api/callrail", "POST", { apiKey: KEY, accountId: "ACC1" }), env, null, big);
  assert.equal(big.sent.filter((entry) => entry.url.includes("/calls.json")).length, 12);
  assert.equal(db.rows("SELECT synced_through FROM callrail_connections")[0].synced_through, busyDay);

  const before = big.sent.length;
  assert.deepEqual(await syncDueCallRail(env, { fetcher: big.fetcher, now: Date.now() }), []);
  assert.equal(big.sent.length, before);
  const later = await syncDueCallRail(env, { fetcher: big.fetcher, now: Date.now() + DAY });
  assert.equal(later.length, 1);
  const resumed = new URL(big.sent.at(-1).url).searchParams.get("start_date");
  assert.equal(resumed, dayBefore);
});

function dayFilteredCallRail(calls) {
  const sorted = [...calls].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const sent = [];
  const fetcher = async (url, init) => {
    sent.push({ url, auth: init.headers.authorization });
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/v3/a.json") return Response.json({ accounts: [{ id: "ACC1", name: "Acme Plumbing" }] });
    const [start, end] = [searchParams.get("start_date"), searchParams.get("end_date")];
    const inWindow = sorted.filter(
      (entry) => entry.start_time.slice(0, 10) >= start && entry.start_time.slice(0, 10) <= end
    );
    const perPage = Number(searchParams.get("per_page"));
    const page = Number(searchParams.get("page"));
    const totalPages = Math.max(1, Math.ceil(inWindow.length / perPage));
    return Response.json({
      page,
      per_page: perPage,
      total_pages: totalPages,
      calls: inWindow.slice((page - 1) * perPage, page * perPage)
    });
  };
  return { sent, fetcher };
}

const savedByDay = (db) =>
  Object.fromEntries(
    db.rows("SELECT day, SUM(calls) AS n FROM callrail_daily_calls GROUP BY day").map((row) => [row.day, row.n])
  );

test("a day with more calls than one sync's page limit is finished whole, never saved half-counted", async () => {
  const { db, env, request } = world();
  const now = Date.now();
  const days = (n) => new Date(now - n * DAY).toISOString().slice(0, 10);
  const [quietDay, busyDay, lateDay] = [days(10), days(4), days(2)];
  const calls = [
    ...Array.from({ length: 2 }, () => call({ start_time: `${quietDay}T09:00:00Z` })),
    ...Array.from({ length: 3100 }, (_, index) =>
      call({ start_time: `${busyDay}T${String(Math.floor(index / 200)).padStart(2, "0")}:00:00Z` })
    ),
    ...Array.from({ length: 3 }, () => call({ start_time: `${lateDay}T09:00:00Z` }))
  ];
  const fake = dayFilteredCallRail(calls);
  await saveCallRail(request("/api/callrail", "POST", { apiKey: KEY, accountId: "ACC1" }), env, null, fake);
  const cursors = [db.rows("SELECT synced_through FROM callrail_connections")[0].synced_through];
  for (let run = 0; run < 4 && cursors.at(-1) !== days(0); run += 1) {
    const saved = savedByDay(db);
    assert.ok(!(busyDay in saved) || saved[busyDay] === 3100, `busy day saved with a partial count: ${saved[busyDay]}`);
    const result = await syncCallRail(env, OWNER, { fetcher: fake.fetcher, now });
    assert.equal(result.ok, true);
    cursors.push(db.rows("SELECT synced_through FROM callrail_connections")[0].synced_through);
    assert.ok(cursors.at(-1) > cursors.at(-2), `cursor stuck at ${cursors.at(-2)}`);
  }
  assert.equal(cursors.at(-1), days(0));
  assert.deepEqual(savedByDay(db), { [quietDay]: 2, [busyDay]: 3100, [lateDay]: 3 });
  assert.equal(db.rows("SELECT last_error FROM callrail_connections")[0].last_error, "");
});

test("a single day past the per-day page budget is skipped with an error instead of saved partly", async () => {
  const { db, env, request } = world();
  const now = Date.now();
  const days = (n) => new Date(now - n * DAY).toISOString().slice(0, 10);
  const [floodDay, nextDay] = [days(90), days(89)];
  const fake = dayFilteredCallRail([
    ...Array.from({ length: 10_001 }, () => call({ start_time: `${floodDay}T09:00:00Z` })),
    call({ start_time: `${nextDay}T09:00:00Z` })
  ]);
  await saveCallRail(request("/api/callrail", "POST", { apiKey: KEY, accountId: "ACC1" }), env, null, fake);
  assert.equal(fake.sent.filter((entry) => entry.url.includes("/calls.json")).length, 40);
  assert.deepEqual(savedByDay(db), {});
  const connection = db.rows("SELECT synced_through, last_error FROM callrail_connections")[0];
  assert.match(connection.last_error, new RegExp(`more than 10,000 calls on ${floodDay}`));
  assert.equal(syncWindow(connection.synced_through, now).startDate, nextDay);
  await syncCallRail(env, OWNER, { fetcher: fake.fetcher, now });
  assert.deepEqual(savedByDay(db), { [nextDay]: 1 });
});

test("proof reports add organic calls before and after each applied fix", () => {
  const impact = [
    { id: "a1", status: "measured", appliedAt: "2026-11-15T08:00:00Z", daysAfter: 10 },
    { id: "a2", status: "waiting", appliedAt: "2026-12-04T08:00:00Z", daysAfter: 1 }
  ];
  const applications = [
    { id: "a1", pages: ["https://shop.example.com/services/"] },
    { id: "a2", pages: ["https://shop.example.com/services/"] }
  ];
  const rows = [
    { day: "2026-11-08", path: "/services", source: "organic", calls: 2 },
    { day: "2026-11-15", path: "/services", source: "organic", calls: 50 },
    { day: "2026-11-20", path: "/services", source: "organic", calls: 6 },
    { day: "2026-11-20", path: "/services", source: "other", calls: 9 },
    { day: "2026-11-20", path: "/about", source: "organic", calls: 9 }
  ];
  const [measured, waiting] = impactCalls(impact, applications, rows, "shop.example.com");
  assert.deepEqual(measured.calls, { before: 2, after: 6 });
  assert.equal(waiting.calls, undefined);
});
