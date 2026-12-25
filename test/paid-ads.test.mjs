import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import fc from "fast-check";
import {
  CLICK_ID_PARAMS,
  NEGATIVE_KEYWORDS,
  PAID_ADS_TITLES,
  adCopyDraft,
  adsBotAccess,
  clickIdProbeUrls,
  droppedClickIds,
  keywordPlan,
  negativeKeywords,
  paidAdsFindings,
  paidAdsTeaser
} from "../shared/paid-ads.js";
import { teaseReport, teaserArea } from "../shared/report-teaser.js";
import { auditUrl } from "../server/audit/engine.js";

const robots = (body) => ({ ok: true, url: "https://shop.example/robots.txt", body });
const page = (url, ads = {}, extra = {}) => ({
  url,
  finalUrl: url,
  status: 200,
  renderMode: "rendered",
  rendered: { scripts: [], links: [], ads: { forms: 0, phoneLinks: 0, ctaCount: 1, ...ads }, ...extra }
});

test("AdsBot obeys only groups that name it, never User-agent: *", () => {
  const urls = ["https://shop.example/", "https://shop.example/landing"];
  assert.deepEqual(adsBotAccess(robots("User-agent: *\nDisallow: /\n"), urls).blocked, []);
  const blocked = adsBotAccess(
    robots("User-agent: *\nAllow: /\n\nUser-agent: AdsBot-Google\nDisallow: /landing\n"),
    urls
  );
  assert.deepEqual(
    blocked.blocked.map((item) => item.path),
    ["/landing"]
  );
  const shared = adsBotAccess(robots("User-agent: Googlebot\nUser-agent: adsbot-google\nDisallow: /\n"), urls);
  assert.equal(shared.blocked.length, 2);
});

test("property: a robots.txt with no AdsBot group never blocks AdsBot", () => {
  const agent = fc.constantFrom("*", "Googlebot", "Bingbot", "GPTBot", "AdsBot-Google-Extra");
  const rule = fc.tuple(fc.constantFrom("Allow", "Disallow"), fc.constantFrom("/", "/landing", "/a", ""));
  const group = fc.tuple(fc.array(agent, { minLength: 1, maxLength: 2 }), fc.array(rule, { maxLength: 3 }));
  fc.assert(
    fc.property(fc.array(group, { maxLength: 4 }), (groups) => {
      const body = groups
        .map(([agents, rules]) =>
          [...agents.map((name) => `User-agent: ${name}`), ...rules.map(([kind, path]) => `${kind}: ${path}`)].join(
            "\n"
          )
        )
        .join("\n\n");
      return adsBotAccess(robots(body), ["https://shop.example/landing"]).blocked.length === 0;
    })
  );
});

test("property: dropped click IDs are exactly the parameters the final URL lost", () => {
  const [probeUrl] = clickIdProbeUrls("https://shop.example/");
  for (const param of CLICK_ID_PARAMS) assert.equal(new URL(probeUrl).searchParams.get(param), "sfk-click-test");
  fc.assert(
    fc.property(fc.subarray(CLICK_ID_PARAMS), (lost) => {
      const final = new URL(probeUrl.replace("shop.example/", "shop.example/home"));
      for (const param of lost) final.searchParams.delete(param);
      const dropped = droppedClickIds({ url: probeUrl, finalUrl: final.href, status: 200 });
      return JSON.stringify(dropped) === JSON.stringify(CLICK_ID_PARAMS.filter((param) => lost.includes(param)));
    })
  );
  assert.deepEqual(droppedClickIds({ url: probeUrl, finalUrl: "https://shop.example/", status: 404 }), []);
  assert.deepEqual(clickIdProbeUrls("https://www.shop.example/").length, 2);
  assert.deepEqual(clickIdProbeUrls("http://127.0.0.1:8080/").length, 1);
});

test("findings: ads running with no consent mode, a stripping redirect and a blocked AdsBot", () => {
  const home = page("https://shop.example/", { googleAdsIds: ["AW-123456789"], globals: ["fbq"] });
  const other = page("https://shop.example/pricing", {});
  const findings = paidAdsFindings({
    pages: [home, other],
    robots: robots("User-agent: AdsBot-Google\nDisallow: /\n"),
    clickIdProbes: [{ url: clickIdProbeUrls(home.url)[0], finalUrl: "https://shop.example/", status: 200 }]
  });
  const titles = findings.map((item) => item.title);
  assert.deepEqual(titles, [
    "robots.txt blocks Google Ads from checking your pages",
    "A redirect drops ad click IDs and UTM tags",
    "Google Ads tag runs without consent mode",
    "Ad pixels load with no consent banner",
    "Ad conversion tags are missing on some pages",
    "No privacy policy link on pages that collect data"
  ]);
  assert.equal(findings[0].severity, "critical");
  for (const title of titles) {
    assert.ok(PAID_ADS_TITLES.includes(title), title);
    assert.equal(teaserArea(title), "Paid ads", title);
  }
});

test("findings: a site with no ads and a consent-ready tag set gets none of the ads-only problems", () => {
  const quiet = paidAdsFindings({
    pages: [page("https://shop.example/", {}, { links: [{ href: "https://shop.example/privacy", text: "Privacy" }] })],
    robots: robots("User-agent: *\nDisallow: /admin\n"),
    clickIdProbes: []
  });
  assert.deepEqual(quiet, []);
  const consented = paidAdsFindings({
    pages: [page("https://shop.example/", { googleAdsIds: ["AW-123456789"], consentDefault: true, consentV2: true })],
    robots: null,
    clickIdProbes: []
  }).map((item) => item.title);
  assert.ok(!consented.some((title) => /consent/i.test(title)));
});

test("property: the negative list never contains a word the site itself uses", () => {
  const vocabulary = [...NEGATIVE_KEYWORDS.map((item) => item.keyword), "plumber", "boiler", "repair"];
  fc.assert(
    fc.property(fc.array(fc.constantFrom(...vocabulary), { maxLength: 12 }), (used) => {
      const siteText = used.join(" ");
      const result = negativeKeywords({ siteText });
      const words = new Set(siteText.split(/\s+/));
      return result.keywords.every(({ keyword }) =>
        keyword.includes(" ") ? !siteText.includes(keyword) : !words.has(keyword)
      );
    })
  );
  const jobsBoard = negativeKeywords({
    siteText: "Remote jobs for designers",
    keywordRows: [{ query: "free resume", clicks: 3 }]
  });
  assert.ok(!jobsBoard.dropped.includes("salary"));
  for (const word of ["jobs", "free", "resume"]) assert.ok(jobsBoard.dropped.includes(word));
});

test("property: ad copy always fits Google's character limits", () => {
  fc.assert(
    fc.property(
      fc.string({ maxLength: 120 }),
      fc.string({ maxLength: 300 }),
      fc.array(fc.string({ maxLength: 50 }), { maxLength: 8 }),
      (title, description, keywords) => {
        const draft = adCopyDraft({
          home: page("https://shop.example/", {}, { title, description, h1s: [title], leadText: description }),
          host: "shop.example",
          keywords
        });
        const lower = draft.headlines.map((headline) => headline.toLowerCase());
        return (
          draft.headlines.length <= 15 &&
          draft.headlines.every((headline) => headline.length >= 3 && headline.length <= 30) &&
          new Set(lower).size === lower.length &&
          draft.descriptions.length <= 4 &&
          draft.descriptions.every((text) => text.length <= 90) &&
          draft.paths.every((path) => path.length <= 15) &&
          draft.csv.split("\n")[0].split(",").length === 25
        );
      }
    )
  );
});

test("keyword plan: top-3 non-brand terms are 'already winning', gaps skip brand, known and how-to searches", () => {
  const plan = keywordPlan({
    host: "acmeplumbing.example",
    keywordRows: [
      { query: "emergency plumber austin", clicks: 40, impressions: 500, position: 2 },
      { query: "acmeplumbing reviews", clicks: 90, impressions: 300, position: 1 },
      { query: "boiler repair cost", clicks: 1, impressions: 400, position: 14 },
      { query: "how to fix a leaking tap", clicks: 0, impressions: 900, position: 18 }
    ],
    keywordIdeas: {
      status: "ready",
      ideas: [
        { keyword: "plumber near me", monthly: 9000, competition: "high", topOfPageBid: 12.5 },
        { keyword: "emergency plumber austin", monthly: 500, competition: "high", topOfPageBid: 9 },
        { keyword: "acme plumbing", monthly: 100, competition: "low", topOfPageBid: 1 }
      ]
    }
  });
  assert.deepEqual(
    plan.alreadyWinning.map((row) => row.query),
    ["emergency plumber austin"]
  );
  assert.deepEqual(
    plan.bidGaps.map((gap) => gap.keyword),
    ["plumber near me", "boiler repair cost"]
  );
  assert.equal(plan.bidGaps[0].topOfPageBid, 12.5);
  assert.equal(plan.brandQueries, 1);
});

test("the teaser counts paid ads results without revealing them", () => {
  const paidAds = {
    status: "ready",
    running: true,
    platforms: ["Google Ads"],
    problems: [{ id: "issue-1", severity: "warning", title: "A redirect drops ad click IDs and UTM tags" }],
    keywordPlan: { bidGaps: [{ keyword: "secret keyword" }], alreadyWinning: [] },
    negatives: { keywords: [{ keyword: "jobs" }] },
    adCopy: { headlines: ["Secret Headline"] }
  };
  const teaser = teaseReport({ paidAds });
  assert.deepEqual(teaser.paidAds, paidAdsTeaser(paidAds));
  assert.equal(teaser.paidAds.bidGaps, 1);
  assert.ok(!/secret/i.test(JSON.stringify(teaser)));
});

let server;
let origin;
before(async () => {
  server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://fixture");
    if (url.pathname === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      return response.end("User-agent: *\nAllow: /\n\nUser-agent: AdsBot-Google\nDisallow: /\n");
    }
    if (url.pathname === "/" && url.search) {
      response.writeHead(301, { location: "/" });
      return response.end();
    }
    if (url.pathname !== "/") {
      response.writeHead(404, { "content-type": "text/html" });
      return response.end("<!doctype html><title>Not found</title><h1>Not found</h1>");
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Boiler repair | Acme</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="description" content="Same-day boiler repair across Austin. Fixed prices before we start.">
      <script>window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','AW-123456789');
      window.fbq=function(){};fbq('init','1234');</script></head>
      <body><h1>Boiler repair in Austin</h1><p>We fix boilers the same day, with fixed prices before we start.</p></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

test(
  "a real rendered audit finds the ad tags, the stripped click IDs and the blocked AdsBot",
  { timeout: 120_000 },
  async () => {
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 });
    assert.equal(report.paidAds.status, "ready");
    assert.deepEqual(report.paidAds.platforms, ["Google Ads", "Meta Pixel"]);
    assert.deepEqual(report.paidAds.googleAdsIds, ["AW-123456789"]);
    const titles = report.findings.map((item) => item.title);
    for (const title of [
      "robots.txt blocks Google Ads from checking your pages",
      "A redirect drops ad click IDs and UTM tags",
      "Google Ads tag runs without consent mode",
      "Your homepage has no clear call to action"
    ])
      assert.ok(titles.includes(title), title);
    assert.deepEqual(
      report.paidAds.problems.map((item) => item.title).sort(),
      titles.filter((title) => PAID_ADS_TITLES.includes(title)).sort()
    );
    assert.ok(report.paidAds.adCopy.headlines.includes("Boiler repair in Austin"));
  }
);

test("an AdsBot block is reported even when the robots file came back without its address", () => {
  const body = "User-agent: AdsBot-Google\nDisallow: /\n\nUser-agent: *\nDisallow: /cart\n";
  const withUrl = adsBotAccess({ ok: true, body, url: "https://a.example/robots.txt" }, ["https://a.example/x"]);
  const withoutUrl = adsBotAccess({ ok: true, body }, ["https://a.example/x"]);
  assert.equal(withUrl.blocked.length, 1);
  assert.deepEqual(withoutUrl.blocked, withUrl.blocked);
});
