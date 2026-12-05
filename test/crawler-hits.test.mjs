import assert from "node:assert/strict";
import test from "node:test";
import { analyzeBingAiPerformance } from "../shared/bing-ai-performance.js";
import { beaconSnippets, cleanBeaconHits, summarizeCrawlerHits } from "../shared/crawler-beacon.js";

const NOW = Date.parse("2026-12-05T12:00:00Z");

test("beacon hits keep only known crawlers, drop query strings and clamp odd dates", () => {
  const rows = cleanBeaconHits(
    {
      hits: [
        { ua: "Mozilla/5.0 (compatible; GPTBot/1.1; +https://openai.com/gptbot)", path: "/pricing?ref=x", status: 200 },
        { ua: "Mozilla/5.0 Chrome/120 Safari/537.36", path: "/", status: 200 },
        { ua: "ClaudeBot/1.0", path: "https://example.com/docs#a", status: 404, ts: "1999-01-01" },
        { ua: "PerplexityBot/1.0", path: "/x", status: 9000 }
      ]
    },
    NOW
  );
  assert.deepEqual(
    rows.map((row) => [row.crawler, row.path, row.status, row.day]),
    [
      ["GPTBot", "/pricing", 200, "2026-12-05"],
      ["ClaudeBot", "/docs", 404, "2026-12-05"],
      ["PerplexityBot", "/x", 0, "2026-12-05"]
    ]
  );
  assert.equal(cleanBeaconHits({ hits: Array(500).fill({ ua: "GPTBot", path: "/" }) }, NOW).length, 100);
});

test("the crawler summary splits AI from search, lists AI errors and pages AI never fetched", () => {
  const summary = summarizeCrawlerHits(
    [
      { day: "2026-12-04", crawler: "GPTBot", path: "/", status: 200, hits: 5 },
      { day: "2026-12-04", crawler: "ClaudeBot", path: "/old", status: 404, hits: 3 },
      { day: "2026-12-03", crawler: "Googlebot", path: "/pricing", status: 200, hits: 7 },
      { day: "2026-09-01", crawler: "GPTBot", path: "/pricing", status: 200, hits: 99 }
    ],
    { pages: [{ url: "https://example.com/" }, { url: "https://example.com/pricing" }], now: NOW }
  );
  assert.equal(summary.status, "ready");
  assert.deepEqual(summary.totals, { ai: 8, search: 7 });
  assert.deepEqual(summary.aiErrors, [{ crawler: "ClaudeBot", status: 404, path: "/old", hits: 3 }]);
  assert.deepEqual(summary.neverCrawledByAi, ["/pricing"]);
  assert.equal(summarizeCrawlerHits([], { now: NOW }).status, "waiting");
});

test("every beacon snippet carries the ingest URL and token", () => {
  const snippets = beaconSnippets({ ingestUrl: "https://seofixkit.com/api/crawler-hits", token: "sfk_beacon_abc" });
  for (const code of Object.values(snippets)) {
    assert.match(code, /https:\/\/seofixkit\.com\/api\/crawler-hits/);
    assert.match(code, /sfk_beacon_abc/);
  }
});

test("a Bing AI Performance export is read whatever its column names", () => {
  const csv =
    '﻿Grounding query,Page,Citations\n"best crm, small team",https://example.com/crm,12\nfree crm,https://example.com/crm,"1,003"\nother,https://other.com/,0\n';
  const analysis = analyzeBingAiPerformance(csv, { host: "www.example.com" });
  assert.equal(analysis.status, "ready");
  assert.equal(analysis.totalCitations, 1015);
  assert.deepEqual(analysis.queries[0], { key: "free crm", citations: 1003 });
  assert.deepEqual(analysis.pages, [{ key: "https://example.com/crm", citations: 1015 }]);
  assert.equal(analyzeBingAiPerformance("Name,Value\na,b\n").status, "unrecognized");
});

test("real-visitor beacons keep sane numbers only, and p75 comes from the buckets", async () => {
  const { bucketOf, cleanRumView, originMatches, p75, RUM_SCRIPT } = await import("../shared/real-visitors.js");
  const view = cleanRumView({
    k: "sfk_rum_x",
    p: "/a?q=1#b",
    d: "tablet",
    lcp: "2400",
    inp: -5,
    cls: 99,
    el: "<img>#x"
  });
  assert.deepEqual(view, {
    key: "sfk_rum_x",
    path: "/a",
    device: "desktop",
    metrics: { lcp: 2400 },
    element: "img>#x",
    aiEngine: "",
    missing: ""
  });
  assert.equal(cleanRumView({ k: "other", lcp: 1 }), null);
  assert.equal(cleanRumView({ k: "sfk_rum_x" }), null);
  assert.deepEqual([bucketOf("lcp", 2449), bucketOf("lcp", 990), bucketOf("cls", 0.256)], [2400, 975, 25]);
  const rows = [
    { bucket: 1000, views: 3 },
    { bucket: 4000, views: 1 }
  ];
  assert.equal(p75(rows, "lcp"), 1000);
  assert.equal(p75([{ bucket: 25, views: 1 }], "cls"), 0.25);
  assert.equal(originMatches("https://blog.example.com", "www.example.com"), true);
  assert.equal(originMatches("https://example.com.evil.net", "example.com"), false);
  assert.equal(originMatches(null, "example.com"), false);
  assert.doesNotThrow(() => new Function(RUM_SCRIPT));
});

test("visits from AI answers are told apart by referrer or utm_source, and look-alike hosts are not", async () => {
  const { aiEngineOf, summarizeAiVisits } = await import("../shared/real-visitors.js");
  assert.equal(aiEngineOf("chatgpt.com", ""), "ChatGPT");
  assert.equal(aiEngineOf("www.perplexity.ai", ""), "Perplexity");
  assert.equal(aiEngineOf("", "chatgpt.com"), "ChatGPT");
  assert.equal(aiEngineOf("notchatgpt.com", "newsletter"), "");
  assert.equal(aiEngineOf("gemini.google.com.evil.net", ""), "");
  const visits = summarizeAiVisits([
    { engine: "ChatGPT", path: "/a", views: 3 },
    { engine: "Claude", path: "/a", views: 1 },
    { engine: "ChatGPT", path: "/b", views: 2 }
  ]);
  assert.equal(visits.total, 6);
  assert.deepEqual(visits.engines[0], { engine: "ChatGPT", views: 5 });
  assert.deepEqual(visits.pages[0].engines, [
    { engine: "ChatGPT", views: 3 },
    { engine: "Claude", views: 1 }
  ]);
});

test("the Search Console pulse compares the last 24 hours with the same hours a week earlier", async () => {
  const { buildSearchPulse, pacificDate } = await import("../shared/search-pulse.js");
  const start = Date.parse("2026-11-26T00:00:00-08:00");
  const hours = Array.from({ length: 9 * 24 }, (_, index) => {
    const at = new Date(start + index * 3_600_000).toISOString().replace(".000Z", "+00:00");
    const recent = index >= 8 * 24;
    return { keys: [at], clicks: recent ? 2 : 1, impressions: 10 };
  });
  const pulse = buildSearchPulse({
    hours,
    day: [
      { keys: ["https://x.example/a"], clicks: 10 },
      { keys: ["https://x.example/b"], clicks: 1 }
    ],
    weekBefore: [
      { keys: ["https://x.example/a"], clicks: 2 },
      { keys: ["https://x.example/b"], clicks: 9 },
      { keys: ["https://x.example/c"], clicks: 2 }
    ],
    ranges: { day: { startDate: "2026-12-04" }, weekBefore: { startDate: "2026-11-27" } }
  });
  assert.deepEqual(pulse.last24, { clicks: 48, impressions: 240 });
  assert.deepEqual(pulse.weekAgo24, { clicks: 24, impressions: 240 });
  assert.equal(pulse.hours.length, 48);
  assert.deepEqual(
    pulse.pages.rising.map((row) => [row.page, row.change]),
    [["https://x.example/a", 8]]
  );
  assert.deepEqual(
    pulse.pages.falling.map((row) => [row.page, row.change]),
    [["https://x.example/b", -8]]
  );
  assert.equal(buildSearchPulse({ hours: [{ keys: ["not a time"] }] }), null);
  assert.equal(pacificDate(Date.parse("2026-12-05T07:00:00Z")), "2026-12-04");
});
