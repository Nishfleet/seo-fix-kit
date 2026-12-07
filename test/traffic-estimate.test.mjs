import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildTrafficEstimate,
  measuredTraffic,
  parseBulkTraffic,
  parseRadarRank,
  parseSimilarwebProfile,
  parseTrancoRanks,
  trafficEstimateLines
} from "../shared/traffic-estimate.js";
import { trafficEstimate } from "../worker/lib/traffic-estimate.js";
import { createTestD1 } from "./support/d1.mjs";

const payload = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

function proEnv(extra = {}) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  return { REPORTS: memoryBucket(), WAITLIST_DB: db, ...extra };
}

const who = { ownerEmail: "pro@x.co", accessMode: "" };
const now = Date.parse("2026-12-07T10:00:00Z");

test("Tranco and Radar answers parse to a rank, a 30-day move and a bucket", () => {
  assert.deepEqual(
    parseTrancoRanks({
      ranks: [
        { date: "2026-12-06", rank: 900 },
        { date: "2026-11-07", rank: 1200 },
        { date: "bad", rank: 5 }
      ]
    }),
    { rank: 900, date: "2026-12-06", since: "2026-11-07", change: 300 }
  );
  assert.equal(parseTrancoRanks({ ranks: [] }), null);
  assert.deepEqual(
    parseRadarRank({ result: { details_0: { bucket: "200000", categories: [{ name: "Shopping" }] } } }),
    { rank: null, bucket: 200000, categories: ["Shopping"] }
  );
  assert.equal(parseRadarRank({ result: {} }), null);
});

test("own Search Console clicks calibrate a rival's estimate and narrow its band", () => {
  const measured = measuredTraffic({
    windowDays: 28,
    sources: { searchConsole: "sc-domain:mine.com" },
    totals: { clicks: 2800 },
    aiReferrals: { sessions: 56 }
  });
  assert.deepEqual(measured, { searchClicks: 3000, aiSessions: 60, windowDays: 28 });
  const rival = buildTrafficEstimate({
    target: "rival.com",
    own: "mine.com",
    overview: { organic: { traffic: 10000 }, history: [] },
    ownOverview: { organic: { traffic: 1500 } },
    measured
  });
  assert.equal(rival.label, "Estimate");
  assert.deepEqual(rival.organic, {
    monthly: 20000,
    low: 13333,
    high: 30000,
    confidence: "medium",
    basis: "calibrated",
    calibration: 2,
    model: 10000
  });
  assert.equal(rival.measured, null, "measured figures are only shown for the audited site");
  const own = buildTrafficEstimate({
    target: "mine.com",
    own: "mine.com",
    overview: { organic: { traffic: 1500 }, history: [] },
    measured
  });
  assert.equal(own.organic.monthly, 1500);
  assert.equal(own.organic.calibration, 2);
  assert.equal(own.measured.aiSessions, 60);
  assert.ok(trafficEstimateLines(own).some((line) => /AI assistants: about 60/.test(line)));
});

test("without calibration the band is x/÷2 and low confidence, and no source gives an honest empty line", () => {
  const rough = buildTrafficEstimate({
    target: "rival.com",
    own: "mine.com",
    overview: {
      organic: { traffic: 400 },
      history: [
        { month: "2025-11", traffic: 200 },
        { month: "2026-11", traffic: 300 }
      ]
    }
  });
  assert.deepEqual(
    [rough.organic.low, rough.organic.high, rough.organic.confidence, rough.yearChange],
    [200, 800, "low", 50]
  );
  const none = buildTrafficEstimate({ target: "rival.com", own: "mine.com", sources: { dataforseo: "off" } });
  assert.equal(none.organic, null);
  assert.deepEqual(trafficEstimateLines(none), ["No source had figures for this site yet."]);
  assert.equal(none.sources.find((source) => source.id === "dataforseo").status, "off");
});

test("with no data keys only the free ranks run, and Radar waits for its token", async () => {
  const env = proEnv();
  const urls = [];
  const rankFetcher = async (url) => {
    urls.push(String(url));
    return Response.json({ ranks: [{ date: "2026-12-06", rank: 4321 }] });
  };
  const result = await trafficEstimate(
    env,
    who,
    { target: "rival.com", own: "mine.com", market: "US", measured: null },
    { rankFetcher, now }
  );
  assert.deepEqual(urls, ["https://tranco-list.eu/api/ranks/domain/rival.com"]);
  assert.equal(result.ranks.tranco.rank, 4321);
  assert.equal(result.organic, null);
  const status = Object.fromEntries(result.sources.map((source) => [source.id, source.status]));
  assert.equal(status.dataforseo, "off");
  assert.equal(status.radar, "off");
  assert.equal(status.tranco, "used");
  await trafficEstimate(env, who, { target: "rival.com", own: "mine.com", market: "US" }, { rankFetcher, now });
  assert.equal(urls.length, 1, "ranks are cached for a week");
});

test("with keys set it buys the overview once, calibrates with the own site, and refuses teaser owners", async () => {
  const env = proEnv({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", CLOUDFLARE_RADAR_TOKEN: "t" });
  const paths = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    paths.push(`${String(url).split("/v3")[1]} ${task.target}`);
    if (String(url).includes("domain_rank_overview"))
      return Response.json(payload([{ metrics: { organic: { etv: task.target === "mine.com" ? 1000 : 8000 } } }]));
    return Response.json(payload([]));
  };
  const rankFetcher = async (url, init) => {
    if (String(url).includes("radar")) {
      assert.equal(init.headers.authorization, "Bearer t");
      return Response.json({ result: { details_0: { rank: 80 } } });
    }
    return new Response("", { status: 404 });
  };
  const measured = { searchClicks: 1500, aiSessions: 0, windowDays: 28 };
  const result = await trafficEstimate(
    env,
    who,
    { target: "rival.com", own: "mine.com", market: "US", measured },
    { fetcher, rankFetcher, now }
  );
  assert.equal(result.organic.monthly, 12000);
  assert.equal(result.organic.basis, "calibrated");
  assert.equal(result.ranks.radar.rank, 80);
  assert.equal(result.ranks.tranco, null);
  assert.equal(paths.filter((path) => path.includes("domain_rank_overview")).length, 2);
  await assert.rejects(
    trafficEstimate(proEnv(), { ownerEmail: "free@x.co", accessMode: "" }, { target: "a.com", market: "US" }, { now }),
    (error) => error.status === 402
  );
});

test("Similarweb profiles parse from either field shape, and bulk rows follow the asked order", () => {
  assert.deepEqual(
    parseSimilarwebProfile({ data: { traffic: { monthly_visits: "12000.4" }, ranks: { global_rank: 900 } } }),
    {
      visits: 12000,
      globalRank: 900,
      searchShare: null
    }
  );
  assert.equal(
    parseSimilarwebProfile({ data: { monthlyVisits: 50, trafficSources: { search: 0.4 } } }).searchShare,
    0.4
  );
  assert.equal(parseSimilarwebProfile({ data: {} }), null);
  assert.deepEqual(
    parseBulkTraffic(["b.com", "a.com"], payload([{ target: "a.com", metrics: { organic: { etv: 10.6, count: 3 } } }])),
    [
      { domain: "b.com", organic: null, organicKeywords: null, paid: null },
      { domain: "a.com", organic: 11, organicKeywords: 3, paid: null }
    ]
  );
});

test("compare buys one bulk call for every domain and calibrates rivals but not the site itself", async () => {
  const env = proEnv({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", TRAFFIC_TRANCO: "false" });
  const bulk = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    if (String(url).includes("bulk_traffic_estimation")) {
      bulk.push(task.targets);
      return Response.json(
        payload(
          task.targets.map((target) => ({ target, metrics: { organic: { etv: target === "mine.com" ? 1000 : 4000 } } }))
        )
      );
    }
    if (String(url).includes("domain_rank_overview"))
      return Response.json(payload([{ metrics: { organic: { etv: 1000 } } }]));
    return Response.json(payload([]));
  };
  const result = await trafficEstimate(
    env,
    who,
    {
      target: "mine.com",
      own: "mine.com",
      market: "US",
      measured: { searchClicks: 2000, aiSessions: 0, windowDays: 28 },
      compare: ["rival.com", "mine.com", "other.com"]
    },
    { fetcher, now }
  );
  assert.deepEqual(bulk, [["mine.com", "other.com", "rival.com"]]);
  assert.deepEqual(
    result.compare.map((row) => [row.domain, row.estimate.monthly, row.estimate.confidence]),
    [
      ["mine.com", 1000, "low"],
      ["rival.com", 8000, "medium"],
      ["other.com", 8000, "medium"]
    ]
  );
  assert.equal(result.sources.find((source) => source.id === "tranco").status, "off");
});

test("Similarweb only runs when the model has no figure, is charged once, and is cached for a month", async () => {
  const env = proEnv({ OPENWEBNINJA_API_KEY: "k", TRAFFIC_TRANCO: "false" });
  const calls = [];
  const rankFetcher = async (url, init) => {
    calls.push([String(url), init.headers["x-api-key"]]);
    return Response.json({ data: { traffic: { visits: 30000 } } });
  };
  const run = () =>
    trafficEstimate(env, who, { target: "rival.com", own: "mine.com", market: "US" }, { rankFetcher, now });
  const first = await run();
  assert.deepEqual(calls, [
    ["https://api.openwebninja.com/realtime-similarweb-data/website-traffic-profile?domain=rival.com", "k"]
  ]);
  assert.equal(first.allChannel.visits, 30000);
  assert.ok(trafficEstimateLines(first).some((line) => /all-channel estimate: about 30,000/.test(line)));
  await run();
  assert.equal(calls.length, 1);

  const withModel = proEnv({
    OPENWEBNINJA_API_KEY: "k",
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    TRAFFIC_TRANCO: "false"
  });
  const fetcher = async (url) =>
    Response.json(
      payload(String(url).includes("domain_rank_overview") ? [{ metrics: { organic: { etv: 500 } } }] : [])
    );
  const modelled = await trafficEstimate(
    withModel,
    who,
    { target: "rival.com", own: "mine.com", market: "US" },
    { fetcher, rankFetcher, now }
  );
  assert.equal(modelled.allChannel, null);
  assert.equal(modelled.sources.find((source) => source.id === "similarweb").status, "spare");
  assert.equal(calls.length, 1);
});
