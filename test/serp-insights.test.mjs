import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import {
  aboveTheFold,
  aiOverviewPlacement,
  featureCodes,
  parseDataForSeoFeatures,
  parseSerperFeatures,
  unpackFeatures
} from "../shared/serp-features.js";
import {
  buildPageSerpInsights,
  dailyTurbulence,
  discoveredCompetitors,
  keywordGroups,
  positionChecks,
  positionVerdict,
  searchConsolePositions,
  rankDrops,
  rankMoves,
  shareOfVoice,
  topicClusters,
  turbulence
} from "../shared/serp-insights.js";
import { chatMessage } from "../worker/lib/slack.js";
import { deliverRankAlerts } from "../worker/lib/rank-alerts.js";
import { app } from "../worker/index.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { rankTrackingForAudit } from "../worker/lib/rank-tracking.js";
import { alertRules, recordSerpTurbulence, saveAlertRules } from "../worker/lib/serp-snapshots.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;
const OWNER = "owner@example.com";

const DATAFORSEO = {
  tasks: [
    {
      status_code: 20000,
      result: [
        {
          items: [
            { type: "organic", rank_group: 1, rank_absolute: 3, url: "https://rival.com/crm" },
            { type: "ai_overview", rank_absolute: 1, references: [{ url: "https://reviews.net/x" }] },
            {
              type: "featured_snippet",
              rank_absolute: 2,
              url: "https://reviews.net/best-crm",
              title: "Best CRM"
            },
            {
              type: "people_also_ask",
              rank_absolute: 4,
              items: [
                { title: "Which CRM is cheapest?", expanded_element: [{ url: "https://site.com/pricing" }] },
                { title: "Is a CRM worth it for small teams?", expanded_element: [{ url: "https://x.org/a" }] }
              ]
            },
            { type: "organic", rank_group: 2, rank_absolute: 5, url: "https://site.com/crm" },
            { type: "video", rank_absolute: 6, items: [{ url: "https://www.youtube.com/watch?v=1" }] },
            { type: "knowledge_graph", rank_absolute: 0 },
            { type: "related_searches", rank_absolute: 9, items: ["crm free", "crm for startups"] }
          ]
        }
      ]
    }
  ]
};

test("DataForSEO pages give the real block order, snippet owner, questions and placement", () => {
  const features = parseDataForSeoFeatures(DATAFORSEO);
  assert.deepEqual(features.layout, ["ai", "fs", "o1", "paa", "o2", "video"]);
  assert.equal(features.estimated, false);
  assert.deepEqual(features.snippet, { domain: "reviews.net", url: "https://reviews.net/best-crm" });
  assert.deepEqual(features.questions[0], { q: "Which CRM is cheapest?", domain: "site.com" });
  assert.deepEqual(features.videos, ["youtube.com"]);
  assert.deepEqual(features.related, ["crm free", "crm for startups"]);
  assert.deepEqual(featureCodes(features), ["ai", "fs", "paa", "video", "kg"]);
  assert.equal(aiOverviewPlacement(features), "top");
  const fold = aboveTheFold(features, 2);
  assert.deepEqual(fold.blocksAbove, ["ai", "fs", "paa"]);
  assert.equal(fold.visible, false, "an AI Overview, snippet and questions push #2 below the fold");
  assert.equal(aboveTheFold(features, 7), null);
  assert.deepEqual(unpackFeatures(JSON.stringify(features)), features, "what is stored reads back the same");
  assert.equal(unpackFeatures("not json"), null);
});

test("serper.dev pages give the same shape with an estimated order", () => {
  const features = parseSerperFeatures({
    organic: [
      { link: "https://a.com/", position: 1 },
      { link: "https://b.com/", position: 2 },
      { link: "https://c.com/", position: 3 }
    ],
    answerBox: { link: "https://a.com/answer" },
    peopleAlsoAsk: [{ question: "What is a CRM?", link: "https://b.com/what" }],
    places: [{ title: "CRM Shop" }],
    videos: [{ link: "https://vimeo.com/1" }],
    relatedSearches: [{ query: "crm tools" }]
  });
  assert.equal(features.estimated, true);
  assert.deepEqual(features.layout, ["fs", "local", "o1", "paa", "o2", "o3", "video"]);
  assert.deepEqual(features.local, ["CRM Shop"]);
  assert.equal(aiOverviewPlacement(features), null);
});

const urlArb = fc.constantFrom(
  ...["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"].map((n) => `https://${n}.com/`)
);
const resultsArb = fc
  .uniqueArray(urlArb, { minLength: 1, maxLength: 10 })
  .map((urls) => urls.map((url, index) => ({ position: index + 1, url })));

test("turbulence is 0 for an unchanged top 10, 10 for a fully new one, symmetric and bounded", () => {
  fc.assert(
    fc.property(resultsArb, resultsArb, (a, b) => {
      const score = turbulence(a, b);
      assert.ok(score >= 0 && score <= 10);
      assert.equal(score, turbulence(b, a));
      assert.equal(turbulence(a, a), 0);
    })
  );
  const ten = (prefix) =>
    Array.from({ length: 10 }, (_, i) => ({ position: i + 1, url: `https://${prefix}${i}.com/` }));
  assert.equal(turbulence(ten("x"), ten("y")), 10);
  assert.equal(turbulence([], ten("y")), null);
  assert.deepEqual(
    dailyTurbulence([
      [ten("x"), ten("x")],
      [ten("x"), ten("y")]
    ]),
    { score: 5, keywords: 2 }
  );
});

const latestArb = fc.array(
  fc.record({ keyword: fc.constantFrom("k1", "k2", "k3", "k4", "k5"), results: resultsArb, position: fc.nat(10) }),
  { maxLength: 6 }
);

test("share of voice never passes 100% across all sites and grows when you climb", () => {
  fc.assert(
    fc.property(latestArb, (rows) => {
      const latest = [...new Map(rows.map((row) => [row.keyword, row])).values()];
      const everyone = [...new Set(latest.flatMap((row) => row.results.map((hit) => new URL(hit.url).hostname)))];
      const total = shareOfVoice(latest, { domain: "a.com", competitors: everyone }).rows.reduce(
        (sum, row) => sum + row.share,
        0
      );
      assert.ok(total <= 100.5, `total ${total}`);
      for (const row of discoveredCompetitors(latest, { domain: "a.com" })) assert.notEqual(row.domain, "a.com");
    })
  );
  const at = (position) => [
    {
      keyword: "k",
      results: [
        { position, url: "https://a.com/" },
        { position: position === 1 ? 2 : 1, url: "https://b.com/" }
      ]
    }
  ];
  assert.ok(
    shareOfVoice(at(1), { domain: "a.com" }).rows[0].share > shareOfVoice(at(2), { domain: "a.com" }).rows[0].share
  );
});

test("a rank drop alert fires exactly when a keyword falls by the threshold or leaves the top 10", () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 10 }), fc.nat(10), fc.integer({ min: 1, max: 10 }), (from, to, threshold) => {
      const drops = rankDrops([{ keyword: "k", position: from }], [{ keyword: "k", position: to }], threshold);
      const expected = to === 0 || to - from >= threshold;
      assert.equal(drops.length, expected ? 1 : 0, `${from} -> ${to} at ${threshold}`);
    })
  );
  assert.deepEqual(rankDrops([{ keyword: "k", position: 0 }], [{ keyword: "k", position: 0 }]), []);
});

test("rank moves: gains, top-N crossings and page switches match their definitions for every pair of positions", () => {
  const pos = fc.integer({ min: 0, max: 30 });
  fc.assert(
    fc.property(pos, pos, fc.integer({ min: 1, max: 10 }), fc.boolean(), (from, to, gainBy, samePage) => {
      const moves = rankMoves(
        [{ keyword: "k", position: from, depth: 30, url: "https://a.com/x" }],
        [{ keyword: "k", position: to, depth: 30, url: samePage ? "https://a.com/x/" : "https://a.com/y" }],
        { gainBy, bands: [3, 10] }
      );
      const inBand = (p, band) => p > 0 && p <= band;
      const gained = to > 0 && (from === 0 || from - to >= gainBy);
      assert.equal(moves.gained.length, gained ? 1 : 0, `gain ${from} -> ${to} at ${gainBy}`);
      const entered = [3, 10].find((band) => inBand(to, band) && !inBand(from, band));
      assert.deepEqual(
        moves.entered.map((row) => row.band),
        entered ? [entered] : [],
        `enter ${from} -> ${to}`
      );
      const left = [10, 3].find((band) => inBand(from, band) && !inBand(to, band));
      assert.deepEqual(
        moves.left.map((row) => row.band),
        left ? [left] : [],
        `leave ${from} -> ${to}`
      );
      assert.equal(moves.pageChanged.length, !samePage && from > 0 && to > 0 ? 1 : 0);
      assert.ok(!(moves.entered.length && moves.left.length), "a keyword never enters and leaves at once");
    })
  );
  const off = rankMoves(
    [{ keyword: "k", position: 12, url: "https://a.com/x" }],
    [{ keyword: "k", position: 2, url: "https://a.com/y" }],
    { gains: false, pages: false, bands: [] }
  );
  assert.deepEqual(off, { gained: [], entered: [], left: [], pageChanged: [] });
  const shallow = rankMoves([{ keyword: "k", position: 0, depth: 10 }], [{ keyword: "k", position: 15, depth: 100 }], {
    bands: [20]
  });
  assert.deepEqual(shallow.entered, [], "a keyword unseen in a top-10 check may already have been in the top 20");
  assert.deepEqual(rankMoves([], [{ keyword: "new", position: 1 }]).gained, [], "a first check is not a gain");
});

test("keywords sharing 3+ result pages form one cluster; groups total their keywords", () => {
  const page = (...letters) => letters.map((letter, index) => ({ position: index + 1, url: `https://${letter}.com/` }));
  const latest = [
    { keyword: "crm pricing", position: 2, url: "https://site.com/p", results: page("a", "b", "c", "d") },
    { keyword: "crm cost", position: 4, url: "https://site.com/c", results: page("b", "a", "c", "e") },
    { keyword: "email tool", position: 0, url: "", results: page("x", "y", "z") }
  ];
  assert.deepEqual(topicClusters(latest), [
    { name: "crm cost", keywords: ["crm cost", "crm pricing"], bestPosition: 2, ownPages: 2 }
  ]);
  const groups = keywordGroups(
    latest,
    [
      { keyword: "crm pricing", tag: "pricing" },
      { keyword: "crm cost", tag: "pricing" }
    ],
    {
      domain: "site.com"
    }
  );
  assert.deepEqual(
    groups.map((row) => [row.tag, row.keywords, row.top3, row.top10, row.averagePosition]),
    [["pricing", 2, 1, 2, 3]]
  );
});

test("clusters form around a hub keyword, so hub pages shared by neighbouring topics don't chain them together", () => {
  const results = (urls) => urls.map((url, index) => ({ position: index + 1, url }));
  const latest = [];
  const topics = 40;
  for (let topic = 0; topic < topics; topic += 1) {
    const own = Array.from({ length: 15 }, (_, index) => `https://t${topic}-${index}.com/`);
    const hubs = Array.from({ length: 4 }, (_, index) => `https://hub${topic}-${index}.com/`);
    const before = Array.from({ length: 4 }, (_, index) => `https://hub${(topic + topics - 1) % topics}-${index}.com/`);
    for (let index = 0; index < 25; index += 1) {
      const mine = own.filter((_, at) => (at + index) % 3 !== 0).slice(0, 6);
      const shared = index % 2 ? hubs : before;
      latest.push({
        keyword: `topic ${topic} kw ${index}`,
        position: 0,
        url: "",
        results: results([...mine, ...shared])
      });
    }
  }
  const clusters = topicClusters(latest);
  assert.ok(clusters.length >= topics, `expected at least ${topics} clusters, got ${clusters.length}`);
  assert.ok(Math.max(...clusters.map((row) => row.keywords.length)) <= 50);
  for (const cluster of clusters) {
    const topicsIn = new Set(cluster.keywords.map((keyword) => keyword.split(" kw ")[0]));
    assert.ok(topicsIn.size <= 2, `${cluster.name} mixes ${topicsIn.size} topics`);
  }
});

test("two disjoint topics joined by one bridging pair never merge into one cluster", () =>
  fc.assert(
    fc.property(fc.integer({ min: 2, max: 8 }), fc.integer({ min: 2, max: 8 }), (left, right) => {
      const results = (prefix, extra = []) =>
        [...Array.from({ length: 5 }, (_, index) => `https://${prefix}${index}.com/`), ...extra].map((url, index) => ({
          position: index + 1,
          url
        }));
      const bridge = ["https://b1.com/", "https://b2.com/", "https://b3.com/"];
      const rows = [
        ...Array.from({ length: left }, (_, index) => ({
          keyword: `a${index}`,
          position: 0,
          results: results("a", index === left - 1 ? bridge : [])
        })),
        ...Array.from({ length: right }, (_, index) => ({
          keyword: `b${index}`,
          position: 0,
          results: results("b", index === 0 ? bridge : [])
        }))
      ];
      const clusters = topicClusters(rows);
      for (const cluster of clusters) {
        const sides = new Set(cluster.keywords.map((keyword) => keyword[0]));
        if (sides.size > 1) return cluster.keywords.length === 2;
      }
      return true;
    })
  ));

test("the ranking page is checked for People also ask answers and for a better page", () => {
  const tracking = {
    status: "ready",
    keywords: [
      {
        keyword: "crm pricing",
        position: 4,
        url: "https://site.com/",
        serp: { questions: ["How much does a CRM cost?", "Is there a free CRM plan?"] }
      }
    ]
  };
  const pages = [
    {
      url: "https://site.com/",
      title: "Site home",
      h1: "Welcome",
      headings: [{ text: "Welcome" }],
      text: "A free CRM plan is there for small teams."
    },
    { url: "https://site.com/crm-pricing", title: "CRM pricing plans", h1: "CRM pricing", headings: [], text: "" }
  ];
  const insights = buildPageSerpInsights(tracking, pages);
  assert.deepEqual(insights.questions, [
    { keyword: "crm pricing", url: "https://site.com/", missing: ["How much does a CRM cost?"], answered: 1 }
  ]);
  assert.equal(insights.wrongPages[0].betterUrl, "https://site.com/crm-pricing");
});

test("our rank check and Search Console only disagree past a 3-place gap, and say which way", () => {
  fc.assert(
    fc.property(fc.nat(10), fc.float({ min: 1, max: 60, noNaN: true }), (tracked, console) => {
      const verdict = positionVerdict(tracked, console);
      const seen = tracked || 11;
      if (seen > 10 && console > 10) assert.equal(verdict, "agree");
      else if (seen - console >= 3) assert.equal(verdict, "lower");
      else if (console - seen >= 3) assert.equal(verdict, "higher");
      else assert.equal(verdict, "agree");
    })
  );
  const positions = searchConsolePositions([
    { query: "Best CRM", pageUrl: "https://site.com/crm", position: 2, impressions: 300, source: "search-console-api" },
    { query: "best crm", pageUrl: "https://site.com/", position: 10, impressions: 100, source: "search-console-api" },
    { query: "imported", position: 1, impressions: 5, source: "csv" }
  ]);
  assert.deepEqual(positions.get("best crm"), {
    position: 4,
    impressions: 400,
    clicks: 0,
    url: "https://site.com/crm"
  });
  assert.equal(positions.has("imported"), false, "only Search Console rows count");
  const check = positionChecks([
    { keyword: "best crm", position: 9, url: "https://site.com/crm", gsc: positions.get("best crm") },
    {
      keyword: "crm api",
      position: 3,
      url: "https://site.com/api",
      gsc: { position: 3.4, impressions: 50, url: "https://site.com/docs" }
    },
    {
      keyword: "crm tools",
      position: 2,
      url: "https://site.com/tools",
      gsc: { position: 2.2, impressions: 80, url: "https://site.com/tools/" }
    },
    { keyword: "no data", position: 1, url: "", gsc: null }
  ]);
  assert.equal(check.checked, 3);
  assert.equal(check.agree, 1);
  assert.deepEqual(
    check.rows.map((row) => [row.keyword, row.verdict, row.searchConsoleUrl]),
    [
      ["best crm", "lower", ""],
      ["crm api", "agree", "https://site.com/docs"]
    ]
  );
});

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      if (!objects.has(key)) return null;
      const text = objects.get(key);
      return { text: async () => text, json: async () => JSON.parse(text) };
    },
    async put(key, value) {
      objects.set(key, String(value));
    },
    async delete() {}
  };
}

test("rank checks keep result features, alert on drops and serve every insight from saved pages", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  let page = 1;
  const fetcher = async (_url, init) => {
    const { q } = JSON.parse(String(init.body));
    const own = q === "best crm" ? page : 2;
    const rows = ["https://rival.com/crm", "https://reviews.net/crm", "https://compare.io/crm"];
    rows.splice(own - 1, 0, "https://site.com/crm");
    return Response.json({
      organic: rows.map((link, index) => ({ link, position: index + 1 })),
      peopleAlsoAsk: [{ question: "Which CRM is best for startups?", link: "https://reviews.net/x" }]
    });
  };
  const job = { owner_email: OWNER, access_mode: "founder-override", target_url: "https://site.com/" };
  const input = {
    keywordRows: [{ keyword: "best crm" }, { keyword: "crm tools" }],
    searchConsoleRows: [
      {
        query: "crm tools",
        pageUrl: "https://site.com/crm",
        position: 9,
        impressions: 40,
        source: "search-console-api"
      }
    ],
    competitorUrls: ["https://rival.com"],
    fetcher
  };
  const start = Date.now() - 8 * DAY;
  const env = { WAITLIST_DB: db, REPORTS: memoryBucket(), SERPER_API_KEY: "key" };
  const first = await rankTrackingForAudit(env, job, { ...input, now: start });
  assert.deepEqual(first.drops.rows, []);
  assert.deepEqual(first.keywords[0].serp.questions, ["Which CRM is best for startups?"]);
  page = 4;
  const later = await rankTrackingForAudit({ ...env, REPORTS: memoryBucket() }, job, {
    ...input,
    now: start + 7 * DAY
  });
  assert.deepEqual(later.drops, {
    threshold: 3,
    rows: [
      {
        keyword: "best crm",
        from: 1,
        to: 4,
        depth: 10,
        url: "https://site.com/crm",
        since: new Date(start).toISOString()
      }
    ],
    moves: {
      gained: [],
      entered: [],
      left: [{ keyword: "best crm", from: 1, to: 4, depth: 10, url: "https://site.com/crm", band: 3 }],
      pageChanged: []
    }
  });
  assert.equal(db.rows(`SELECT * FROM serp_snapshots WHERE features_json IS NOT NULL`).length, 4);

  const alert = chatMessage("discord", "rank.dropped", {
    url: "https://site.com/",
    report_id: "r1",
    drops: later.drops.rows
  });
  assert.match(JSON.stringify(alert), /best crm: #1 → #4/);

  const turbulenceRun = await recordSerpTurbulence(env, start + 8 * DAY);
  assert.equal(turbulenceRun.day, new Date(start + 7 * DAY).toISOString().slice(0, 10));
  assert.equal(await recordSerpTurbulence(env, start + 8 * DAY), null, "one score a day");

  const stamp = new Date().toISOString();
  const report = {
    id: "rep-serp-insights-1",
    url: "https://site.com/",
    origin: "https://site.com",
    findings: [],
    summary: {},
    rankTracking: later
  };
  db.insert("audit_reports", {
    id: report.id,
    url: report.url,
    origin: report.origin,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "seeded",
    target_host: "site.com",
    expires_at: new Date(Date.now() + 30 * DAY).toISOString()
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: stamp,
    expires_at: new Date(Date.now() + DAY).toISOString(),
    last_seen_at: stamp,
    access_mode: "founder-override"
  });
  const call = (method, body) =>
    app.fetch(
      new Request(`https://seofixkit.com/api/reports/${report.id}/serp-insights`, {
        method,
        headers: {
          cookie: `sfk_beta_session=${token}`,
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.7"
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  {
    const got = await call("GET");
    const body = await got.json();
    assert.equal(got.status, 200, JSON.stringify(body));
    const { serp } = body;
    assert.equal(serp.site, "site.com");
    assert.equal(serp.keywords, 2);
    assert.deepEqual(
      serp.drops.rows.map((row) => row.keyword),
      ["best crm"]
    );
    assert.deepEqual(
      serp.features.counts.map((row) => row.code),
      ["paa"]
    );
    assert.ok(serp.competitors.some((row) => row.domain === "reviews.net" && !row.named));
    assert.equal(serp.shareOfVoice.rows[0].own, true);
    assert.deepEqual(
      serp.positionCheck.rows.map((row) => [row.keyword, row.tracked, row.searchConsole, row.verdict]),
      [["crm tools", 2, 9, "higher"]]
    );
    assert.equal(serp.pageTypes.keywords, 2, "each tracked keyword's top results get a page type");
    assert.ok(serp.pageTypes.rows.every((row) => row.results.length === 4 && row.takeaway));

    const tagged = await call("PUT", { keyword: "best crm", tags: ["money", " money ", "core"], dropBy: 5 });
    assert.equal(tagged.status, 200);
    const after = (await tagged.json()).serp;
    assert.deepEqual(
      after.groups.map((row) => [row.tag, row.keywords]),
      [
        ["core", 1],
        ["money", 1]
      ]
    );
    assert.equal(after.drops.threshold, 5);
    assert.equal((await call("PUT", { keyword: "not tracked", tags: ["x"] })).status, 400);
    assert.equal((await call("PUT", { dropBy: 0 })).status, 400);
  }
});

test("alert rules default on, save partially, and route moves to rank.dropped, rank.improved and rank.page_changed", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const owner = "owner@site.com";
  assert.deepEqual(await alertRules(env, owner, "site.com"), {
    dropBy: 3,
    gainBy: 3,
    gains: true,
    bands: [3, 10],
    pages: true
  });
  assert.equal((await saveAlertRules(env, owner, "site.com", { bands: [10, 101] })).ok, false);
  assert.equal((await saveAlertRules(env, owner, "site.com", { dropBy: 5 })).ok, true);
  await saveAlertRules(env, owner, "site.com", { notifyGains: false, bands: "1, 20" });
  assert.deepEqual(await alertRules(env, owner, "site.com"), {
    dropBy: 5,
    gainBy: 5,
    gains: false,
    bands: [1, 20],
    pages: true
  });
  await saveAlertRules(env, owner, "site.com", { bands: [] });
  assert.deepEqual((await alertRules(env, owner, "site.com")).bands, []);

  db.insert("api_webhooks", {
    id: "w1",
    owner_email: owner,
    url: "https://hooks.example.com/in",
    events_json: '["rank.dropped","rank.improved","rank.page_changed"]',
    created_at: "2026-12-07T00:00:00.000Z",
    updated_at: "2026-12-07T00:00:00.000Z"
  });
  const moves = rankMoves(
    [
      { keyword: "up", position: 12, url: "https://site.com/a" },
      { keyword: "down", position: 2, url: "https://site.com/b" },
      { keyword: "switch", position: 6, url: "https://site.com/c" }
    ],
    [
      { keyword: "up", position: 3, url: "https://site.com/a" },
      { keyword: "down", position: 4, url: "https://site.com/b" },
      { keyword: "switch", position: 6, url: "https://site.com/d" }
    ]
  );
  await deliverRankAlerts(env, owner, {
    drops: [],
    moves,
    threshold: 3,
    email: {},
    payload: { url: "https://site.com/" }
  });
  const events = db.rows(`SELECT event_type, payload_json FROM api_webhook_events ORDER BY event_type`);
  assert.deepEqual(
    events.map((row) => row.event_type),
    ["rank.dropped", "rank.improved", "rank.page_changed"]
  );
  const data = (type) => JSON.parse(events.find((row) => row.event_type === type).payload_json).data;
  assert.deepEqual(
    data("rank.dropped").left.map((row) => [row.keyword, row.band]),
    [["down", 3]]
  );
  assert.deepEqual(
    data("rank.improved").entered.map((row) => [row.keyword, row.band]),
    [["up", 3]]
  );
  assert.equal(data("rank.page_changed").changes[0].from_url, "https://site.com/c");
  for (const type of ["rank.improved", "rank.page_changed"]) {
    assert.match(
      JSON.stringify(chatMessage("slack", type, data(type))),
      type === "rank.improved" ? /up entered the top 3/ : /switch/
    );
  }
});
