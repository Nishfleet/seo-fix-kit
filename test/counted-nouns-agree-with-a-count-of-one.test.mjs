import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { forCount } from "../shared/for-count.js";
import { unwordedCounts } from "./support/unworded-counts.mjs";

const SERVER_WRITTEN_PANEL_TEXT = [
  "consent-gap",
  "google-ads-audit",
  "growth-opportunities",
  "keyword-rank-audit",
  "paid-ads",
  "search-data",
  "search-opportunities",
  "traffic-alerts"
].map((name) => `shared/${name}.js`);

const NOT_A_COUNT_AND_NOUN = {
  "src/components/WorkspaceSwitcher.jsx": ["data.blockedWorkspace allows"],
  "src/lib/labels.js": ["name turns"],
  "src/pages/beta/AiChatgptVerdicts.jsx": ["… others"],
  "src/pages/beta/AiPromptSegments.jsx": ["kind questions"],
  "src/pages/beta/AiVisibilityDepth.jsx": ["… questions", "times(claim.ai.ownOnly) cites"],
  "src/pages/beta/AiVisibilityPage.jsx": ["PROVIDER_LABELS[key] || key competitors"],
  "src/pages/beta/BingWebmasterCard.jsx": ['savedSites.length === 1 ? "this site" : "these sites" pulls'],
  "src/pages/beta/SignInSent.jsx": ['returningToReport ? " The link opens this report." : "" works'],
  "src/pages/beta/SocialLeadsCard.jsx": ["status leads"],
  "src/pages/beta/SsoCard.jsx": ["data.domain signs"],
  "src/pages/beta/agency/ClientPanel.jsx": [
    "shortDate(client.awaitingApproval.since || client.lastAuditAt) waits",
    "formatDay(client.awaitingApproval.since || client.lastAuditAt) waits"
  ],
  "src/pages/report/BingOrganicPanel.jsx": ["… results"],
  "src/pages/report/CompetitorAdsPanel.jsx": ["label shares"],
  "src/pages/report/ContentRefreshPanel.jsx": ["… clicks"],
  "src/pages/report/EngineRankings.jsx": ["label results", "label rankings"],
  "src/pages/report/GbpEditor.jsx": ["DAY_LABELS[day] closes"],
  "src/pages/report/ImportedDataPanels.jsx": ["summary.bestCompetitorHost scores", "platformNames checks"],
  "src/pages/report/PageChangesList.jsx": ['changes.criticalCount === 1 ? "" : "s" pages'],
  "src/pages/report/RankTrackingPanel.jsx": ["tracking.domain ranks"],
  "src/pages/report/ReportOverview.jsx": ["target fixes"],
  "src/pages/report/ResearchPanel.jsx": ["research.target ranks", "research.app ranks"],
  "src/pages/report/ReviewSources.jsx": ["REVIEW_SOURCES[row.source] reviews"],
  "src/pages/report/SerpInsightsPanel.jsx": ["serp.keywords results"],
  "src/pages/report/TeaserReport.jsx": ["target fixes"],
  "src/pages/report/VerticalPanel.jsx": ["audit.images.rights rights"],
  "shared/growth-opportunities.js": ["pathLabel(leaky.url) fits"],
  "shared/paid-ads.js": ['listed(signals.googleAdsIds) || "tag" loads'],
  "shared/search-opportunities.js": ['report.vanishedPages.length === 1 ? "page" : "pages" impressions']
};

const NEVER_ONE = {
  "src/pages/beta/AiChatgptVerdicts.jsx": ["rows.length questions"],
  "src/pages/beta/AiVisibilityPage.jsx": ["times times", "chosen.size questions"],
  "src/pages/beta/AuditForm.jsx": ["size points", "Number(gridSize) ** 2 searches"],
  "src/pages/beta/HomeNew.jsx": ["progress.length sites"],
  "src/pages/report/ContentInventoryPanel.jsx": ["inventory.pagesPerMonth pages"],
  "src/pages/report/RankDepthPanel.jsx": ["data.plan.addonDaily keywords"],
  "src/pages/report/ReportView.jsx": ["maxPages pages", "morePages pages"],
  "src/pages/report/ScoreGain.jsx": ["fix.sameIssueCount pages"]
};

const inApp = (dir) =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return /^src\/pages\/(admin|home)$/.test(path) ? [] : inApp(path);
    return /\.jsx?$/.test(entry.name) ? [path] : [];
  });

test("a count of exactly one takes the singular wording, as a number or a numeric string", () => {
  assert.equal(forCount(1, "click", "clicks"), "click");
  assert.equal(forCount("1", "click", "clicks"), "click");
  for (const other of [0, 2, -1, 1.5, "1,000", undefined]) assert.equal(forCount(other, "click", "clicks"), "clicks");
});

test("no app or report panel text writes a plural noun after a count that can be one", () => {
  const unworded = [...inApp("src"), ...SERVER_WRITTEN_PANEL_TEXT].flatMap((path) =>
    unwordedCounts(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"))
      .map((pair) => (pair.length > 70 ? `… ${pair.split(" ").at(-1)}` : pair))
      .filter((pair) => !NOT_A_COUNT_AND_NOUN[path]?.includes(pair) && !NEVER_ONE[path]?.includes(pair))
      .map((pair) => `${path}: ${pair}`)
  );
  assert.deepEqual(unworded, [], "word each of these with forCount from shared/for-count.js");
});

test("the scan reads counts written in templates, page text and string joins", () => {
  assert.deepEqual(unwordedCounts("const a = `${row.clicks} organic clicks`;"), ["row.clicks clicks"]);
  assert.deepEqual(unwordedCounts("const a = <p>{formatCount(total)} <b>x</b> {rows.length} pages</p>;"), [
    "rows.length pages"
  ]);
  assert.deepEqual(unwordedCounts("const a = <p><strong>{total}</strong> searches a month</p>;"), ["total searches"]);
  assert.deepEqual(unwordedCounts('const a = days + " days";'), ["days days"]);
  assert.deepEqual(unwordedCounts('const a = forCount(n, "1 page", `${n} pages`);'), []);
  assert.deepEqual(unwordedCounts('const a = n === 1 ? "1 page" : `${n} pages`;'), []);
});
