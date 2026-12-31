import assert from "node:assert/strict";
import test from "node:test";
import { entityFindings, lookupWikidataEntity, officialSiteVariants } from "../shared/entity-rules.js";
import { GA4_AI_FILTER, aiReferralSummary } from "../worker/lib/google.js";

const row = (host, source, page, sessions, events = 0, channel = "Referral") => ({
  dimensionValues: [{ value: host }, { value: source }, { value: page }, { value: channel }],
  metricValues: [{ value: String(sessions) }, { value: String(events) }]
});

test("GA4 rows become AI assistant visits by source and landing page, for this host only", () => {
  const summary = aiReferralSummary(
    [
      row("shop.example", "chatgpt.com", "/guide?utm=x", 5, 1),
      row("www.shop.example", "perplexity.ai", "/guide", 2),
      row("shop.example", "gemini.google.com", "/", 1),
      row("other.example", "chatgpt.com", "/", 40),
      row("shop.example", "google", "/", 90)
    ],
    "shop.example"
  );
  assert.equal(summary.sessions, 8);
  assert.equal(summary.keyEvents, 1);
  assert.deepEqual(
    summary.sources.map((item) => item.source),
    ["ChatGPT", "Perplexity", "Gemini"]
  );
  assert.deepEqual(summary.pages[0], { path: "/guide", sessions: 7 });
});

test("GA4's own AI Assistant channel counts assistants we don't name, and Grok is named", () => {
  const summary = aiReferralSummary(
    [
      row("shop.example", "grok.com", "/", 3),
      row("shop.example", "Kimi.com", "/pricing", 2, 1, "AI Assistant"),
      row("shop.example", "", "/", 1, 0, "AI Assistant"),
      row("shop.example", "kimi.com", "/", 4, 0, "Referral")
    ],
    "shop.example"
  );
  assert.deepEqual(
    summary.sources.map((item) => [item.source, item.sessions]),
    [
      ["Grok", 3],
      ["kimi.com", 2],
      ["Other AI assistant", 1]
    ]
  );
  assert.equal(summary.sessions, 6);
  const [byName, byChannel] = GA4_AI_FILTER.orGroup.expressions.map((item) => item.filter);
  assert.equal(byName.fieldName, "sessionSource");
  assert.match("grok.com", new RegExp(byName.stringFilter.value));
  assert.deepEqual(byChannel, {
    fieldName: "sessionDefaultChannelGroup",
    stringFilter: { matchType: "EXACT", value: "AI Assistant" }
  });
});

test("Wikidata lookup asks for every official-website spelling and reads the first item", async () => {
  assert.equal(officialSiteVariants("www.shop.example").length, 8);
  let asked = "";
  const found = await lookupWikidataEntity(async (url) => {
    asked = new URL(url).searchParams.get("srsearch");
    return Response.json({ query: { search: [{ title: "Q42" }] } });
  }, "shop.example");
  assert.match(asked, /^haswbstatement:P856=https:\/\/shop\.example\|/);
  assert.deepEqual(found, { checked: true, item: "Q42" });
  assert.deepEqual(entityFindings({ wikidata: found, hostname: "shop.example" }), []);
  const none = await lookupWikidataEntity(async () => Response.json({ query: { search: [] } }), "shop.example");
  assert.equal(entityFindings({ wikidata: none, hostname: "shop.example" }).length, 1);
  assert.equal(await lookupWikidataEntity(async () => new Response("", { status: 503 }), "shop.example"), null);
  assert.deepEqual(entityFindings({ wikidata: null }), []);
});

test("forecast: clicks at the target positions, lowered where an AI Overview shows", async () => {
  const { searchForecast, aiOverviewFactor, typicalCtr } = await import("../shared/proof-forecast.js");
  assert.equal(aiOverviewFactor(1), 0.42);
  assert.ok(aiOverviewFactor(5) > aiOverviewFactor(2) && aiOverviewFactor(12) === 0.806);
  const report = {
    searchOpportunities: {
      status: "ready",
      range: { startDate: "2026-11-01", endDate: "2026-11-30" },
      strikingDistance: [
        {
          url: "https://shop.example/a",
          queries: [
            { query: "oak table", impressions: 1000, position: 8 },
            { query: "pine table", impressions: 1000, position: 8 }
          ]
        }
      ]
    },
    rankTracking: {
      keywords: [
        { keyword: "oak table", aiOverview: { shown: true } },
        { keyword: "pine table", aiOverview: null }
      ]
    }
  };
  const forecast = searchForecast(report);
  const oak = forecast.rows.find((row) => row.query === "oak table");
  const pine = forecast.rows.find((row) => row.query === "pine table");
  assert.equal(oak.aiOverview, true);
  assert.equal(pine.targets[0].clicks, Math.round(1000 * typicalCtr(3)));
  assert.ok(oak.targets[0].clicks < pine.targets[0].clicks);
  assert.equal(forecast.totals.gainAtTop3, oak.targets[0].gain + pine.targets[0].gain);
  assert.equal(searchForecast({}).status, "skipped");
});

test("proof: before/after per fix, split test uplift, goals and clicks at stake", async () => {
  const { fixImpact, splitTestGroups, splitTestResult, goalProgress, clicksAtStake } =
    await import("../shared/proof-forecast.js");
  const days = (from, count, page, clicks) =>
    Array.from({ length: count }, (_, index) => ({
      day: new Date(Date.parse(from) + index * 86_400_000).toISOString().slice(0, 10),
      page,
      clicks,
      impressions: clicks * 10,
      keyEvents: 1
    }));
  const daily = [
    ...days("2026-10-01", 28, "https://www.shop.example/a/", 2),
    ...days("2026-10-30", 28, "https://shop.example/a", 4)
  ];
  const now = Date.parse("2026-12-01");
  const [measured, waiting] = fixImpact(
    [
      { id: "x", appliedAt: "2026-10-29T10:00:00Z", pages: ["https://shop.example/a"] },
      { id: "y", appliedAt: "2026-11-27T10:00:00Z", pages: ["https://shop.example/a"] }
    ],
    daily,
    { now }
  );
  assert.equal(measured.status, "measured");
  assert.equal(measured.before.clicks, 56);
  assert.equal(measured.after.clicks, 112);
  assert.equal(measured.clicksChange, 100);
  assert.equal(measured.verdict, "up");
  assert.equal(waiting.status, "waiting");

  const pages = [
    "https://shop.example/1",
    "https://shop.example/2",
    "https://shop.example/3",
    "https://shop.example/4"
  ];
  const groups = splitTestGroups(pages, "seed");
  assert.deepEqual(splitTestGroups([...pages].reverse(), "seed"), groups);
  assert.equal(groups.test.length + groups.control.length, 4);
  assert.equal(new Set([...groups.test, ...groups.control]).size, 4);
  const splitDaily = [
    ...days("2026-10-01", 28, groups.test[0], 5),
    ...days("2026-10-30", 28, groups.test[0], 10),
    ...days("2026-10-01", 57, groups.control[0], 5)
  ];
  const result = splitTestResult(
    { startedAt: "2026-10-29", testPages: groups.test, controlPages: groups.control },
    splitDaily,
    { now }
  );
  assert.equal(result.uplift, 100);
  assert.equal(result.verdict, "winner");

  const goal = goalProgress({ metric: "clicks", target: 100 }, { history: days("2026-11-02", 30, "", 2), now });
  assert.equal(goal.current, 60);
  assert.equal(goal.percent, 60);

  const stake = clicksAtStake(
    [
      { id: "f1", pageUrl: "https://shop.example/a" },
      { id: "f2", pageUrl: "https://shop.example/a" }
    ],
    {
      status: "ready",
      windowDays: 30,
      pages: [{ url: "https://www.shop.example/a/", clicks: 90 }]
    }
  );
  assert.equal(stake.byFinding.get("f1"), 90);
  assert.equal(stake.total, 90);
});

test("proof routes: locked without the Fix Pack; paid owners save goals and start a split test", async () => {
  const { createHash, randomBytes } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const stamp = new Date().toISOString();
  const world = (paid) => {
    const db = createTestD1();
    const token = randomBytes(32).toString("hex");
    db.insert("beta_sessions", {
      token_hash: createHash("sha256").update(token).digest("hex"),
      owner_email: "owner@example.com",
      created_at: stamp,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      last_seen_at: stamp,
      access_mode: "self-serve"
    });
    db.insert("audit_reports", {
      id: "proof-report-1",
      url: "https://shop.example/",
      origin: "https://shop.example",
      score: 80,
      summary_json: "{}",
      report_json: JSON.stringify({ url: "https://shop.example/" }),
      created_at: stamp,
      updated_at: stamp,
      owner_email: "owner@example.com",
      owner_session_hash: "s",
      target_host: "shop.example",
      expires_at: new Date(Date.now() + 86_400_000 * 30).toISOString()
    });
    if (paid)
      db.insert("fix_requests", {
        id: "fr-1",
        report_id: "proof-report-1",
        owner_email: "owner@example.com",
        target_url: "https://shop.example/",
        target_host: "shop.example",
        status: "delivered",
        paid_at: stamp,
        created_at: stamp,
        updated_at: stamp
      });
    const call = (method, path, body) =>
      app.fetch(
        new Request(`https://seofixkit.com/api/reports/proof-report-1${path}`, {
          method,
          headers: {
            cookie: `sfk_beta_session=${token}`,
            "content-type": "application/json",
            origin: "https://seofixkit.com"
          },
          body: body ? JSON.stringify(body) : undefined
        }),
        { WAITLIST_DB: db },
        ctx
      );
    return { db, call };
  };
  const unpaid = world(false);
  assert.equal((await (await unpaid.call("GET", "/proof")).json()).locked, true);
  assert.equal((await unpaid.call("PUT", "/goals", { metric: "clicks", target: 5 })).status, 402);
  const paid = world(true);
  assert.equal((await paid.call("PUT", "/goals", { metric: "clicks", target: 500 })).status, 200);
  const ops = ["a", "b", "c", "d"].map((slug) => ({
    pageUrl: `https://shop.example/${slug}`,
    key: "title",
    value: `New ${slug}`
  }));
  const started = await paid.call("POST", "/split-tests", { name: "Titles", ops });
  assert.equal(started.status, 201);
  const body = await started.json();
  assert.equal(body.splitTest.testPages.length, 2);
  assert.match(body.script, new RegExp(`New ${new URL(body.splitTest.testPages[0]).pathname.slice(1)}`));
  for (const control of body.splitTest.controlPages)
    assert.ok(!body.script.includes(`New ${new URL(control).pathname.slice(1)}`));
  const proof = await (await paid.call("GET", "/proof")).json();
  assert.equal(proof.connected, false);
  assert.equal(proof.goals[0].target, 500);
  assert.equal(proof.goals[0].current, null, "no Search Console, so no click count");
  assert.equal(proof.goals[0].percent, null);
  assert.equal(proof.splitTests[0].status, "running");
  assert.equal((await paid.call("POST", `/split-tests/${body.splitTest.id}/end`)).status, 200);
  assert.equal((await paid.call("POST", `/split-tests/${body.splitTest.id}/end`)).status, 404);
});
