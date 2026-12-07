import assert from "node:assert/strict";
import test from "node:test";

test("broken own scripts and stylesheets are reported once with the pages that load them", async () => {
  const { brokenPageAssets, brokenAssetGroups } = await import("../shared/audit-engine.js");
  const rendered = {
    assetHeaders: [
      { url: "https://s.example/theme.css", type: "stylesheet", status: 404 },
      { url: "https://s.example/theme.css", type: "stylesheet", status: 404 },
      { url: "https://cdn.other.example/widget.js", type: "script", status: 500 },
      { url: "https://s.example/app.js", type: "script", status: 200 },
      { url: "https://s.example/logo.png", type: "image", status: 404 },
      { url: "https://s.example/wp-content/plugins/old/x.js", type: "script", status: 404 }
    ]
  };
  const assets = brokenPageAssets(rendered);
  assert.deepEqual(
    assets.map((asset) => asset.url),
    ["https://s.example/theme.css", "https://cdn.other.example/widget.js"]
  );
  const groups = brokenAssetGroups(
    [{ brokenAssets: assets }, { brokenAssets: assets.slice(0, 1) }, {}],
    "https://www.s.example/"
  );
  assert.equal(groups[0].url, "https://s.example/theme.css");
  assert.equal(groups[0].pages, 2);
  assert.equal(groups[0].sameSite, true);
  assert.equal(groups[1].sameSite, false);
});

test("pages Googlebot crawls that no audited page reaches are orphans, only after a full crawl", async () => {
  const { analyzeLogs } = await import("../shared/log-file-analysis.js");
  const line = (path, status = 200) =>
    `66.249.66.1 - - [05/Dec/2026:10:00:00 +0000] "GET ${path} HTTP/1.1" ${status} 512 "-" "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"`;
  const log = [
    line("/"),
    line("/blog/"),
    line("/old-campaign"),
    line("/old-campaign"),
    line("/gone", 404),
    line("/style.css"),
    line("/search?q=x")
  ].join("\n");
  const report = (crawlLimitHit) => ({
    url: "https://acme.example/",
    summary: { crawlLimitHit },
    pageSummaries: [
      { url: "https://acme.example/", status: 200 },
      { url: "https://acme.example/blog", status: 200 }
    ]
  });
  const full = analyzeLogs(log, { report: report(false) });
  assert.deepEqual(
    full.googlebot.orphans.map((row) => [row.path, row.hits]),
    [["/old-campaign", 2]]
  );
  const finding = full.findings.find((item) => item.title === "Googlebot crawls pages your site doesn't link to");
  assert.match(finding.evidence, /\/old-campaign \(2 hits/);
  const capped = analyzeLogs(log, { report: report(true) });
  assert.deepEqual(capped.googlebot.orphans, []);
});

test("Search Console pages with impressions that a full crawl never reached are orphans", async () => {
  const { buildKeywordRankAudit } = await import("../shared/keyword-rank-audit.js");
  const report = (crawlLimitHit) => ({
    url: "https://shop.example/",
    summary: { crawlLimitHit },
    pages: [{ url: "https://shop.example/", rendered: { title: "Shop", h1s: ["Shop"], bodyText: "Tools." } }]
  });
  const rows = [
    { query: "pull saw guide", pageUrl: "https://shop.example/guides/pull-saw", impressions: 120, clicks: 4 }
  ];
  const full = buildKeywordRankAudit(report(false), rows);
  const orphan = full.repairOpportunities.find(
    (item) => item.title === "Pages that get search traffic have no internal links"
  );
  assert.match(orphan.proof, /guides\/pull-saw \(120 impressions/);
  const capped = buildKeywordRankAudit(report(true), rows);
  assert.ok(!capped.repairOpportunities.some((item) => item.title.startsWith("Pages that get search traffic")));
  assert.ok(
    capped.repairOpportunities.some((item) => item.title === "Keyword landing pages were not crawled in this proof run")
  );
});
