import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { forCount } from "../shared/for-count.js";
import { ruleIdFor } from "../shared/rule-ids.js";
import { teammatePasskeyMessage } from "../worker/lib/account-emails.js";
import { buildAutopilotEmail } from "../worker/lib/autopilot-emails.js";
import { unwordedCounts } from "./support/unworded-counts.mjs";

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
  "shared/search-opportunities.js": ['report.vanishedPages.length === 1 ? "page" : "pages" impressions'],
  "shared/agent-readiness.js": ['kinds.join(", ") forms', "version agents", "… pages"],
  "shared/ai-access-policy.js": ["engine sends"],
  "shared/ai-answer-readiness.js": [
    'facts.count === 1 ? "makes" : "make" claims',
    "first.label impressions",
    'trust.noSources.length === 1 ? "cites" : "cite" numbers',
    "offer.pages[0].label prices"
  ],
  "shared/ai-question-mix.js": ["name alternatives", "rival alternatives"],
  "shared/ai-visibility-depth.js": [
    "brand.name pages",
    'page ? page.title || page.url : "your page" others',
    'thread.forum || "Forum" answers'
  ],
  "shared/ai-visibility-local.js": ["area people"],
  "shared/ai-visibility.js": ["… cites", "brand answers", "site.brand.host ranks"],
  "shared/audit/page-facts.browser.js": ["describe(node).slice(0, 80) hides"],
  "shared/audit/page-helpers.js": ["formatBytes(opportunity.savingsBytes) savings"],
  "shared/audit/report-sections.js": ["finding.fix settings"],
  "shared/audit/rules/crawler-access.js": ["declaredAs blocks"],
  "shared/audit/rules/page-rendering.js": ["code appears"],
  "shared/axe-rules.js": ["rule.id violations"],
  "shared/backlink-audit.js": ["row.sourceUrl links"],
  "shared/brand-name-risk.js": ["why names"],
  "shared/buying-psychology.js": ["path offers", "path testimonials", "path prices", "path mentions"],
  "shared/client-locale.js": ['pages === 1 ? "page" : "pages" points'],
  "shared/competitor-playbook.js": ["topic alternatives"],
  "shared/consent-audit.js": ["pageUrl offers", "pageUrl loads", "pageUrl reports"],
  "shared/content-policy.js": ["position flags"],
  "shared/coverage-rules.js": [
    "… loads",
    'homeIsRoot ? "The homepage" : label(home) loads',
    'missing.length === 1 ? "s" : "" analytics'
  ],
  "shared/crawl-intelligence.js": ['checks.cannibalizationGroups.length === 1 ? "" : "s" pages'],
  "shared/crawl-settings.js": ["name patterns"],
  "shared/custom-extraction.js": ["position flags"],
  "shared/data-assets.js": ["topic statistics", "topic benchmarks", "siteName events"],
  "shared/email-layout.js": ["dirAttribute xmlns"],
  "shared/fix-apply/controls.js": ["why works"],
  "shared/fix-apply/repo-templates.js": ["path builds", "path adds", "path sets"],
  "shared/fix-apply/wordpress.js": ['HAND_EDIT_SEO_PLUGINS[target.seoPlugin || ""] prints'],
  "shared/google-listing-rules.js": ["name averages"],
  "shared/link-opportunities.js": ['prompts === 1 ? "" : "s" buyers'],
  "shared/link-outreach.js": ["broken.from || `on ${prospect}` links"],
  "shared/list-page-owner.js": ["page.writer writes"],
  "shared/local-depth.js": ["… reviews", "name hides", "name serves"],
  "shared/local-offers.js": ["… converts"],
  "shared/local-seo-audit.js": [
    "match.pageUrl links",
    'markupMismatches.length === 1 ? " carries" : "s carry" disagrees',
    'mismatched.length === 1 ? "" : "s" fields'
  ],
  "shared/local-seo-pack.js": ['plural(shared.length, "site") list'],
  "shared/media-app-rules.js": ["domain exists"],
  "shared/nav-rules.js": ["path exists"],
  "shared/playbook-files.js": [
    "topic.toLowerCase() alternatives",
    "pick.head alternatives",
    'NEEDS("their URL") mentions',
    'NEEDS("their URL") returns',
    "target.url covers"
  ],
  "shared/quality-audit.js": [
    "qualityRatio.noImpressions impressions",
    'plural(noindexedShown.length, "noindexed page") impressions'
  ],
  "shared/quality-depth.js": ["listed(proofPages.map((item) => item.path)) testimonials"],
  "shared/redirect-paths.js": ["hops.at(-1)?.to || finalUrl redirects"],
  "shared/schema-vocab-rules.js": ["on expects"],
  "shared/site-audit-rules.js": ['legacy.join(" and ") stops', "url answers"],
  "shared/site-signal-rules.js": ["code points", "pathOf(probe.amp) returns", "pathOf(probe.amp) points"],
  "shared/speed-rules.js": ["url returns"],
  "shared/store-markup.js": ['withReviews.length === 1 ? "shows" : "show" reviews'],
  "shared/trial-timeline.js": ["plan continues"],
  "shared/url-safety.js": ["nextStatus.url redirects"],
  "shared/vertical-rules.js": ['plural(incomplete.length, "entry", "entries") news', "name clicks"],
  "worker/lib/audit-emails.js": ["count problems"],
  "worker/lib/lifecycle-emails.js": ["host fixes", "name resumes", "name turns", "name renews", "plan renews"],
  "worker/lib/rank-drop-email.js": ["total changes"],
  "worker/lib/recovery-emails.js": ["ownerEmail wants", "oldEmail signs"],
  "worker/lib/ai-visibility-alerts.js": ["sourceLabel(row.source) cites"],
  "worker/lib/outreach-mail.js": ["domain accepts"],
  "worker/lib/review-watch.js": ["escapeHtml(reviewSourceName(reviews[0]?.source)) reviews"],
  "worker/lib/slack.js": ["site scores"],
  "worker/lib/won-link-watch.js": ["site links"]
};

const NEVER_ONE = {
  "src/pages/beta/AiChatgptVerdicts.jsx": ["rows.length questions"],
  "src/pages/beta/AiVisibilityPage.jsx": ["times times", "chosen.size questions"],
  "src/pages/beta/AuditForm.jsx": ["size points", "Number(gridSize) ** 2 searches"],
  "src/pages/beta/HomeNew.jsx": ["progress.length sites"],
  "src/pages/report/ContentInventoryPanel.jsx": ["inventory.pagesPerMonth pages"],
  "src/pages/report/RankDepthPanel.jsx": ["data.plan.addonDaily keywords"],
  "src/pages/report/ReportView.jsx": ["maxPages pages", "morePages pages"],
  "src/pages/report/ScoreGain.jsx": ["fix.sameIssueCount pages"],
  "shared/ai-access-policy.js": ["crawls crawls", "ratio crawls"],
  "shared/ai-answer-readiness.js": ["Math.round(AEO_LIMITS.staleArticleDays / 365) years"],
  "shared/fix-apply/ops.js": ["FIELD_LIMITS[key] characters"],
  "shared/keyword-table.js": ["cap keywords"],
  "shared/post-stack.js": ["channel.maxChars characters"],
  "shared/zip.js": ["dataBytes bytes", "archiveBytes bytes"],
  "worker/lib/account-emails.js": [
    "expiresMinutes minutes",
    "options.expiresMinutes minutes",
    "cancelHours hours",
    "minutes minutes"
  ],
  "worker/lib/performance.js": ["entry.requests requests", "own.views views"],
  "worker/lib/recovery-emails.js": ["days days", "minutes minutes"],
  "worker/lib/silent-crawlers.js": ["row.dailyBefore visits"],
  "worker/lib/slack.js": ["row.daily_before visits"],
  "worker/lib/uptime.js": ["days days"]
};

const inApp = (dir) =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return /^src\/pages\/(admin|home)$/.test(path) ? [] : inApp(path);
    return /\.jsx?$/.test(entry.name) ? [path] : [];
  });

const PUBLIC_OR_OPERATOR_TEXT =
  /^shared\/(help-articles\.js|fulfillment\.js|support-metrics\.js|free-tools\/|public-check\/)/;

const CUSTOMER_MESSAGES = [
  ...readdirSync(new URL("../worker/lib", import.meta.url))
    .filter((name) => /-emails?\.js$/.test(name))
    .map((name) => `worker/lib/${name}`),
  ...[
    "account-deletion",
    "account-recovery",
    "ai-visibility-alerts",
    "alert-delivery",
    "client-reports",
    "email-change",
    "outreach-mail",
    "performance",
    "review-watch",
    "silent-crawlers",
    "slack",
    "uptime",
    "won-link-watch"
  ].map((name) => `worker/lib/${name}.js`),
  "worker/routes/audit-widget.js"
];

const sharedModules = (dir = "shared") =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (PUBLIC_OR_OPERATOR_TEXT.test(entry.isDirectory() ? `${path}/` : path)) return [];
    if (entry.isDirectory()) return sharedModules(path);
    return entry.name.endsWith(".js") ? [path] : [];
  });

test("a count of exactly one takes the singular wording, as a number or a numeric string", () => {
  assert.equal(forCount(1, "click", "clicks"), "click");
  assert.equal(forCount("1", "click", "clicks"), "click");
  for (const other of [0, 2, -1, 1.5, "1,000", undefined]) assert.equal(forCount(other, "click", "clicks"), "clicks");
});

test("no app, finding or customer message text writes a plural noun after a count that can be one", () => {
  const unworded = [...inApp("src"), ...sharedModules(), ...CUSTOMER_MESSAGES].flatMap((path) =>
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
  assert.deepEqual(unwordedCounts('const a = `${plural(n, "page")} have no H1`;'), ['plural(n, "page") have']);
  assert.deepEqual(unwordedCounts('const a = forCount(n, "1 page", `${n} pages`);'), []);
  assert.deepEqual(unwordedCounts('const a = n === 1 ? "1 page" : `${n} pages`;'), []);
});

test("a finding worded for a count of one keeps the rule of its many-count wording", () => {
  for (const [many, one] of [
    ["Your Google rating is 4.2 from 12 reviews", "Your Google rating is 4.2 from 1 review"],
    ["Your profile lists 25 service areas", "Your profile lists 1 service area"],
    [
      "Your site's authority is 8 points below the businesses you compete with",
      "Your site's authority is 1 point below the businesses you compete with"
    ],
    ["Lighthouse Agentic Browsing: 1/3 checks pass", "Lighthouse Agentic Browsing: 0/1 check passes"]
  ]) {
    assert.ok(ruleIdFor(many), many);
    assert.equal(ruleIdFor(one), ruleIdFor(many), one);
  }
});

test("emails and findings word a count of one as one", () => {
  const passkey = teammatePasskeyMessage({ teammate: "a@b.test", name: "Laptop", added: true, heldHours: 1 });
  assert.match(passkey.text, /in 1 hour, or/);
  const autopilot = buildAutopilotEmail(
    { site: "b.test", applied: 1, kept: 0, rolledBack: 1, detail: {}, reportUrl: "https://b.test/r" },
    { unsubscribeUrl: "https://b.test/u" }
  );
  assert.equal(autopilot.subject, "Autopilot kept 0 of 1 fix on b.test");
});
