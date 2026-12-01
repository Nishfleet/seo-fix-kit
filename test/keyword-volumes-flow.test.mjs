import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { keywordVolumesForAudit, parseBingCounts, bingDateRange } from "../worker/lib/keyword-volumes.js";
import { processAuditJob } from "../worker/routes/audits.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const NOW = Date.parse("2026-12-01T12:00:00Z");
const iso = (daysAgo) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const BING_KEYS = {
  MSADS_DEVELOPER_TOKEN: "dev-token",
  MSADS_CLIENT_ID: "ms-client",
  MSADS_REFRESH_TOKEN: "ms-refresh-seed",
  MSADS_CUSTOMER_ID: "111",
  MSADS_ACCOUNT_ID: "222"
};
const GOOGLE_ADS_KEYS = {
  KEYWORD_PLANNER_ENABLED: "true",
  GOOGLE_ADS_DEVELOPER_TOKEN: "ads-dev",
  GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
  GOOGLE_ADS_CLIENT_ID: "ads-client",
  GOOGLE_ADS_CLIENT_SECRET: "ads-secret",
  GOOGLE_ADS_REFRESH_TOKEN: "ads-refresh"
};

function world({ keys = BING_KEYS, plan = "fix_pack", sealing = true } = {}) {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    ...keys,
    ...(sealing ? { FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") } : {})
  };
  if (plan === "fix_pack") {
    db.insert("fix_requests", {
      id: "fr-paid",
      report_id: "r1",
      owner_email: OWNER,
      target_url: "https://example.com/",
      target_host: "example.com",
      status: "paid",
      created_at: iso(1),
      updated_at: iso(1)
    });
  }
  if (plan === "agency_workspace") {
    db.insert("offer_entitlements", {
      owner_email: OWNER,
      offer_key: "agency_workspace",
      status: "active",
      source: "dodo",
      created_at: iso(1),
      updated_at: iso(1)
    });
  }
  return { db, env };
}

function months(count, start = { year: 2024, month: 12 }) {
  return Array.from({ length: 24 }, (_, index) => {
    const month = ((start.month - 1 + index) % 12) + 1;
    const year = start.year + Math.floor((start.month - 1 + index) / 12);
    return { DayMonthAndYear: { Day: 1, Month: month, Year: year }, SearchCount: String(count) };
  });
}

function vendor({ bingStatus = 200, volumes = {} } = {}) {
  const calls = [];
  const reply = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    const body = String(init.body || "");
    calls.push({ url, body, headers: new Headers(init.headers || {}) });
    if (url.host === "login.microsoftonline.com") {
      const form = new URLSearchParams(body);
      return reply({
        access_token: "ms-access",
        refresh_token: `rotated-from-${form.get("refresh_token")}`,
        expires_in: 3600
      });
    }
    if (url.host === "adinsight.api.bingads.microsoft.com") {
      if (bingStatus !== 200) return reply({ OperationErrors: [{ Message: "Invalid credentials" }] }, bingStatus);
      const request = JSON.parse(body);
      return reply({
        KeywordSearchCounts: request.Keywords.map((keyword) =>
          volumes[keyword] === undefined
            ? null
            : {
                Keyword: keyword,
                SearchCountsByAttributes: [
                  { Device: "Computers", HistoricalSearchCounts: months(volumes[keyword] / 2) },
                  { Device: "Smartphones", HistoricalSearchCounts: months(volumes[keyword] / 2) }
                ]
              }
        )
      });
    }
    if (url.href === "https://oauth2.googleapis.com/token") return reply({ access_token: "ads-access" });
    if (url.host === "googleads.googleapis.com") {
      const request = JSON.parse(body);
      return reply({
        results: request.keywords.map((text) => ({
          text,
          keywordMetrics: {
            avgMonthlySearches: "9000",
            monthlySearchVolumes: Array.from({ length: 12 }, (_, index) => ({
              month: [
                "JANUARY",
                "FEBRUARY",
                "MARCH",
                "APRIL",
                "MAY",
                "JUNE",
                "JULY",
                "AUGUST",
                "SEPTEMBER",
                "OCTOBER",
                "NOVEMBER",
                "DECEMBER"
              ][index],
              year: "2026",
              monthlySearches: "9000"
            }))
          }
        }))
      });
    }
    return reply({ error: "unexpected" }, 500);
  };
  return { calls, fetcher };
}

const job = (target = "https://example.com/", accessMode = "self-serve") => ({
  owner_email: OWNER,
  access_mode: accessMode,
  target_url: target
});

const consoleRows = [
  { query: "seo audit", impressions: 2000, position: 1.4, clicks: 300, source: "search-console-api" },
  { query: "fix seo", impressions: 600, position: 2.1, clicks: 40, source: "search-console-api" },
  { query: "seo checklist", impressions: 300, position: 14, clicks: 2, source: "search-console-api" }
];

test("nothing is called until the Microsoft keys are set or for owners without a paid plan", async () => {
  const off = world({ keys: {} });
  const unpaid = world({ plan: "none" });
  for (const { env } of [off, unpaid]) {
    const { calls, fetcher } = vendor();
    const result = await keywordVolumesForAudit(env, job(), {
      keywordRows: [],
      searchConsoleRows: consoleRows,
      fetcher,
      now: NOW
    });
    assert.ok(result === null);
    assert.equal(calls.length, 0);
  }
});

test("a paid audit reads Bing volumes, calibrates them on Search Console and caches them", async () => {
  const { db, env } = world();
  const { calls, fetcher } = vendor({ volumes: { "seo audit": 400, "fix seo": 100, "seo checklist": 800 } });
  const result = await keywordVolumesForAudit(env, job(), {
    keywordRows: [],
    searchConsoleRows: consoleRows,
    fetcher,
    now: NOW
  });
  assert.equal(result.status, "ready");
  assert.equal(result.market, "US");
  assert.deepEqual(result.providers, ["bing"]);
  const bingCall = calls.find((call) => call.url.host === "adinsight.api.bingads.microsoft.com");
  assert.equal(bingCall.headers.get("authorization"), "Bearer ms-access");
  assert.equal(bingCall.headers.get("developertoken"), "dev-token");
  assert.equal(bingCall.headers.get("customerid"), "111");
  assert.equal(bingCall.headers.get("customeraccountid"), "222");
  const request = JSON.parse(bingCall.body);
  assert.deepEqual(request.Keywords.sort(), ["fix seo", "seo audit", "seo checklist"]);
  assert.equal(request.TimePeriodRollup, "Monthly");
  assert.deepEqual(request.PublisherCountries, ["US"]);
  assert.deepEqual(request.StartDate, { Day: 1, Month: 12, Year: 2024 });
  assert.deepEqual(request.EndDate, { Day: 30, Month: 11, Year: 2026 });

  const checklist = result.keywords.find((row) => row.keyword === "seo checklist");
  assert.equal(checklist.basis, "bing_calibrated");
  assert.equal(checklist.bingMonthly, 800);
  assert.ok(checklist.low <= checklist.monthly && checklist.monthly <= checklist.high);
  const ratios = [Math.log((2000 * 30.44) / 28 / 400), Math.log((600 * 30.44) / 28 / 100)];
  assert.equal(result.calibration.samples, 2);
  assert.ok(Math.abs(result.siteLogRatioMedian - (ratios[0] + ratios[1]) / 2) < 1e-9);
  assert.equal(result.keywords.find((row) => row.keyword === "seo audit").basis, "search_console");

  assert.equal(db.rows("SELECT COUNT(*) AS n FROM keyword_volume_cache")[0].n, 3);
  assert.equal(
    db.rows("SELECT host_hash FROM keyword_volume_calibration")[0].host_hash,
    createHash("sha256").update("keyword-volume:example.com").digest("hex")
  );
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM keyword_volume_tokens")[0].n, 1);

  const again = vendor({ volumes: {} });
  const cached = await keywordVolumesForAudit(env, job(), {
    keywordRows: [],
    searchConsoleRows: consoleRows,
    fetcher: again.fetcher,
    now: NOW + 3_600_000
  });
  assert.equal(again.calls.length, 0);
  assert.deepEqual(cached.keywords, result.keywords);
});

test("the rotated Microsoft refresh token is used next time, and a new seed secret resets it", async () => {
  const { env } = world();
  const first = vendor({ volumes: { a: 10 } });
  await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "a" }],
    searchConsoleRows: [],
    fetcher: first.fetcher,
    now: NOW + 10 * 3_600_000
  });
  const second = vendor({ volumes: { b: 10 } });
  await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "b" }],
    searchConsoleRows: [],
    fetcher: second.fetcher,
    now: NOW + 20 * 3_600_000
  });
  const refreshUsed = (calls) =>
    new URLSearchParams(calls.find((call) => call.url.host === "login.microsoftonline.com").body).get("refresh_token");
  assert.equal(refreshUsed(first.calls), "ms-refresh-seed");
  assert.equal(refreshUsed(second.calls), "rotated-from-ms-refresh-seed");

  env.MSADS_REFRESH_TOKEN = "new-seed";
  const third = vendor({ volumes: { c: 10 } });
  await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "c" }],
    searchConsoleRows: [],
    fetcher: third.fetcher,
    now: NOW + 30 * 3_600_000
  });
  assert.equal(refreshUsed(third.calls), "new-seed");
});

test("the plan caps how many keywords are looked up", async () => {
  const rows = Array.from({ length: 300 }, (_, index) => ({ query: `kw ${index}`, impressions: 1000 - index }));
  for (const [plan, accessMode, cap] of [
    ["fix_pack", "self-serve", 50],
    ["agency_workspace", "self-serve", 250],
    ["none", "founder-override", 250]
  ]) {
    const { env } = world({ plan });
    const { calls, fetcher } = vendor({ volumes: { "kw 0": 100 } });
    const result = await keywordVolumesForAudit(env, job("https://example.com/", accessMode), {
      keywordRows: rows,
      searchConsoleRows: [],
      fetcher,
      now: NOW + 40 * 3_600_000 + cap
    });
    const request = JSON.parse(calls.find((call) => call.url.host === "adinsight.api.bingads.microsoft.com").body);
    assert.equal(request.Keywords.length, cap);
    assert.equal(request.Keywords[0], "kw 0");
    assert.equal(result.cap, cap);
  }
});

test("sites without Search Console borrow the market's pooled ratio from other sites", async () => {
  const { db, env } = world();
  for (let index = 0; index < 6; index += 1) {
    db.insert("keyword_volume_calibration", {
      market: "GB",
      host_hash: `site-${index}`,
      log_ratio: Math.log(12),
      samples: 8,
      updated_at: iso(5)
    });
  }
  const { fetcher } = vendor({ volumes: { "boiler repair": 1000 } });
  const result = await keywordVolumesForAudit(env, job("https://plumber.co.uk/"), {
    keywordRows: [{ query: "Boiler Repair" }],
    searchConsoleRows: [],
    fetcher,
    now: NOW + 50 * 3_600_000
  });
  assert.equal(result.market, "GB");
  assert.equal(result.calibration.source, "pooled");
  assert.equal(result.calibration.multiplier, 12);
  assert.equal(result.keywords[0].basis, "bing_pooled");
  assert.equal(result.keywords[0].monthly, 12000);
});

test("Keyword Planner is off until its flag is set, then Google's numbers win", async () => {
  const { env } = world({ keys: { ...BING_KEYS, ...GOOGLE_ADS_KEYS, KEYWORD_PLANNER_ENABLED: "" } });
  const off = vendor({ volumes: { shoes: 100 } });
  await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "shoes" }],
    searchConsoleRows: [],
    fetcher: off.fetcher,
    now: NOW + 60 * 3_600_000
  });
  assert.equal(off.calls.filter((call) => call.url.host === "googleads.googleapis.com").length, 0);

  env.KEYWORD_PLANNER_ENABLED = "true";
  const on = vendor({ volumes: { boots: 100 } });
  const result = await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "boots" }],
    searchConsoleRows: [],
    fetcher: on.fetcher,
    now: NOW + 70 * 3_600_000
  });
  const adsCall = on.calls.find((call) => call.url.host === "googleads.googleapis.com");
  assert.equal(adsCall.url.pathname, "/v26/customers/1234567890:generateKeywordHistoricalMetrics");
  assert.equal(adsCall.headers.get("developer-token"), "ads-dev");
  assert.deepEqual(JSON.parse(adsCall.body).geoTargetConstants, ["geoTargetConstants/2840"]);
  assert.equal(result.keywords[0].basis, "google_ads");
  assert.equal(result.keywords[0].monthly, 9000);
});

test("a Bing failure becomes a report warning and the audit still completes with no volumes", async () => {
  const { db, env } = world();
  const jobId = "11111111-1111-4111-8111-111111111111";
  db.insert("audit_jobs", {
    id: jobId,
    owner_email: OWNER,
    owner_session_hash: "session-hash",
    access_mode: "self-serve",
    target_url: "https://example.com/",
    target_host: "example.com",
    keyword_rows_json: JSON.stringify([{ query: "seo audit", impressions: 100, position: 12 }]),
    max_pages: 2,
    status: "queued",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  const original = globalThis.fetch;
  const failing = vendor({ bingStatus: 401 });
  globalThis.fetch = failing.fetcher;
  const seen = [];
  try {
    await processAuditJob(env, jobId, {
      appOrigin: "https://seofixkit.com",
      privateAddressResolver: async () => false,
      async runAudit(url, _env, options) {
        seen.push(options);
        return {
          url,
          origin: new URL(url).origin,
          score: 80,
          summary: { totalFindings: 0, pagesScanned: 1 },
          pages: [{ url, status: 200 }],
          findings: [],
          warnings: []
        };
      }
    });
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(seen[0].keywordVolumes.status, "skipped");
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId)[0].status, "completed");
  const report = JSON.parse(db.rows("SELECT report_json FROM audit_reports LIMIT 1")[0].report_json);
  assert.ok(
    report.warnings.some((warning) =>
      /Microsoft Advertising Ad Insight search volumes could not be read: HTTP 401: Invalid credentials/.test(warning)
    )
  );
});

test("Bing counts add up across devices and the window is the last 24 complete months", () => {
  const parsed = parseBingCounts({
    KeywordSearchCounts: [
      null,
      {
        Keyword: "Shoes",
        SearchCountsByAttributes: [
          {
            Device: "Computers",
            HistoricalSearchCounts: [{ DayMonthAndYear: { Day: 1, Month: 3, Year: 2026 }, SearchCount: "40" }]
          },
          {
            Device: "Smartphones",
            HistoricalSearchCounts: [{ DayMonthAndYear: { Day: 1, Month: 3, Year: 2026 }, SearchCount: "60" }]
          }
        ]
      }
    ]
  });
  assert.deepEqual(parsed.get("shoes"), [{ year: 2026, month: 3, count: 100 }]);
  assert.deepEqual(bingDateRange(Date.parse("2026-01-15T00:00:00Z")), {
    StartDate: { Day: 1, Month: 1, Year: 2024 },
    EndDate: { Day: 31, Month: 12, Year: 2025 }
  });
});

test("a rejected saved Microsoft token falls back to the seed secret", async () => {
  const { env } = world();
  const first = vendor({ volumes: { a: 10 } });
  await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "a" }],
    searchConsoleRows: [],
    fetcher: first.fetcher,
    now: NOW + 80 * 3_600_000
  });
  const second = vendor({ volumes: { z: 10 } });
  const used = [];
  const fetcher = async (input, init = {}) => {
    if (new URL(String(input)).host === "login.microsoftonline.com") {
      const token = new URLSearchParams(String(init.body)).get("refresh_token");
      used.push(token);
      if (token.startsWith("rotated")) {
        return new Response(JSON.stringify({ error: "invalid_grant", error_description: "expired" }), { status: 400 });
      }
    }
    return second.fetcher(input, init);
  };
  const result = await keywordVolumesForAudit(env, job(), {
    keywordRows: [{ query: "z" }],
    searchConsoleRows: [],
    fetcher,
    now: NOW + 90 * 3_600_000
  });
  assert.deepEqual(used, ["rotated-from-ms-refresh-seed", "ms-refresh-seed"]);
  assert.equal(result.status, "ready");
});
