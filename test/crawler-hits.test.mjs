import assert from "node:assert/strict";
import test from "node:test";
import { crawlToVisit } from "../shared/crawl-referral.js";
import { aiReferralReport } from "../worker/lib/google.js";
import { analyzeBingAiPerformance } from "../shared/bing-ai-performance.js";
import { beaconSnippets, cleanBeaconHits, crawledNeverCited, summarizeCrawlerHits } from "../shared/crawler-beacon.js";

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
  assert.equal(summary.crawledNeverCited, null, "no AI visibility tracking, no cited list");
  const never = crawledNeverCited(
    [
      { crawler: "GPTBot", path: "/guide/", status: 200, hits: 9 },
      { crawler: "ChatGPT-User", path: "/pricing", status: 200, hits: 2 },
      { crawler: "ClaudeBot", path: "/", status: 200, hits: 4 },
      { crawler: "ClaudeBot", path: "/gone", status: 404, hits: 8 },
      { crawler: "Googlebot", path: "/blog", status: 200, hits: 30 }
    ],
    ["https://example.com/", "https://example.com/?ref=x", "not a url"]
  );
  assert.deepEqual(never, {
    readPages: 3,
    citedPages: 1,
    count: 2,
    pages: [
      { path: "/pricing", hits: 2, answers: true, crawlers: ["ChatGPT-User"] },
      { path: "/guide", hits: 9, answers: false, crawlers: ["GPTBot"] }
    ]
  });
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
  assert.equal(analysis.portfolio, null);
  const shareFirst = analyzeBingAiPerformance(
    "Query,Citation share,Citation rate %,Citations\nbest crm,45%,0.45,9\ncrm pricing,10%,0.1,2\n"
  );
  assert.equal(shareFirst.totalCitations, 11);
  assert.deepEqual(shareFirst.queries[0], { key: "best crm", citations: 9 });

  const portfolio = analyzeBingAiPerformance(
    'Topic,Query,Citations,Other sites cited\nCRM,best crm,4,\nCRM,crm for agencies,0,"hubspot.com, https://www.pipedrive.com/en"\nCRM,crm pricing,0,\nEmail,cold email tips,0,lemlist.com\n'
  );
  assert.equal(portfolio.status, "ready");
  assert.deepEqual(portfolio.portfolio.gaps, [
    { query: "crm for agencies", topic: "CRM", rivals: ["hubspot.com", "pipedrive.com"] },
    { query: "cold email tips", topic: "Email", rivals: ["lemlist.com"] }
  ]);
  assert.deepEqual(portfolio.portfolio.topics[0], {
    topic: "CRM",
    cited: 4,
    citedQueries: 1,
    gapQueries: 1,
    rivals: ["hubspot.com", "pipedrive.com"]
  });
  const flags = analyzeBingAiPerformance("Topic,Prompt,Opportunity\nCRM,crm for agencies,Yes\nCRM,best crm,No\n");
  assert.deepEqual(
    flags.portfolio.gaps.map((row) => row.query),
    ["crm for agencies"]
  );
  const cited = analyzeBingAiPerformance("Topic,Query,Cited you\nCRM,best crm,Yes\nCRM,crm for agencies,No\n");
  assert.deepEqual(
    cited.portfolio.gaps.map((row) => row.query),
    ["crm for agencies"]
  );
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

test("Search Console ranges compare each period with the one before and keep history past 16 months", async () => {
  const { buildSearchRanges, changedHistoryDays, mergeSearchHistory, rangePageChanges, searchHistoryRanges } =
    await import("../shared/search-pulse.js");
  const ranges = searchHistoryRanges(Date.parse("2026-12-05T20:00:00Z"));
  assert.equal(ranges.daily.endDate, "2026-12-04");
  assert.deepEqual(ranges.week.current, { startDate: "2026-11-28", endDate: "2026-12-04" });
  assert.deepEqual(ranges.week.previous, { startDate: "2026-11-21", endDate: "2026-11-27" });
  const day = (offset) => new Date(Date.parse("2026-12-04T00:00:00Z") - offset * 86_400_000).toISOString().slice(0, 10);
  const stored = Array.from({ length: 300 }, (_, index) => ({ day: day(500 + index), clicks: 1, impressions: 5 }));
  stored.push({ day: day(3), clicks: 99, impressions: 99 });
  const fresh = Array.from({ length: 486 }, (_, index) => ({
    keys: [day(index)],
    clicks: index < 7 ? 3 : 2,
    impressions: 10
  }));
  const history = mergeSearchHistory(stored, fresh, ranges.daily.startDate);
  assert.equal(history.length, 786, "older saved days stay; Google's days win where both exist");
  assert.equal(history.find((row) => row.day === day(3)).clicks, 3);
  assert.equal(changedHistoryDays(stored, fresh, "2026-12-04").length, 486);
  assert.equal(changedHistoryDays(history, fresh, "2026-12-04").length, 0, "nothing rewritten when unchanged");

  const pulse = { last24: { clicks: 4, impressions: 20 }, previous24: { clicks: 2, impressions: 20 }, pages: null };
  const built = buildSearchRanges({
    history,
    endDay: "2026-12-04",
    pulse,
    pages: rangePageChanges({
      week: {
        current: [{ keys: ["https://x.example/a"], clicks: 9 }],
        previous: [{ keys: ["https://x.example/a"], clicks: 1 }]
      }
    })
  });
  const by = Object.fromEntries(built.ranges.map((row) => [row.key, row]));
  assert.deepEqual(Object.keys(by), ["day", "week", "month", "year", "all"]);
  assert.equal(by.day.previous.clicks, 2);
  assert.deepEqual([by.week.current.clicks, by.week.previous.clicks], [21, 14]);
  assert.equal(by.week.pages.rising[0].change, 8);
  assert.deepEqual([by.year.current.days, by.year.previous.days, by.year.previous.partial], [365, 365, false]);
  assert.equal(by.all.current.days, 800);
  assert.equal(by.all.previous, null);
  assert.equal(built.firstDay, day(799));
  assert.equal(built.months.at(-1).month, "2026-12");

  const young = buildSearchRanges({ history: fresh.slice(0, 40), endDay: "2026-12-04" });
  const month = young.ranges.find((row) => row.key === "month");
  assert.equal(month.previous.partial, true, "a site with 40 days of data gets a partial comparison");
  assert.equal(month.previous.days, 10);
  assert.equal(young.ranges.find((row) => row.key === "year").previous, null);
  assert.equal(buildSearchRanges({ history: [], endDay: "2026-12-04" }), null);
});

test("crawler visits split by purpose, and pages read only for training are named", async () => {
  const summary = summarizeCrawlerHits(
    [
      { day: "2026-12-04", crawler: "GPTBot", path: "/guide", status: 200, hits: 6 },
      { day: "2026-12-04", crawler: "OAI-SearchBot", path: "/", status: 200, hits: 2 },
      { day: "2026-12-05", crawler: "ChatGPT-User", path: "/", status: 200, hits: 1 },
      { day: "2026-12-05", crawler: "ClaudeBot", path: "/gone", status: 404, hits: 4 },
      { day: "2026-12-05", crawler: "Googlebot", path: "/", status: 200, hits: 9 }
    ],
    { now: NOW }
  );
  assert.deepEqual(summary.purposes.totals, { search: 9, training: 6, "ai-search": 2, user: 1 });
  assert.deepEqual(summary.purposes.trainingOnly, ["/guide"]);
  assert.equal(summary.purposes.indexedForAnswers, 1);
  assert.equal(summary.purposes.fetchedForPeople, 1);
});

test("a crawler that stops after a normal week is flagged once, and a quiet snippet is told apart", async () => {
  const { silentCrawlers } = await import("../shared/crawler-beacon.js");
  const { newlySilent, silentCrawlerMessage } = await import("../worker/lib/silent-crawlers.js");
  const day = (back) => new Date(NOW - back * 86_400_000).toISOString().slice(0, 10);
  const rows = [];
  for (let back = 2; back <= 8; back += 1) {
    rows.push({ day: day(back), crawler: "Googlebot", hits: 4 });
    rows.push({ day: day(back), crawler: "OAI-SearchBot", hits: 1 });
    rows.push({ day: day(back), crawler: "GPTBot", hits: 9 });
  }
  rows.push({ day: day(0), crawler: "Bingbot", hits: 2 });
  const silent = silentCrawlers(rows, { now: NOW });
  assert.deepEqual(
    silent.map((row) => [row.crawler, row.dailyBefore, row.lastDay, row.beaconStillSending]),
    [["Googlebot", 4, day(2), true]]
  );
  assert.deepEqual(newlySilent(silent, [{ crawler: "Googlebot" }]), []);
  assert.equal(newlySilent(silent, []).length, 1);
  const quiet = silentCrawlers(
    rows.filter((row) => row.day !== day(0)),
    { now: NOW }
  );
  assert.equal(quiet[0].beaconStillSending, false);
  const message = silentCrawlerMessage("example.com", silent, { appOrigin: "https://seofixkit.com" });
  assert.equal(message.subject, "Googlebot stopped visiting example.com");
  assert.match(message.text, /firewall or bot-protection rule/);
});

test("logs from Vercel, Fastly and CloudFront are read like any other access log", async () => {
  const { analyzeLogs, parseLogLine } = await import("../shared/log-file-analysis.js");
  const vercel = parseLogLine(
    JSON.stringify({
      timestamp: 1764936000000,
      proxy: {
        path: "/pricing?x=1",
        statusCode: 200,
        userAgent: ["Mozilla/5.0 (compatible; GPTBot/1.2)"],
        clientIp: "1.2.3.4",
        method: "GET"
      }
    })
  );
  assert.equal(vercel.path, "/pricing?x=1");
  assert.equal(vercel.status, 200);
  assert.match(vercel.userAgent, /GPTBot/);
  const fastly = parseLogLine(
    JSON.stringify({ client_ip: "5.6.7.8", url: "/a", status: 404, request_user_agent: "ClaudeBot/1.0" })
  );
  assert.deepEqual([fastly.path, fastly.status, fastly.userAgent], ["/a", 404, "ClaudeBot/1.0"]);
  const cloudfront = [
    "#Version: 1.0",
    "#Fields: date time x-edge-location sc-bytes c-ip cs-method cs(Host) cs-uri-stem sc-status cs(Referer) cs(User-Agent) cs-uri-query",
    "2026-12-04\t10:00:00\tLHR\t500\t66.249.66.1\tGET\td1.cloudfront.net\t/docs\t200\t-\tMozilla/5.0%20(compatible;%20Googlebot/2.1)\t-",
    "2026-12-04\t10:01:00\tLHR\t500\t20.1.1.1\tGET\td1.cloudfront.net\t/guide\t200\t-\tMozilla/5.0%20(compatible;%20OAI-SearchBot/1.0)\tq=1"
  ].join("\n");
  const analysis = analyzeLogs(cloudfront);
  assert.equal(analysis.summary.linesParsed, 2);
  assert.equal(analysis.summary.googlebotHits, 1);
  assert.equal(analysis.summary.from, "2026-12-04T10:00:00.000Z");
  assert.deepEqual(analysis.purposes.totals, { search: 1, training: 0, "ai-search": 1, user: 0 });
  assert.equal(analysis.purposes.pages[0].path, "/guide?q=1");
});

test("visits from AI browsers count with AI answer visits", async () => {
  const { aiBrowserOf, cleanRumView } = await import("../shared/real-visitors.js");
  assert.equal(aiBrowserOf("Comet"), "Comet browser");
  assert.equal(aiBrowserOf("Chrome"), "");
  const view = cleanRumView({ k: "sfk_rum_abc", p: "/", lcp: 1200, b: "Comet" });
  assert.equal(view.aiEngine, "Comet browser");
  const referred = cleanRumView({ k: "sfk_rum_abc", p: "/", lcp: 1200, r: "perplexity.ai", b: "Comet" });
  assert.equal(referred.aiEngine, "Perplexity");
});

test("crawls per visit join each engine's crawlers with the visits it sent, week by week", () => {
  const hits = [
    { day: "2026-12-04", crawler: "GPTBot", hits: 60 },
    { day: "2026-12-04", crawler: "ChatGPT-User", hits: 20 },
    { day: "2026-11-12", crawler: "OAI-SearchBot", hits: 100 },
    { day: "2026-12-03", crawler: "ClaudeBot", hits: 50 },
    { day: "2026-12-03", crawler: "Googlebot", hits: 900 },
    { day: "2026-10-01", crawler: "GPTBot", hits: 999 }
  ];
  const visits = [
    { day: "2026-12-04", engine: "ChatGPT", views: 40 },
    { day: "2026-11-12", engine: "ChatGPT", views: 10 },
    { day: "2026-12-04", engine: "Copilot", views: 5 }
  ];
  const result = crawlToVisit(hits, visits, { now: NOW });
  assert.equal(result.windowDays, 28);
  assert.deepEqual(
    result.engines.map((row) => [row.engine, row.crawls, row.visits, row.ratio, row.direction]),
    [
      ["ChatGPT", 180, 50, 3.6, "better"],
      ["Claude", 50, 0, null, "flat"]
    ]
  );
  const chatgpt = result.engines[0];
  assert.deepEqual(
    chatgpt.trend.map((week) => week.ratio),
    [10, null, null, 2]
  );
});

test("the GA4 AI referral report compares key events per session and lists Google pages with no AI visits", () => {
  const report = aiReferralReport(
    {
      pages: [
        { path: "/pricing", sessions: 200, keyEvents: 10, revenue: 0 },
        { path: "/guide", sessions: 100, keyEvents: 0, revenue: 0 }
      ]
    },
    { sessions: 20, keyEvents: 3, sources: [{ source: "ChatGPT", sessions: 20, keyEvents: 3 }], pages: [] },
    ["/pricing"]
  );
  assert.equal(report.ai.keyEventsPerSession, 0.15);
  assert.equal(report.organic.keyEventsPerSession, 0.033);
  assert.deepEqual(report.strongInGoogleNoAi, [{ path: "/guide", organicSessions: 100, keyEvents: 0 }]);
});

test("Search Console's generative AI export is read from CSV, a zip of CSVs or Excel, and kept past Google's limit", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const { zipFiles } = await import("../shared/zip.js");
  const { xlsxWorkbook } = await import("../shared/xlsx.js");
  const chart = "Date,Impressions\n2026-11-02,~\n2026-11-01,120\n";
  const csv = await analyzeGscAiPerformance(chart);
  assert.deepEqual(
    [csv.status, csv.impressions, csv.range, csv.daily.map((row) => row.impressions)],
    ["ready", 120, { start: "2026-11-01", end: "2026-11-02" }, [120, 0]]
  );
  const zip = zipFiles([
    { path: "Chart.csv", content: chart },
    { path: "Pages.csv", content: "Top pages,Impressions\nhttps://acme.com/a,90\nhttps://acme.com/b,30\n" },
    { path: "Countries.csv", content: "Country,Impressions\nUnited States,100\nIndia,20\n" },
    { path: "Filters.csv", content: "Filter,Value\nSearch type,Generative AI\n" }
  ]);
  const zipped = await analyzeGscAiPerformance(zip);
  assert.deepEqual(
    [zipped.pages[0].key, zipped.countries.map((row) => row.key), zipped.impressions],
    ["https://acme.com/a", ["United States", "India"], 120]
  );
  const xlsx = xlsxWorkbook([
    {
      name: "Chart",
      rows: [
        ["Date", "AI Overviews impressions", "AI Mode impressions"],
        ["2026-11-01", 50, 25]
      ]
    },
    {
      name: "Devices",
      rows: [
        ["Device", "Impressions"],
        ["Mobile", 75]
      ]
    }
  ]);
  const excel = await analyzeGscAiPerformance(xlsx);
  assert.deepEqual(excel.daily[0], {
    day: "2026-11-01",
    impressions: 75,
    clicks: 0,
    surfaces: { "AI Overviews impressions": 50, "AI Mode impressions": 25 }
  });
  assert.equal(excel.devices[0].key, "Mobile");
  const split = await analyzeGscAiPerformance(
    "Date,AI Overviews impressions,AI Mode impressions,AI Overviews clicks,AI Mode clicks,AI Overviews CTR\n2026-12-02,100,50,4,6,4%\n"
  );
  assert.deepEqual(split.daily[0], {
    day: "2026-12-02",
    impressions: 150,
    clicks: 10,
    surfaces: {
      "AI Overviews impressions": 100,
      "AI Mode impressions": 50,
      "AI Overviews clicks": 4,
      "AI Mode clicks": 6
    }
  });
  const plain = await analyzeGscAiPerformance("Date,Impressions,Clicks,AI Overviews clicks\n2026-12-02,150,10,4\n");
  assert.equal(plain.daily[0].clicks, 10, "a plain Clicks column is the total");
  const totals = await analyzeGscAiPerformance(
    "Date,AI Overviews impressions,AI Mode impressions,Total AI impressions,AI Overviews clicks,AI Mode clicks,Total AI clicks\n2026-12-02,100,50,150,4,6,10\n"
  );
  assert.deepEqual(
    [
      totals.impressions,
      totals.clicks,
      totals.daily[0].surfaces["AI Mode clicks"],
      totals.daily[0].surfaces["Total AI clicks"]
    ],
    [150, 10, 6, undefined],
    "a total column is read once, not added to its surfaces"
  );
  const compared = await analyzeGscAiPerformance(
    "Country,Last 28 days Clicks,Previous 28 days Clicks,Last 28 days Impressions,Previous 28 days Impressions,Last 28 days CTR,Previous 28 days CTR\nUnited Kingdom,10,7,150,120,6.7%,5.8%\nUnited States,2,1,40,30,5%,3.3%\n"
  );
  assert.deepEqual(
    [compared.impressions, compared.clicks, compared.previousPeriodSkipped],
    [190, 12, true],
    "a comparison export imports only the current period"
  );
  const changed = await analyzeGscAiPerformance(
    "Date,Clicks,Clicks change,Impressions,Impressions change\n2026-12-02,10,3,150,20\n"
  );
  assert.deepEqual([changed.impressions, changed.clicks], [150, 10]);
  assert.equal((await analyzeGscAiPerformance("Name,Value\na,b\n")).status, "unrecognized");
});

test("Search Console AI exports at any granularity and with custom comparisons import the current period per day", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const { saveAiSearchImport } = await import("../worker/routes/ai-search-performance.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const today = "2026-12-10";
  const read = (csv) => analyzeGscAiPerformance(csv, { today });
  const hours = Array.from({ length: 24 }, (_, hour) => `2026-12-02 ${String(hour).padStart(2, "0")}:00,1,10`);
  for (const header of ["Date", "Hour", "Date (hour)"]) {
    const hourly = await read(`${header},Clicks,Impressions\n${hours.join("\n")}\n`);
    assert.deepEqual(hourly.daily, [{ day: "2026-12-02", impressions: 240, clicks: 24 }], `${header}: hours add up`);
    const db = createTestD1();
    const saved = await saveAiSearchImport({ WAITLIST_DB: db }, "o@acme.com", "acme.com", "google", hourly);
    assert.equal(saved.days, 1, "one day saved, not 24");
    const [row] = db.rows("SELECT impressions, clicks FROM gsc_ai_history");
    assert.deepEqual([row.impressions, row.clicks], [240, 24], "the whole day is stored");
  }
  const twice = {
    daily: [
      { day: "2026-12-02", impressions: 5, clicks: 1 },
      { day: "2026-12-02T00:00", impressions: 5 }
    ]
  };
  assert.equal(
    (await saveAiSearchImport({ WAITLIST_DB: createTestD1() }, "o@acme.com", "acme.com", "google", twice)).days,
    1
  );
  for (const csv of [
    "Date,Clicks,Impressions\n2026-11-16,0,0\n2026-11-23,70,1400\n2026-11-30,71,1403\n",
    "Week,Clicks,Impressions\n2026-11-23,70,1400\n2026-11-30,71,1403\n",
    "Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\nNov 30 – Dec 6 2026,71,1403\n"
  ]) {
    const weekly = await read(csv);
    assert.equal(weekly.spreadFrom, "week");
    const days = weekly.daily.filter((row) => row.day >= "2026-11-23");
    assert.deepEqual([weekly.impressions, weekly.clicks, days.length], [2803, 141, 14]);
    assert.deepEqual(
      days[0],
      { day: "2026-11-23", impressions: 200, clicks: 10, estimated: true },
      "a week is spread over its days"
    );
    assert.equal(weekly.daily.at(-1).day, "2026-12-06");
    const sum = (field) => weekly.daily.reduce((total, row) => total + row[field], 0);
    assert.deepEqual([sum("impressions"), sum("clicks")], [2803, 141], "spreading keeps the totals");
  }
  const monthly = await read("Month,Clicks,Impressions\nNov 2026,300,6000\nDec 2026,31,310\n");
  assert.equal(monthly.spreadFrom, "month");
  assert.deepEqual(
    [monthly.daily[0].day, monthly.daily[29].day, monthly.daily[0].impressions],
    ["2026-11-01", "2026-11-30", 200]
  );
  assert.equal(monthly.daily.at(-1).day, today, "the current month stops at today");
  assert.equal(
    monthly.daily.filter((row) => row.day >= "2026-12-01").reduce((t, row) => t + row.clicks, 0),
    31
  );
  assert.equal((await read("Month,Clicks,Impressions\n2026-11,10,150\n")).daily.length, 30);
  assert.equal((await read("Date,Clicks,Impressions\n2026-12-01,1,10\n2026-12-02,1,10\n")).spreadFrom, undefined);
  const periods = {
    "custom ranges":
      "Country,Nov 1 - 28 2026 Clicks,Oct 4 - 31 2026 Clicks,Nov 1 - 28 2026 Impressions,Oct 4 - 31 2026 Impressions",
    "older range first":
      "Country,Oct 4 - 31 2026 Clicks,Nov 1 - 28 2026 Clicks,Oct 4 - 31 2026 Impressions,Nov 1 - 28 2026 Impressions",
    "ISO ranges":
      "Country,2026-10-04 - 2026-10-31 Clicks,2026-11-01 - 2026-11-28 Clicks,2026-10-04 - 2026-10-31 Impressions,2026-11-01 - 2026-11-28 Impressions",
    "ranges across months":
      "Country,Oct 26 – Nov 1 2026 Clicks,Nov 2 – 8 2026 Clicks,Oct 26 – Nov 1 2026 Impressions,Nov 2 – 8 2026 Impressions",
    "this week after last week":
      "Country,Clicks last week,Clicks this week,Impressions last week,Impressions this week",
    "same period last year":
      "Country,Same period last year Clicks,Last 28 days Clicks,Same period last year Impressions,Last 28 days Impressions"
  };
  for (const [name, header] of Object.entries(periods)) {
    const older = !/older|ISO|across|this week|same period/i.test(name);
    const row = older ? "United Kingdom,10,7,150,120" : "United Kingdom,7,10,120,150";
    const result = await read(`${header}\n${row}\n`);
    assert.deepEqual([result.impressions, result.clicks, result.previousPeriodSkipped], [150, 10, true], name);
  }
  for (const surface of ["Generated answer", "Integrated results"]) {
    const result = await read(
      `Date,AI Overview impressions,${surface} impressions,AI Overview clicks,${surface} clicks,${surface} CTR,Click rate\n2026-12-02,100,50,4,6,12%,5%\n`
    );
    assert.deepEqual([result.impressions, result.clicks], [150, 10], `${surface} is a surface, not a rate`);
    assert.equal(Object.keys(result.daily[0].surfaces).length, 4);
  }
});

test("Search Console AI imports never let part-days or spread estimates replace exact days, and read day-first ranges", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const { saveAiSearchImport, aiSearchHistory } = await import("../worker/routes/ai-search-performance.js");
  const { aiTrafficRows } = await import("../worker/lib/ai-traffic.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const today = "2026-12-10";
  const read = (csv) => analyzeGscAiPerformance(csv, { today });
  const addDays = (day, count) => new Date(Date.parse(day) + count * 86_400_000).toISOString().slice(0, 10);
  const owner = "o@acme.com";
  const save = (db, analysis) => saveAiSearchImport({ WAITLIST_DB: db }, owner, "acme.com", "google", analysis);
  const stored = (db, from, to) =>
    db
      .rows(
        "SELECT day, impressions, clicks, estimated FROM gsc_ai_history WHERE day >= ? AND day <= ? ORDER BY day",
        from,
        to
      )
      .map((row) => `${row.day.slice(5)}:${row.impressions}/${row.clicks}${row.estimated ? "~" : ""}`)
      .join(" ");
  const exactCsv = `Date,Clicks,Impressions\n${Array.from(
    { length: 38 },
    (_, index) => `${addDays("2026-11-01", index)},${index % 5},${100 + index * 10}`
  ).join("\n")}\n`;

  const hours = Array.from({ length: 24 }, (_, hour) => {
    const at = new Date(Date.parse("2026-12-08T14:00:00Z") + hour * 3_600_000).toISOString();
    return `${at.slice(0, 10)} ${at.slice(11, 16)},1,10`;
  });
  const hourly = await read(`Hour,Clicks,Impressions\n${hours.join("\n")}\n`);
  assert.equal(hourly.partialDays, 2);
  assert.deepEqual(
    hourly.daily.map((row) => [row.day, row.impressions, row.partial]),
    [
      ["2026-12-08", 100, true],
      ["2026-12-09", 140, true]
    ]
  );
  const db = createTestD1();
  await save(db, await read(exactCsv));
  assert.deepEqual(await save(db, hourly), { days: 1, kept: 1 }, "only the day with no data is saved");
  assert.equal(stored(db, "2026-12-08", "2026-12-09"), "12-08:470/2 12-09:140/14~", "the exact day is kept");

  const weekly = await read("Week,Clicks,Impressions\n2026-11-23,70,1400\n2026-12-07,40,400\n");
  assert.deepEqual(await save(db, weekly), { days: 1, kept: 9 }, "an estimate fills only days with no exact numbers");
  assert.equal(stored(db, "2026-11-23", "2026-11-24"), "11-23:320/2 11-24:330/3", "exact days are kept");
  assert.equal(
    stored(db, "2026-12-09", "2026-12-10"),
    "12-09:140/14~ 12-10:0/23~",
    "a part-day holds real hours, and the week's total is already used up by the days stored in it"
  );
  await save(db, await read("Date,Clicks,Impressions\n2026-12-09,3,300\n"));
  assert.equal(stored(db, "2026-12-09", "2026-12-09"), "12-09:300/3", "an exact day replaces an estimate");
  const empty = createTestD1();
  await save(empty, weekly);
  const history = (await aiSearchHistory({ WAITLIST_DB: empty }, owner, "acme.com")).google;
  assert.equal(history.estimatedDays, 11);
  assert.equal(history.daily[0].estimated, true);
  assert.equal(history.latest.spreadFrom, "week", "the card can show the note after a reload");
  const traffic = await aiTrafficRows({ WAITLIST_DB: empty }, owner, { hosts: ["acme.com"] });
  assert.equal(traffic.rows[0].ai_estimated, true, "Looker and BigQuery rows say the day is an estimate");

  const pacific = await read(
    "Hour,Clicks,Impressions\n2026-12-09T06:00:00Z,1,10\n2026-12-09T07:00:00Z,1,10\n2026-12-09T08:00:00Z,1,10\n"
  );
  assert.deepEqual(
    pacific.daily.map((row) => [row.day, row.impressions]),
    [
      ["2026-12-08", 20],
      ["2026-12-09", 10]
    ],
    "times with an offset are moved to Pacific time"
  );
  const noYear = await read("Hour,Clicks,Impressions\nDec 8 10:00 PM,1,10\nDec 9 12:00 AM,1,10\n");
  assert.deepEqual(
    noYear.daily.map((row) => row.day),
    ["2026-12-08", "2026-12-09"]
  );
  assert.equal((await read("Hour,Clicks,Impressions\n10:00 PM,1,10\n")).status, "undated");

  const spans = async (csv) => {
    const result = await read(csv);
    return [result.daily[0].day, result.daily.at(-1).day, result.daily.length, result.impressions];
  };
  assert.deepEqual(
    await spans("Week,Clicks,Impressions\nNov 12 – 15 2026,40,800\nNov 16 – 22 2026,70,1400\n"),
    ["2026-11-12", "2026-11-22", 11, 2200],
    "a partial week keeps its own range"
  );
  assert.deepEqual(await spans("Week,Clicks,Impressions\n2026-11-12,40,800\n2026-11-16,70,1400\n"), [
    "2026-11-12",
    "2026-11-22",
    11,
    2200
  ]);
  assert.deepEqual(await spans("Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\nNov 30 – Dec 2 2026,30,600\n"), [
    "2026-11-23",
    "2026-12-02",
    10,
    2000
  ]);
  assert.deepEqual(await spans("Week,Clicks,Impressions\n2026-W48,70,1400\n"), ["2026-11-23", "2026-11-29", 7, 1400]);
  assert.deepEqual(await spans('Week,Clicks,Impressions\n"Week of Nov 23, 2026",70,1400\n'), [
    "2026-11-23",
    "2026-11-29",
    7,
    1400
  ]);
  assert.deepEqual(await spans("Month,Clicks,Impressions\n11/2026,300,6000\n"), ["2026-11-01", "2026-11-30", 30, 6000]);
  for (const csv of [
    "Date,Clicks,Impressions\n2026-11-03,1,12\n2026-11-10,0,9\n",
    "Date,Clicks,Impressions\n2026-11-12,40,800\n2026-11-16,70,1400\n2026-11-23,70,1400\n"
  ]) {
    const sparse = await read(csv);
    assert.equal(sparse.spreadFrom, undefined, "a Date column needs 3 rows a week apart to be read as weeks");
    assert.equal(sparse.looksWeekly, true);
    assert.equal(sparse.daily.length, csv.trim().split("\n").length - 1);
  }
  assert.equal((await read("Date,Clicks,Impressions\n2026-10-01,1,12\n2026-11-01,0,9\n")).daily.length, 2);

  const pairs = {
    "d/m/yyyy": ["1/11/2026 - 28/11/2026", "4/10/2026 - 31/10/2026"],
    "dd/mm/yyyy, mid-month": ["15/11/2026 - 28/11/2026", "18/10/2026 - 31/10/2026"],
    "dd/mm/yy": ["01/11/26 - 28/11/26", "04/10/26 - 31/10/26"],
    "dd.mm.yyyy": ["01.11.2026 - 28.11.2026", "04.10.2026 - 31.10.2026"],
    "m/d/yy": ["11/1/26 - 11/28/26", "10/4/26 - 10/31/26"],
    "1–28 Nov 2026": ["1–28 Nov 2026", "4–31 Oct 2026"],
    "1 Nov - 28 Nov 2026": ["1 Nov - 28 Nov 2026", "4 Oct - 31 Oct 2026"],
    "across a year end": ["Jan 1 - 28 2027", "Dec 4 - 31 2026"],
    months: ["Nov 2026", "Oct 2026"]
  };
  for (const [name, [current, previous]] of Object.entries(pairs))
    for (const columns of [
      [current, previous],
      [previous, current]
    ]) {
      const values = columns[0] === current ? "10,7,150,120" : "7,10,120,150";
      const result = await read(
        `Country,"${columns[0]} Clicks","${columns[1]} Clicks","${columns[0]} Impressions","${columns[1]} Impressions"\nUK,${values}\n`
      );
      assert.deepEqual([result.impressions, result.clicks, result.previousPeriodSkipped], [150, 10, true], name);
      assert.equal(result.periodUnclear, undefined, name);
    }
  const windows = await read(
    "Country,Clicks last 7 days,Clicks last 28 days,Impressions last 7 days,Impressions last 28 days\nUK,3,10,40,150\n"
  );
  assert.deepEqual([windows.impressions, windows.periodUnclear], [40, true], "no rule decides: first column, said so");
});

test("Search Console AI periods keep their real totals around exact days, and part-days fill in hour by hour", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const { saveAiSearchImport, aiSearchHistory } = await import("../worker/routes/ai-search-performance.js");
  const { aiTrafficForReport } = await import("../worker/lib/ai-traffic.js");
  const { aiTrafficBody } = await import("../shared/white-label-report.js");
  const { clientText, clientTranslator } = await import("../shared/client-locale.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const today = "2026-12-10";
  const owner = "o@acme.com";
  const read = (csv) => analyzeGscAiPerformance(csv, { today });
  const save = (db, analysis) => saveAiSearchImport({ WAITLIST_DB: db }, owner, "acme.com", "google", analysis);
  const week = (db, from = "2026-11-23", to = "2026-11-29") =>
    db.rows(
      "SELECT SUM(impressions) AS impressions, SUM(clicks) AS clicks FROM gsc_ai_history WHERE day >= ? AND day <= ?",
      from,
      to
    )[0];
  const days = (db, from, to) =>
    db
      .rows("SELECT day, impressions, estimated FROM gsc_ai_history WHERE day >= ? AND day <= ? ORDER BY day", from, to)
      .map((row) => `${row.day.slice(8)}:${row.impressions}${row.estimated ? "~" : ""}`)
      .join(" ");

  const sparse = createTestD1();
  await save(sparse, await read("Week,Clicks,Impressions\nNov 23 – 29 2026,6,14\n"));
  await save(sparse, await read("Date,Clicks,Impressions\n2026-11-23,3,7\n2026-11-26,3,7\n"));
  assert.deepEqual(week(sparse), { impressions: 14, clicks: 6 }, "no estimate is left over the exact days");
  assert.equal(days(sparse, "2026-11-23", "2026-11-29"), "23:7 24:0 25:0 26:7 27:0~ 28:0~ 29:0~");

  const first = createTestD1();
  await save(
    first,
    await read("Date,Clicks,Impressions\n2026-11-23,10,300\n2026-11-24,10,300\n2026-11-25,10,300\n2026-11-26,10,300\n")
  );
  assert.deepEqual(await save(first, await read("Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\n")), {
    days: 3,
    kept: 4
  });
  assert.deepEqual(week(first), { impressions: 1400, clicks: 70 }, "the week adds up to its export total");
  assert.equal(days(first, "2026-11-27", "2026-11-29"), "27:67~ 28:67~ 29:66~");

  const finer = createTestD1();
  await save(
    finer,
    await read(
      "Week,Clicks,Impressions\nNov 2 – 8 2026,70,700\nNov 9 – 15 2026,0,0\nNov 16 – 22 2026,70,2100\nNov 23 – 29 2026,0,700\n"
    )
  );
  await save(finer, await read("Month,Clicks,Impressions\nNov 2026,140,3500\n"));
  assert.equal(days(finer, "2026-11-08", "2026-11-09"), "08:100~ 09:0~", "a month keeps the weeks inside it");
  assert.equal(days(finer, "2026-11-30", "2026-11-30"), "30:0~");

  const dayFirst = (from, count) =>
    Array.from({ length: count }, (_, index) => `${String(from + index).padStart(2, "0")}/12/2026,1,10`).join("\n");
  assert.deepEqual((await read(`Date,Clicks,Impressions\n${dayFirst(1, 9)}\n`)).range, {
    start: "2026-12-01",
    end: "2026-12-09"
  });
  const dotted = await read("Date,Clicks,Impressions\n01.12.2026,1,10\n02.12.2026,1,10\n");
  assert.equal(dotted.range.start, "2026-12-01");
  const hoursFirst = Array.from({ length: 24 }, (_, hour) => {
    const at = new Date(Date.parse("2026-12-08T14:00:00Z") + hour * 3_600_000).toISOString();
    return `${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(0, 4)} ${at.slice(11, 16)},1,10`;
  });
  assert.deepEqual(
    (await read(`Hour,Clicks,Impressions\n${hoursFirst.join("\n")}\n`)).daily.map((row) => row.day),
    ["2026-12-08", "2026-12-09"]
  );
  assert.equal((await read("Date,Clicks,Impressions\n01/12/2026,1,10\n")).status, "ambiguous_dates");
  assert.equal((await read("Date,Clicks,Impressions\n11/28/2026,1,10\n")).range.start, "2026-11-28");
  for (const [current, previous] of [
    ["01/11/2026 - 05/11/2026", "06/10/2026 - 10/10/2026"],
    ["01/02/2026 - 07/02/2026", "01/01/2026 - 07/01/2026"]
  ])
    for (const columns of [
      [current, previous],
      [previous, current]
    ]) {
      const values = columns[0] === current ? "10,7,150,120" : "7,10,120,150";
      const result = await read(
        `Country,"${columns[0]} Clicks","${columns[1]} Clicks","${columns[0]} Impressions","${columns[1]} Impressions"\nUK,${values}\n`
      );
      assert.deepEqual([result.impressions, result.periodUnclear], [150, undefined], columns.join(" vs "));
    }

  const hourly = (start) =>
    read(
      `Hour,Clicks,Impressions\n${Array.from({ length: 24 }, (_, hour) => {
        const at = new Date(Date.parse(start) + hour * 3_600_000).toISOString();
        return `${at.slice(0, 10)} ${at.slice(11, 16)},1,10`;
      }).join("\n")}\n`
    );
  const db = createTestD1();
  await save(db, await hourly("2026-12-07T14:00:00Z"));
  await save(db, await hourly("2026-12-08T14:00:00Z"));
  await save(db, await hourly("2026-12-08T14:00:00Z"));
  assert.equal(days(db, "2026-12-07", "2026-12-09"), "07:100~ 08:240 09:140~", "two exports make Dec 8 whole, once");
  for (let index = 0; index < 40; index += 1)
    db.insert("search_history", {
      owner_email: owner,
      site: "sc-domain:acme.com",
      day: new Date(Date.parse("2026-11-01") + index * 86_400_000).toISOString().slice(0, 10),
      clicks: 100,
      impressions: 2000,
      updated_at: "x"
    });
  const share = (await aiSearchHistory({ WAITLIST_DB: db }, owner, "acme.com")).google.share;
  assert.deepEqual([share.days, share.partDaysLeftOut, share.impressionShare], [1, 2, 12]);
  const traffic = await aiTrafficForReport(
    { WAITLIST_DB: db },
    owner,
    "acme.com",
    {},
    Date.parse("2026-12-10T12:00:00Z")
  );
  assert.deepEqual(
    [traffic.answers.google.to, traffic.answers.google.impressions, traffic.answers.google.estimated],
    ["2026-12-08", 340, true],
    "client reports end at the last whole day and say the total holds estimates"
  );
  assert.ok(aiTrafficBody(traffic, clientTranslator("de")).includes(clientText("de", "aiIncludesEstimates")));
});

test("Search Console AI imports read US month starts, retire superseded periods and update part-day hours", async () => {
  const { analyzeGscAiPerformance, pacificDayHours } = await import("../shared/ai-search-performance.js");
  const { saveAiSearchImport } = await import("../worker/routes/ai-search-performance.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const today = "2026-12-10";
  const read = (csv, day = today) => analyzeGscAiPerformance(csv, { today: day });
  const save = (db, analysis, now) =>
    saveAiSearchImport({ WAITLIST_DB: db }, "o@acme.com", "acme.com", "google", analysis, now);
  const months = (db) =>
    Object.fromEntries(
      db
        .rows("SELECT substr(day, 1, 7) AS m, SUM(impressions) AS i FROM gsc_ai_history GROUP BY m ORDER BY m")
        .map((row) => [row.m, row.i])
    );
  for (const csv of [
    "Month,Clicks,Impressions\n10/01/2026,10,3100\n11/01/2026,10,3000\n12/01/2026,10,900\n",
    "Month,Clicks,Impressions\n01/10/2026,10,3100\n01/11/2026,10,3000\n01/12/2026,10,900\n"
  ]) {
    const db = createTestD1();
    await save(db, await read(csv));
    assert.deepEqual(months(db), { "2026-10": 3100, "2026-11": 3000, "2026-12": 900 }, csv.split("\n")[1]);
  }
  for (const csv of [
    "Date,Clicks,Impressions\n10/1/2026,10,3100\n11/1/2026,10,3000\n12/1/2026,10,900\n",
    "Date,Clicks,Impressions\n" +
      Array.from({ length: 12 }, (_, at) => `01/${String(at + 1).padStart(2, "0")}/2026,1,10`).join("\n"),
    "Day,Clicks,Impressions\n" + Array.from({ length: 7 }, (_, at) => `1/${at + 1}/2026,1,10`).join("\n"),
    "Date,Clicks,Impressions\n01/01/2026,1,10\n01/02/2026,1,10\n",
    "Date,Clicks,Impressions\n" + Array.from({ length: 7 }, (_, at) => `0${at + 1}/01/2026,1,10`).join("\n")
  ])
    assert.equal(
      (await read(csv)).status,
      "ambiguous_dates",
      `${csv.split("\n")[1]}: Jan days and month starts can't be told apart under a Date or Day header`
    );
  assert.deepEqual(
    (
      await read("Date,Clicks,Impressions\n" + Array.from({ length: 7 }, (_, at) => `2/${at + 1}/2026,1,10`).join("\n"))
    ).daily
      .map((row) => row.day)
      .slice(0, 2),
    ["2026-02-01", "2026-02-02"],
    "February days are still read as days"
  );
  for (const csv of [
    "Week,Clicks,Impressions\n10/05/2026,1,70\n10/12/2026,1,70\n",
    "Week,Clicks,Impressions\n05/10/2026,1,70\n12/10/2026,1,70\n"
  ])
    assert.deepEqual(
      (await read(csv)).daily.map((row) => row.day).filter((_, index, all) => index === 0 || index === all.length - 1),
      ["2026-10-05", "2026-10-18"],
      "weeks still read as weeks"
    );
  const sum = (db, from, to) =>
    db.rows("SELECT SUM(impressions) AS i FROM gsc_ai_history WHERE day >= ? AND day <= ?", from, to)[0].i;
  const wrong = createTestD1();
  await save(wrong, await read("Week,Clicks,Impressions\nNov 22 – 28 2026,70,7000\n"));
  await save(wrong, await read("Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\nNov 30 – Dec 6 2026,70,1400\n"));
  assert.equal(sum(wrong, "2026-11-23", "2026-11-29"), 1400, "the later export's week edges win");
  assert.equal(sum(wrong, "2026-11-22", "2026-11-22"), null, "the old week's spread days go");
  assert.deepEqual(
    wrong.rows("SELECT period_from FROM gsc_ai_periods ORDER BY period_from").map((row) => row.period_from),
    ["2026-11-23", "2026-11-30"]
  );
  const novemberWeeks = "Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\nNov 30 – Dec 6 2026,70,1400\n";
  const monthThenWeeks = createTestD1();
  await save(monthThenWeeks, await read("Month,Clicks,Impressions\n2026-11-01,300,6000\n"));
  await save(monthThenWeeks, await read(novemberWeeks));
  assert.equal(sum(monthThenWeeks, "2026-11-01", "2026-11-30"), 6000, "a week crossing the month end keeps the month");
  assert.equal(sum(monthThenWeeks, "2026-11-23", "2026-11-29"), 1400);
  assert.equal(monthThenWeeks.rows("SELECT * FROM gsc_ai_periods").length, 3);
  const weeksThenMonth = createTestD1();
  const sixWeeks = Array.from({ length: 6 }, (_, at) => {
    const start = new Date(Date.parse("2026-10-26") + at * 7 * 86_400_000).toISOString().slice(0, 10);
    return `${start},70,1400`;
  });
  await save(weeksThenMonth, await read(`Week,Clicks,Impressions\n${sixWeeks.join("\n")}\n`));
  await save(weeksThenMonth, await read("Month,Clicks,Impressions\n2026-11-01,300,6000\n"));
  assert.equal(sum(weeksThenMonth, "2026-10-26", "2026-10-31"), 1200, "the weeks either side of November stay");
  assert.equal(sum(weeksThenMonth, "2026-12-01", "2026-12-06"), 1200);
  assert.equal(sum(weeksThenMonth, "2026-11-01", "2026-11-30"), 6000);
  const running = createTestD1();
  await save(
    running,
    await read("Week,Clicks,Impressions\nNov 30 – Dec 6 2026,20,400\n", "2026-12-03"),
    "2026-12-03T09:00:00Z"
  );
  await save(running, await read("Week,Clicks,Impressions\nNov 30 – Dec 6 2026,70,1400\n"));
  assert.equal(sum(running, "2026-11-30", "2026-11-30"), 200, "the cut-short week no longer shapes the full one");
  assert.equal(running.rows("SELECT * FROM gsc_ai_periods").length, 1);
  assert.equal(pacificDayHours("2027-03-14"), 23);
  assert.equal(pacificDayHours("2026-11-01"), 24, "a 25-hour day is whole at 24 hours");
  const wall = (hours, impressions = 10) =>
    "Hour,Clicks,Impressions\n" +
    hours.map((hour) => `2027-03-14 ${String(hour).padStart(2, "0")}:00,1,${impressions}`).join("\n");
  const spring = createTestD1();
  await save(spring, await read(wall([0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]), "2027-03-16"));
  await save(spring, await read(wall([14, 15, 16, 17, 18, 19, 20, 21, 22, 23]), "2027-03-16"));
  assert.deepEqual(
    spring.rows("SELECT impressions, estimated, hours FROM gsc_ai_history")[0],
    { impressions: 230, estimated: 0, hours: null },
    "23 hours make the spring-forward day whole"
  );
  const fresher = createTestD1();
  const hourly = (rows) =>
    read("Hour,Clicks,Impressions\n" + rows.map(([hour, value]) => `2026-12-09 ${hour}:00,1,${value}`).join("\n"));
  await save(
    fresher,
    await hourly([
      ["10", 10],
      ["11", 10],
      ["12", 10]
    ])
  );
  await save(
    fresher,
    await hourly([
      ["10", 30],
      ["11", 30],
      ["12", 30],
      ["13", 30]
    ])
  );
  assert.equal(
    fresher.rows("SELECT impressions FROM gsc_ai_history")[0].impressions,
    120,
    "fresher hours replace held ones"
  );
  await save(fresher, await hourly([["14", 5]]));
  assert.equal(fresher.rows("SELECT impressions FROM gsc_ai_history")[0].impressions, 125);
});

test("Search Console AI range clears keep the weeks they don't touch, and a month so far isn't taken for a week", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const { saveAiSearchImport, clearAiSearchImports } = await import("../worker/routes/ai-search-performance.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const read = (csv, today = "2026-12-10") => analyzeGscAiPerformance(csv, { today });
  const save = (db, analysis, now) =>
    saveAiSearchImport({ WAITLIST_DB: db }, "o@acme.com", "acme.com", "google", analysis, now);
  const sum = (db, from, to) =>
    db.rows("SELECT SUM(impressions) AS i FROM gsc_ai_history WHERE day >= ? AND day <= ?", from, to)[0].i || 0;
  const layered = async () => {
    const db = createTestD1();
    await save(db, await read("Month,Clicks,Impressions\n2026-11-01,300,6000\n"), "2026-12-10T07:00:00Z");
    await save(
      db,
      await read(
        "Week,Clicks,Impressions\nNov 2 – 8 2026,70,1400\nNov 23 – 29 2026,70,1400\nNov 30 – Dec 6 2026,70,1400\n"
      ),
      "2026-12-10T08:00:00Z"
    );
    return db;
  };
  const clear = (db, from, to) =>
    clearAiSearchImports(
      { WAITLIST_DB: db },
      "o@acme.com",
      "acme.com",
      { source: "google", from, to },
      "2026-12-10T09:00:00Z"
    );
  let db = await layered();
  assert.deepEqual(await clear(db, "2026-11-01", "2026-11-01"), { days: 15, periods: 1 });
  assert.deepEqual(
    [sum(db, "2026-11-02", "2026-11-08"), sum(db, "2026-11-23", "2026-11-29"), sum(db, "2026-11-30", "2026-12-06")],
    [1400, 1400, 1400],
    "weeks the clear didn't touch keep their totals"
  );
  assert.equal(sum(db, "2026-11-09", "2026-11-22"), 0, "the month's own days go");
  db = await layered();
  assert.deepEqual(await clear(db, "2026-11-23", "2026-11-29"), { days: 22, periods: 2 });
  assert.deepEqual(
    [sum(db, "2026-11-02", "2026-11-08"), sum(db, "2026-11-23", "2026-11-29"), sum(db, "2026-11-30", "2026-12-06")],
    [1400, 0, 1400]
  );
  const weeks = "Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\nNov 30 – Dec 6 2026,70,1400\n";
  const months = "Month,Clicks,Impressions\nNovember 2026,300,6000\nDecember 2026,35,700\n";
  for (const order of [
    [weeks, months],
    [months, weeks]
  ]) {
    db = createTestD1();
    await save(db, await read(order[0], "2026-12-07"), "2026-12-07T08:00:00Z");
    await save(db, await read(order[1], "2026-12-07"), "2026-12-07T09:00:00Z");
    assert.deepEqual(
      [sum(db, "2026-11-30", "2026-12-06"), sum(db, "2026-12-01", "2026-12-07"), sum(db, "2026-11-01", "2026-11-30")],
      [1400, 700, 6000],
      "a 7-day month so far and the week crossing into it both keep their totals"
    );
    assert.equal(db.rows("SELECT * FROM gsc_ai_periods").length, 4);
  }
});

test("AI search exports are saved per day, replaced on re-import, and readable over the API and MCP", async () => {
  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const db = createTestD1();
  const owner = "owner@acme.com";
  const at = new Date().toISOString();
  const secret = "sfk_test_ai_search_key_012345";
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const env = { WAITLIST_DB: db };
  const send = (path, init = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        ...init,
        headers: { authorization: `Bearer ${secret}`, ...(init.headers || {}) }
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  const path = "/v1/sites/www.acme.com/ai-search-performance";
  assert.equal((await send(path)).status, 402, "paid plans only");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const post = (body, source = "google") =>
    send(`${path}?source=${source}`, { method: "POST", headers: { "content-type": "text/csv" }, body });
  assert.equal((await post("Date,Impressions\n2025-01-01,10\n2026-11-01,40\n")).status, 200);
  assert.equal((await post("Date,Impressions\n2026-11-01,45\n")).status, 200);
  assert.equal((await post("Date,Citations\n2026-11-01,7\n", "bing")).status, 200);
  assert.equal((await post("nothing here")).status, 422);
  const history = await (await send(path)).json();
  assert.equal(history.site, "acme.com");
  assert.deepEqual(
    history.google.daily.map((row) => [row.day, row.impressions]),
    [
      ["2025-01-01", 10],
      ["2026-11-01", 45]
    ]
  );
  assert.deepEqual(
    history.google.monthly.map((row) => row.month),
    ["2025-01", "2026-11"]
  );
  assert.equal(history.bing.daily[0].citations, 7);
  const viaJson = await send(`${path}?source=google`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ csv: "Date,Impressions\n2026-11-02,5\n" })
  });
  assert.equal((await viaJson.json()).saved.days, 1);
  const week = "Week,Clicks,Impressions\nNov 23 – 29 2026,70,1400\n";
  assert.equal((await post(week)).status, 200);
  assert.equal((await send(`${path}?from=2026-11-31`, { method: "DELETE" })).status, 400, "bad dates are refused");
  const ranged = await (await send(`${path}?source=google&from=2026-11-25&to=2026-11-25`, { method: "DELETE" })).json();
  assert.deepEqual(ranged.cleared, { days: 7, periods: 1 }, "a week touching the range goes with its spread days");
  const left = await (await send(path)).json();
  assert.deepEqual(
    left.google.daily.map((row) => row.day),
    ["2025-01-01", "2026-11-01", "2026-11-02"],
    "exact days outside the range stay"
  );
  assert.equal(db.rows("SELECT * FROM gsc_ai_periods").length, 0);
  const all = await (await send(`${path}?source=google`, { method: "DELETE" })).json();
  assert.equal(all.cleared.days, 3);
  const cleared = await (await send(path)).json();
  assert.equal(cleared.google.days || 0, 0, "the whole Google history is gone");
  assert.equal(cleared.google.latest ?? null, null, "and so is its import summary");
  assert.equal(cleared.bing.daily[0].citations, 7, "Bing is left alone");
});

test("the editor's AI card matches tracked questions to the search term and checks the page and AI Overview", async () => {
  const { editorAiVisibility, promptMatch } = await import("../shared/editor-ai-visibility.js");
  assert.equal(promptMatch("deck saw", "What is the best deck saw?"), 1);
  assert.equal(promptMatch("deck saw", "Cheap pizza near me"), 0);
  const samples = [
    {
      provider: "openai",
      prompt: "What is the best deck saw?",
      mentioned: true,
      cited: true,
      citations: [{ url: "https://www.acme.com/saws/deck/" }, { url: "https://rival.com/top-saws", title: "Top saws" }]
    },
    {
      provider: "gemini",
      prompt: "What is the best deck saw?",
      mentioned: false,
      cited: false,
      citations: [{ url: "https://rival.com/top-saws" }]
    },
    { provider: "openai", prompt: "Pizza near me?", cited: false, citations: [{ url: "https://pizza.com" }] }
  ];
  const view = editorAiVisibility({
    keyword: "deck saw",
    url: "https://acme.com/saws/deck",
    host: "acme.com",
    samples,
    lostCitations: [
      {
        source: "perplexity",
        prompt: "Which deck saw lasts?",
        lostPage: { url: "https://acme.com/saws/deck" },
        replacedPages: [{ url: "https://rival.com/x" }]
      }
    ],
    overview: { shown: true, cited: true, citedUrl: "https://acme.com/blog", sources: ["acme.com", "rival.com"] }
  });
  assert.deepEqual(
    view.questions.map((row) => [row.prompt, row.engines.map((cell) => [cell.provider, cell.cited])]),
    [
      [
        "What is the best deck saw?",
        [
          ["openai", 1],
          ["gemini", 0]
        ]
      ]
    ]
  );
  assert.deepEqual(view.page, {
    url: "https://acme.com/saws/deck",
    citations: 1,
    prompts: ["What is the best deck saw?"]
  });
  assert.deepEqual(
    view.rivalPages.map((row) => [row.host, row.count]),
    [["rival.com", 2]]
  );
  assert.equal(view.lost[0].citesInstead[0], "https://rival.com/x");
  assert.equal(view.overview.pageCited, false);
});

test("the editor's AI card reads the latest full check over the API without calling an engine", async () => {
  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const db = createTestD1();
  const owner = "writer@acme.com";
  const at = new Date().toISOString();
  const secret = "sfk_test_editor_key_0123456789";
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const get = (query) =>
    app.fetch(
      new Request(`https://seofixkit.com/v1/content-ai-visibility?${new URLSearchParams(query)}`, {
        headers: { authorization: `Bearer ${secret}` }
      }),
      { WAITLIST_DB: db },
      { waitUntil() {}, passThroughOnException() {} }
    );
  assert.equal((await get({ site: "acme.com" })).status, 400);
  const empty = await (await get({ site: "acme.com", keyword: "deck saw" })).json();
  assert.deepEqual([empty.tracked, empty.questions], [false, []]);
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "acme.com",
    brand_json: "{}",
    status: "active",
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_runs", {
    id: "r1",
    site_id: "s1",
    owner_email: owner,
    status: "done",
    kind: "full",
    started_at: at,
    finished_at: at,
    summary_json: JSON.stringify({ lostCitations: [] }),
    plan_json: "{}",
    total: 1
  });
  db.insert("ai_visibility_samples", {
    run_id: "r1",
    item_index: 0,
    site_id: "s1",
    provider: "openai",
    prompt: "Best deck saw?",
    mentioned: 1,
    cited: 1,
    citations_json: JSON.stringify([{ url: "https://acme.com/deck" }]),
    created_at: at
  });
  const view = await (await get({ site: "acme.com", keyword: "deck saw", url: "https://acme.com/deck" })).json();
  assert.deepEqual([view.tracked, view.checked, view.page.citations], [true, true, 1]);
});

test("AI search history shows the AI share of Search Console impressions and clicks and the AI click rate", async () => {
  const { aiSearchShare } = await import("../shared/ai-search-performance.js");
  const { aiSearchHistory } = await import("../worker/routes/ai-search-performance.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  assert.equal(aiSearchShare([{ day: "2026-11-01", impressions: 5 }], []), null);
  const db = createTestD1();
  const at = "2026-12-01T00:00:00.000Z";
  for (const [day, impressions, clicks] of [
    ["2026-11-01", 1000, 50],
    ["2026-11-02", 1000, 50]
  ])
    db.insert("search_history", {
      owner_email: "o@acme.com",
      site: "sc-domain:acme.com",
      day,
      impressions,
      clicks,
      updated_at: at
    });
  for (const [day, impressions, clicks] of [
    ["2026-11-01", 100, 1],
    ["2026-11-02", 150, 2],
    ["2026-11-03", 90, 1]
  ])
    db.insert("gsc_ai_history", {
      owner_email: "o@acme.com",
      target_host: "acme.com",
      source: "google",
      day,
      impressions,
      clicks,
      citations: 0,
      imported_at: at
    });
  const history = await aiSearchHistory({ WAITLIST_DB: db }, "o@acme.com", "acme.com");
  assert.deepEqual(
    [history.google.share.days, history.google.share.impressionShare, history.google.share.clickShare],
    [2, 12.5, 3]
  );
  assert.deepEqual([history.google.share.aiCtr, history.google.share.searchCtr], [1.2, 5]);
  assert.equal(history.bing.share, null);
});

test("a Search Console AI week across New Year with its year written once counts, not dropped", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const result = await analyzeGscAiPerformance(
    'Week,Impressions,Clicks\n"Dec 28 – Jan 3, 2027",70,7\n"Jan 4 – Jan 10, 2027",140,14\n',
    { today: "2027-02-01" }
  );
  assert.equal(result.status, "ready");
  assert.equal(result.impressions, 210);
  assert.equal(result.clicks, 21);
  assert.deepEqual(result.range, { start: "2026-12-28", end: "2027-01-10" });
  assert.equal(result.daily.length, 14);
});

test("a silent crawler's visits a day are averaged over the seven baseline days only", async () => {
  const { silentCrawlers, SILENT_BASELINE_DAYS, SILENT_QUIET_DAYS } = await import("../shared/crawler-beacon.js");
  const day = (back) => new Date(NOW - back * 86_400_000).toISOString().slice(0, 10);
  const rows = [];
  for (let back = SILENT_QUIET_DAYS; back <= SILENT_QUIET_DAYS + SILENT_BASELINE_DAYS + 3; back += 1) {
    rows.push({ day: day(back), crawler: "Googlebot", hits: 4 });
  }
  const [silent] = silentCrawlers(rows, { now: NOW });
  assert.equal(silent.dailyBefore, 4);
  const lastWeekOnly = silentCrawlers(
    [{ day: day(SILENT_QUIET_DAYS + SILENT_BASELINE_DAYS), crawler: "Googlebot", hits: 100 }],
    { now: NOW }
  );
  assert.deepEqual(lastWeekOnly, [], "a day before the baseline week does not count");
});
