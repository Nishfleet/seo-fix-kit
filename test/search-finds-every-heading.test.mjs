import assert from "node:assert/strict";
import test from "node:test";
import { REPORT_TABS } from "../src/lib/report-tab-list.js";
import { INSIGHT_TOOLS } from "../src/lib/insight-tools.js";
import { jumpItems } from "../src/lib/jump-items.js";
import { filterJumpItems } from "../src/lib/shortcuts.js";
import { SOCIAL_LEADS_ENABLED } from "../shared/feature-switches.js";
import { headingsIn, signedInSources, tabStripsIn } from "./support/signed-in-headings.mjs";

const REPORT = "r1";
const account = {
  recentReports: [{ id: REPORT, url: "https://shop.example/", targetHost: "shop.example", score: 60, createdAt: 0 }],
  sites: [{ id: "s1", host: "shop.example", status: "verified" }]
};

const items = jumpItems({ account, clients: { unlocked: true, clients: [] }, look: true, onSignOut() {} });
const ids = (words) => filterJumpItems(items, words, items.length).map((item) => item.id);

const sources = signedInSources();

test("every tab and view the signed-in app lists is found by its name", () => {
  const listed = items.filter((item) => /^section-|^add-|^new-audit/.test(item.id));
  assert.ok(listed.length > 90, "the search lists the app's places");
  for (const item of listed) assert.ok(ids(item.label).includes(item.id), `${item.label} (${item.id})`);
  for (const label of Object.values(REPORT_TABS)) assert.ok(ids(label).length, label);
  for (const { label } of Object.values(INSIGHT_TOOLS)) assert.ok(ids(label).length, label);
});

test("every search result has its own id, and client work is listed only with the Agency Workspace", () => {
  const without = jumpItems({ account, clients: { unlocked: false }, look: true });
  for (const list of [items, without]) assert.equal(new Set(list.map((item) => item.id)).size, list.length);
  for (const words of ["add a client", "sender name", "report branding", "prospects", "proposal", "lead widget"])
    assert.deepEqual(filterJumpItems(without, words), [], words);
});

test("every Insights panel the report draws has a name in the tool list search reads", () => {
  const report = sources.get("src/pages/report/ReportView.jsx");
  const panels = report.slice(report.indexOf("const insightPanels = ["), report.indexOf("].filter(Boolean);"));
  const keys = [...panels.matchAll(/\bkey="([a-z-]+)"/g)].map((match) => match[1]);
  assert.ok(keys.length > 40);
  for (const key of keys) assert.ok(INSIGHT_TOOLS[key], `add "${key}" to src/lib/insight-tools.js`);
});

test("the words people type for a feature find it", () => {
  for (const [words, id] of [
    ["repair", "section-report-repair"],
    ["repair board", "section-report-repair"],
    ["pdf", "section-report-actions"],
    ["insights", "section-report-insights"],
    ["score history", "section-report-history"],
    ["download fix files", "section-report-actions"],
    ["gitlab", "section-developers-integrations"],
    ["gitlab", "section-report-repair"],
    ["autopilot", "section-report-repair"],
    ["2fa", "section-settings-security"],
    ["two factor", "section-settings-security"],
    ["two-factor authentication", "section-settings-security"],
    ["contact support", "help-contact"],
    ["search console", "section-developers-integrations"],
    ["white label", "section-branding"]
  ])
    assert.ok(ids(words).slice(0, 8).includes(id), `${words}: ${ids(words).slice(0, 8)}`);
  assert.deepEqual(ids("zzzz"), []);
});

test("Site connections names the site to pick when there are several, and fix packs opens its own tab", () => {
  const sites = ["one.example", "two.example"].map((host) => ({ host, status: "verified" }));
  const several = jumpItems({ account: { recentReports: [], sites }, look: true });
  for (const words of ["site connections", "server logs"])
    assert.deepEqual(
      filterJumpItems(several, words).map((item) => [item.hint, item.path]),
      sites.map(({ host }) => [host, `/beta/sites/${host}#connections`]),
      words
    );
  assert.equal(filterJumpItems(several, "fix packs")[0].path, "/beta/reports?tab=fixpacks");
});

test("with no report yet the report's features still come up, and lead to Reports", () => {
  const empty = jumpItems({ account: { recentReports: [], sites: [] }, look: true });
  for (const words of ["repair", "repair board", "insights", "pdf", "score history", "download fix files"]) {
    const [first] = filterJumpItems(empty, words);
    assert.equal(first?.path, "/beta/reports", words);
  }
});

/** @description The places that hold what each source file draws, by id or id prefix. A new file with a heading needs a line here
 * and its wording in src/lib/search-places.js. */
const HELD_BY = [
  [/components\/(TeammateInvite)/, ["section-settings-team"]],
  [/components\/TeaserShape|report\/TeaserReport/, ["section-report-unlock"]],
  [/components\/AuditStates/, ["section-", "new-audit"]],
  [/components\/TableExport|report\/TableExportMenu/, ["section-report"]],
  [/components\/look\/HelpMenuNew/, ["docs", "help-contact"]],
  [/beta\/AuditWidgetCard/, ["section-developers-widget"]],
  [/beta\/Ai(?!SearchHistory)|beta\/CodingAgent/, ["section-aiVisibility", "section-ai-"]],
  [
    /beta\/(AiSearchHistory|Analytics|BingWebmaster|GoogleData|HighLevel|Integrations|LargeCrawl|MicrosoftAds|OpenaiAds)/,
    ["section-developers-integrations", "section-site-connections"]
  ],
  [/beta\/(AuditForm|AuditRunNew|CrawlSettingsFields)/, ["new-audit"]],
  [/beta\/BetaApp/, ["section-developers", "section-leads", "section-report"]],
  [/beta\/(BulkSites|SitesPage|SitesNew|CrawlMap|SparkNotes)/, ["section-sites", "section-site", "add-site"]],
  [/beta\/(ClientReportRecipients|agency\/|AgencyPage)/, ["section-agency", "section-clients-", "add-client"]],
  [/beta\/(CustomerDashboard|ReportsListNew|MyFixes)/, ["section-reports", "section-overview"]],
  [/beta\/(DeveloperApiPanel|DeveloperShape|WebhookEvents)/, ["section-developers"]],
  [/beta\/(EmailUpdates|PushCard)/, ["section-settings-notifications"]],
  [/beta\/Home/, ["section-overview", "new-audit"]],
  [/beta\/IntegrationsCard/, ["section-developers-integrations"]],
  [/beta\/SocialLeads/, ["section-leads"]],
  [/beta\/SsoCard/, ["section-settings-team"]],
  [/billing\/(Security|Activity|RecoveryContact)/, ["section-settings-security"]],
  [/billing\/(Appearance|Regional)/, ["section-settings-general", "section-settings-appearance"]],
  [/billing\/(BillingExtras|PaymentHistory|PlanLifecycle)/, ["section-settings-billing"]],
  [/billing\/BillingPortal/, ["section-settings-", "section-billing"]],
  [/billing\/SearchTerm/, ["section-settings-privacy"]],
  [/billing\/Team/, ["section-settings-team"]],
  [
    /report\/(AgentDesk|AiCrawler|BigQuery|BotPurpose|CallRail|Channels|Clarity|DeployHooks|IntegrationsPanel|LogAnalysis|RealVisitor)/,
    ["section-site-connections", "section-insight-callrail"]
  ],
  [
    /report\/(AiFixes|Autopilot|Cms|EdgeFixes|FixKit|GitHub|GitLab|Golden|GuidedSteps|MetaTemplates|MoreCms|RepairOffer|ReportAssistant|TeamRepair|Uninstall|WordPress|IssueComments)/,
    ["section-report-repair", "section-report-problems", "section-report-actions"]
  ],
  [
    /report\/(AgencyKit|ClientReport|ScoreBadge|ShareTab)/,
    ["section-share-", "section-report-share", "section-branding"]
  ],
  [
    /report\/(Crawl|Segments|Extraction|Performance|PageChanges|PageTable)/,
    ["section-report-pages", "section-report-history"]
  ],
  [/report\/(ScoreHistory|HistoryPanels|TagHistory)/, ["section-report-history", "section-report-repair"]],
  [
    /report\/(ReportView|ReportOverview|FindingItems|FixedProblems|IgnoreIssue|ReportFilters|SavedViews)/,
    ["section-report-"]
  ],
  [
    /report\/(Research|AiOverviews|AiReadiness|Amazon|BingOrganic|Brand|Brief|Buying|CompetitorAds|CompetitorPlaybook|ConsentGap|ContentEditor|ContentInventory|ContentPolicy|ContentRefresh|ContentScore|CruxHistory|DataAssets|DoNotContact|DraftVersions|EngineRankings|FanOut|GbpEditor|GooglePosts|ImportedData|InsightsOverview|KeywordIdeas|KeywordTrends|KeywordVolume|LinkOpportunities|LinkOutreach|LinkProfile|LocalBaseline|LocalDepth|LocalRankGrid|LocalSeoPack|Locations|Migration|OutreachComposer|PaidAds|PostStack|PowerLinks|Proof|QualityAudit|RankDepth|RankImport|RankTracking|RankTrendChart|ReviewRequest|ReviewSources|ReviewThemes|SearchOpportunities|SerpInsights|StoreMarkup|TrackedKeywords|UpdateImpact|Vertical|VisualSearch)/,
    ["section-insight-", "section-report-insights"]
  ]
];

/** @description Screens that are not places to go: sign-in, failures, empty lists, confirmations, and the dashboard only the founder
 * opens. */
const NOT_PLACES = [
  /pages\/admin\/|LookGallery|LandingPage|SignIn(Sent)?\.jsx|SsoButtons/,
  /StartupGuard|ProblemBoundary|ProblemPage|PasskeyRequiredCard|TeamInviteCard|FirstReportTour/,
  /CommandMenu|lib\/(help-search|coach-marks|shortcuts|tablist-keys|use-tab-strips)\.js/,
  ...(SOCIAL_LEADS_ENABLED ? [] : [/SocialLeadsCard/])
];
const STATES = new Set([
  "Try again",
  "Settings",
  "Report unavailable",
  "Not one of your sites",
  "No sites yet",
  "No sites match",
  "No pages match",
  "No audit yet",
  "No fix packs yet",
  "No reports match",
  "No reports match in the reports shown",
  "No clients yet",
  "No clients match",
  "Every client is archived",
  "No prospects match",
  "No prospects yet",
  "No proposals yet",
  "Every engine named you in every answer to these questions",
  "Delete your account",
  "Looks like an online shop",
  "Looks like a forum",
  "Looks like a directory",
  "Asking the AI engine",
  "Done",
  "Saving",
  "Adding",
  "Sending",
  "Checking",
  "Connect",
  "Upgrading",
  "Opening checkout",
  "Resuming",
  "Creating",
  "Creating link",
  "Turning on",
  "Applying",
  "Auditing",
  "Starting",
  "Looking up",
  "Writing",
  "Undoing",
  "Publishing",
  "Writing posts",
  "Posting",
  "Thinking",
  "Scanning",
  "Reading your CMS",
  "Checking your CMS",
  "Matching the pages",
  "Sending to Shopify",
  "Opening Google",
  "Opening HighLevel",
  "Opening Microsoft",
  "Opening pull request",
  "Checking with",
  "Checking with Bing",
  "Checking with OpenAI",
  "Checking their site",
  "Site limit reached",
  "Approve"
]);

const pages = () => [...sources].filter(([file]) => !NOT_PLACES.some((pattern) => pattern.test(file)));

const holders = (file) => HELD_BY.filter(([pattern]) => pattern.test(file)).flatMap(([, places]) => places);

const held = (file, name) =>
  ids(name).some((id) => holders(file).some((prefix) => id.startsWith(prefix) || id === `tab-${prefix}`));

test("every heading, panel title and main action is found by its words, on the page that holds it", () => {
  const missing = [];
  for (const [file, source] of pages())
    for (const heading of headingsIn(source))
      for (const name of heading.names)
        if (!STATES.has(name) && !held(file, name)) missing.push(`${file}:${heading.line} ${heading.kind}: ${name}`);
  assert.deepEqual(missing, [], "add the wording to src/lib/search-places.js");
});

test("every title a list hands to the page is found by its words", () => {
  const missing = [];
  for (const [file, source] of pages())
    for (const [, name] of source.matchAll(/\b(?:title|heading): "([^"{]+)"/g))
      if (!STATES.has(name) && !ids(name).length) missing.push(`${file}: ${name}`);
  assert.deepEqual(missing, [], "add the wording to src/lib/search-places.js");
});

/** @description How many headings in each file take their words from data alone, so their wording cannot be read here. */
const FROM_DATA = {
  "src/components/AppShell.jsx": 1,
  "src/components/AppStates.jsx": 1,
  "src/components/AuditStates.jsx": 6,
  "src/components/SidePanel.jsx": 1,
  "src/components/TableExport.jsx": 1,
  "src/components/look/Look.jsx": 3,
  "src/components/look/ScoreChart.jsx": 1,
  "src/pages/beta/AiPromptDemand.jsx": 1,
  "src/pages/beta/AiSearchHistoryCard.jsx": 1,
  "src/pages/beta/AiVisibilityDepth.jsx": 2,
  "src/pages/beta/AiVisibilityPage.jsx": 10,
  "src/pages/beta/AnalyticsSourceCard.jsx": 1,
  "src/pages/beta/AuditForm.jsx": 1,
  "src/pages/beta/AuditRunNew.jsx": 1,
  "src/pages/beta/CustomerDashboard.jsx": 1,
  "src/pages/beta/DeveloperApiPanel.jsx": 1,
  "src/pages/beta/GoogleDataCard.jsx": 2,
  "src/pages/beta/HomeNew.jsx": 1,
  "src/pages/beta/LargeCrawlCard.jsx": 2,
  "src/pages/beta/SiteConnections.jsx": 2,
  "src/pages/beta/SitesPage.jsx": 3,
  "src/pages/beta/agency/ClientPanel.jsx": 3,
  "src/pages/beta/agency/PageChrome.jsx": 1,
  "src/pages/beta/agency/Proposals.jsx": 1,
  "src/pages/beta/agency/Widget.jsx": 1,
  "src/pages/billing/BillingPortal.jsx": 1,
  "src/pages/billing/SettingsHint.jsx": 1,
  "src/pages/report/AgencyKitPanel.jsx": 1,
  "src/pages/report/AgentDeskPanel.jsx": 1,
  "src/pages/report/AiCrawlerPanel.jsx": 1,
  "src/pages/report/AiOverviewsPanel.jsx": 2,
  "src/pages/report/AiReadinessPanels.jsx": 5,
  "src/pages/report/AmazonSearchPanel.jsx": 1,
  "src/pages/report/BingOrganicPanel.jsx": 1,
  "src/pages/report/ChannelsPanel.jsx": 1,
  "src/pages/report/CompetitorAdsPanel.jsx": 3,
  "src/pages/report/ConsentGapPanel.jsx": 1,
  "src/pages/report/ContentScorePanel.jsx": 1,
  "src/pages/report/EngineRankings.jsx": 2,
  "src/pages/report/FanOutPanel.jsx": 1,
  "src/pages/report/FindingItems.jsx": 3,
  "src/pages/report/GooglePosts.jsx": 1,
  "src/pages/report/ImportedDataPanels.jsx": 6,
  "src/pages/report/InsightsOverviewNew.jsx": 1,
  "src/pages/report/IssueTable.jsx": 1,
  "src/pages/report/KeywordIdeasPanel.jsx": 1,
  "src/pages/report/KeywordVolumePanel.jsx": 1,
  "src/pages/report/LinkProfilePanel.jsx": 4,
  "src/pages/report/LocalDepthPanel.jsx": 3,
  "src/pages/report/LocalRankGridPanel.jsx": 1,
  "src/pages/report/LocalSeoPackPanel.jsx": 1,
  "src/pages/report/MoreCmsConnect.jsx": 2,
  "src/pages/report/PaidAdsPanel.jsx": 5,
  "src/pages/report/ProofPanel.jsx": 4,
  "src/pages/report/RankTrackingPanel.jsx": 1,
  "src/pages/report/RepairOfferPanels.jsx": 3,
  "src/pages/report/ReportFilters.jsx": 1,
  "src/pages/report/ReportMenu.jsx": 1,
  "src/pages/report/ReportOverview.jsx": 1,
  "src/pages/report/ReportView.jsx": 3,
  "src/pages/report/ResearchPanel.jsx": 3,
  "src/pages/report/ScoreHistory.jsx": 1,
  "src/pages/report/ScoreRing.jsx": 2,
  "src/pages/report/SearchOpportunitiesPanel.jsx": 10,
  "src/pages/report/SerpInsightsPanel.jsx": 2,
  "src/pages/report/ShareTabNew.jsx": 1,
  "src/pages/report/StoreMarkupPanel.jsx": 4,
  "src/pages/report/TableExportMenu.jsx": 1,
  "src/pages/report/TeamRepairBoard.jsx": 2,
  "src/pages/report/TeaserReport.jsx": 2,
  "src/pages/report/UpdateImpactPanel.jsx": 1,
  "src/pages/report/VerticalPanel.jsx": 2,
  "src/pages/report/VisualSearchPanel.jsx": 1
};

/** @description How many tab strips each file draws; each strip's tabs come from a list search reads or names. */
const TAB_STRIPS = {
  "src/pages/beta/AgencyPage.jsx": 1,
  "src/pages/beta/AiVisibilityPage.jsx": 2,
  "src/pages/beta/DeveloperApiPanel.jsx": 1,
  "src/pages/beta/ReportsListNew.jsx": 1,
  "src/pages/beta/SitesPage.jsx": 1,
  "src/pages/billing/BillingPortal.jsx": 1,
  "src/pages/report/DeployHooksPanel.jsx": 1,
  "src/pages/report/ReportView.jsx": 1
};

function grown(limits, count) {
  return pages().flatMap(([file, source]) => {
    const found = count(source);
    return found > (limits[file] || 0) ? [`${file}: ${found}, was ${limits[file] || 0}`] : [];
  });
}

test("a new heading worded by data is checked against search before it is counted here", () => {
  const more = grown(FROM_DATA, (source) => headingsIn(source).filter((heading) => !heading.names.length).length);
  assert.deepEqual(more, [], "make its wording findable in src/lib/search-places.js, then raise the count");
});

test("a new tab strip has its tabs in search before it is counted here", () => {
  assert.deepEqual(grown(TAB_STRIPS, tabStripsIn), [], "list its tabs in search, then raise the count");
});
