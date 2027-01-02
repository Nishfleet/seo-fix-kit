import { reportServedError } from "../../../shared/served-error.js";
import {
  Activity,
  createContext,
  Fragment,
  lazy,
  memo,
  startTransition,
  Suspense,
  use,
  useContext,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";
import { BreadcrumbSlot } from "../../lib/breadcrumb-slot.js";
import { focusArrival, focusInPlace, handBackToRow } from "../../lib/focus-in-place.js";
import { reveal } from "../../lib/reveal.js";
import { keepPlaced } from "../../lib/keep-placed.js";
import { useFocusRequest } from "../../lib/use-focus-result.js";
import { useArrivalHeading } from "../../lib/use-arrival-heading.js";
import { checkoutReturnNotice } from "../../lib/labels.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useLocation, useLocationSelector, useNavigate } from "../../lib/router-hooks.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { reportFixPrompt } from "../../../shared/ai-fix-prompt.js";
import { CRAWL_DEPTH_TIERS, DEFAULT_CRAWL_PAGES } from "../../../shared/crawl-depth.js";
import { languageDirection, translateReport } from "../../../shared/report-language.js";
import { useUrlFilters } from "../../lib/use-url-filters.js";
import { SavedViews } from "./SavedViews.jsx";
import { issuePatternKey, problemPoints } from "../../../shared/fix-patterns.js";
import { fixFirst, issueArea, openFindings, problemGroups } from "../../../shared/fix-order.js";
import { reportExportFilename } from "../../../shared/table-csv.js";
import {
  ISSUE_CATEGORIES,
  ISSUE_GROUPS,
  ISSUE_SORTS,
  affectedUrls,
  issueCategory,
  issueInArea,
  issueRows,
  visibleIssueList
} from "../../../shared/issue-list.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { findingAnchor, formatCount, hostKey, safeHostnameLabel, viewMetaLine } from "../../lib/format.js";
import { summarizePages } from "../../lib/page-scoring.js";
import { fetchBrief, fixKitDownloadUrl } from "../../lib/requests.js";
import { ClientReportPanel } from "./ClientReportPanel.jsx";
import { CrawlInventoryPanel, RenderedCrawlScalePanel, CrawlIntelligencePanel } from "./CrawlPanels.jsx";
import { FindingItem, PageProof, ProblemBody, ProblemRow } from "./FindingItems.jsx";
import { PageSummaryTable } from "./PageTable.jsx";
import { SidePanel } from "../../components/SidePanel.jsx";
import { dismissSidePanel } from "../../lib/side-panel-dismiss.js";
import { REPORT_TABS } from "../../lib/report-tab-list.js";
import { publishReportTabs } from "../../lib/report-tabs.js";
import { DeltaIssueColumn, ReportDeltaPanel, RemediationBriefPanel } from "./HistoryPanels.jsx";
import { ReportLanguagePicker } from "./ReportLanguagePicker.jsx";
import {
  CompetitorBenchmarkPanel,
  BacklinkAuditPanel,
  LocalSeoAuditPanel,
  KeywordRankAuditPanel,
  SearchPerformancePanel,
  PlatformSeoAuditPanel
} from "./ImportedDataPanels.jsx";
import { PerformancePanel, ResourceWaterfallPanel } from "./PerformancePanels.jsx";
import { FixKitCodeHosts, FixKitDownload } from "./FixKitPanel.jsx";
import { LoadError } from "../../components/AppStates.jsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { awaitingFirstAnswer } from "../../lib/queries.js";
import { clientToolsQuery, fixKitQuery } from "./report-view-queries.js";
import { insightPanelCode, insightsDrawn, prefetchReportViewsWhenIdle } from "./report-view-prefetch.js";
import { lazyPanel } from "./panel-code.js";
import { FixRequestStatusPanel, RepairProposalPanel, FixQuotePanel } from "./RepairOfferPanels.jsx";
import { ScoreBadgePanel } from "./ScoreBadgePanel.jsx";
import { ScoreRing, ServedErrorNotice } from "./ScoreRing.jsx";
import { ReportMenu } from "./ReportMenu.jsx";
import "./report-ledger.css";
import "./report-new-look.css";
import "./report-round4.css";
import { TeamRepairBoard } from "./TeamRepairBoard.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { longDate, shortDate } from "../../lib/look-date.js";
import { ReportOverview } from "./ReportOverview.jsx";
import { rememberOpenedOffer, rememberReportShape, reportHeightsKey } from "../../lib/report-shape.js";
import { useRememberedHeight } from "../../lib/remembered-height.js";
import { useSelectedTabVisible } from "../../lib/use-selected-tab-visible.js";
import { FixedProblems } from "./FixedProblems.jsx";
import { groupByProblem as groupFixedByProblem } from "../../../shared/delta-problems.js";
import { CrawlMap } from "../beta/CrawlMap.jsx";
import { Card, EmptyState, FilterPill, NoMatches } from "../../components/look/Look.jsx";
import EmptyArt from "../../components/look/EmptyArt.jsx";
import { HostName } from "../../components/look/HostName.jsx";
import { PillMenu } from "./ReportFilters.jsx";
import { ScoreHistory } from "./ScoreHistory.jsx";
import { IssueTable } from "./IssueTable.jsx";
import { crawlMapSections, pagesOf, sectionSquares } from "../../lib/crawl-map.js";
import ShareTabNew from "./ShareTabNew.jsx";
import { InsightsViewShape } from "../../components/AuditStates.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

/** @param {{ reportId: string }} props */
function ShareViewActions({ reportId }) {
  const tools = useQuery(clientToolsQuery(reportId));
  const newest = tools.data?.shares?.[0];
  const linked = Boolean(newest);
  useEffect(() => {
    if (tools.isSuccess) rememberReportShape(reportId, { shareLink: linked });
  }, [reportId, tools.isSuccess, linked]);
  return (
    <div className="rr5-view-actions" data-loading={tools.isPending || undefined}>
      <DownloadLink className="app-button-secondary" href={`/api/reports/${reportId}/client.pdf`}>
        Download PDF
      </DownloadLink>
      {newest && <CopyButton className="app-button-secondary" label="Copy client link" value={newest.shareUrl} />}
    </div>
  );
}

/** @param {string} url */
function reportHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** @description The new look's block above the tabs that says how a payment or a free unlock stands, remembered at the
 * height it draws so its placeholder can hold that room. The old look draws its children bare.
 * @param {{ reportId: string, newLook: boolean, children: import("react").ReactNode }} props */
function PaymentStrip({ reportId, newLook, children }) {
  const ref = useRememberedHeight(reportHeightsKey(reportId), "strip");
  return newLook ? <div ref={ref}>{children}</div> : <>{children}</>;
}

const ANCHOR_TABS = { "fix-pack": "problems", "client-summary": "share" };

/** @param {string} hash the address's hash without its # @returns {string} the tab or view that holds an in-panel
 *   anchor: #fix-pack, #client-summary, or one Insights tool's own #insight-<key>; "" for any other hash */
const anchorView = (hash) => ANCHOR_TABS[hash] || (hash.startsWith("insight-") ? "insights" : "");

/** @description waits for an in-panel anchor such as #client-summary to render, since its panel loads lazily, then
 *   brings it to the top and moves focus to it; returns a cleanup that stops waiting @param {string} id */
function revealAnchor(id) {
  let done = false;
  const show = () => {
    const target = document.getElementById(id);
    if (done || !target || !target.getClientRects().length) return;
    done = true;
    watcher.disconnect();
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    focusInPlace(target, { block: "start" });
  };
  const watcher = new MutationObserver(show);
  watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  const stop = window.setTimeout(() => watcher.disconnect(), 10000);
  show();
  return () => {
    done = true;
    watcher.disconnect();
    window.clearTimeout(stop);
  };
}

const LIST_EXPORT_NAMES = {
  csv: "Download this list (CSV)",
  excel: "Download this list (Excel)",
  sheets: "Copy this list for Sheets"
};

const FirstReportTour = lazy(() => import("./FirstReportTour.jsx"));

const loadCmsFixPanel = () => import("./CmsFixPanel.jsx");
const CmsFixPanel = lazy(loadCmsFixPanel);
const AgencyKitPanel = lazy(() => import("./AgencyKitPanel.jsx"));
const loadReportAssistant = () => import("./ReportAssistant.jsx");
const ReportAssistant = lazy(loadReportAssistant);
const ReportConnections = lazy(() => import("./ReportConnections.jsx"));
const CallRailProofPanel = lazyPanel(() =>
  import("./CallRailPanel.jsx").then((module) => ({ default: module.CallRailProofPanel }))
);
const KeywordVolumePanel = lazyPanel(() => import("./KeywordVolumePanel.jsx"));
const KeywordIdeasPanel = lazyPanel(() => import("./KeywordIdeasPanel.jsx"));
const PaidAdsPanel = lazyPanel(() => import("./PaidAdsPanel.jsx"));
const StoreMarkupPanel = lazyPanel(() => import("./StoreMarkupPanel.jsx"));
const AmazonSearchPanel = lazyPanel(() => import("./AmazonSearchPanel.jsx"));
const VerticalPanel = lazyPanel(() => import("./VerticalPanel.jsx"));
const VisualSearchPanel = lazyPanel(() => import("./VisualSearchPanel.jsx"));
const ProofPanel = lazyPanel(() => import("./ProofPanel.jsx"));
const ConsentGapPanel = lazyPanel(() => import("./ConsentGapPanel.jsx"));
const LinkProfilePanel = lazyPanel(() => import("./LinkProfilePanel.jsx"));
const ResearchPanel = lazyPanel(() => import("./ResearchPanel.jsx"));
const BingOrganicPanel = lazyPanel(() => import("./BingOrganicPanel.jsx"));
const SearchOpportunitiesPanel = lazyPanel(() => import("./SearchOpportunitiesPanel.jsx"));
const RankTrackingPanel = lazyPanel(() => import("./RankTrackingPanel.jsx"));
const RankDepthPanel = lazyPanel(() => import("./RankDepthPanel.jsx"));
const KeywordTrendsPanel = lazyPanel(() => import("./KeywordTrendsPanel.jsx"));
const CompetitorPlaybookPanel = lazyPanel(() => import("./CompetitorPlaybookPanel.jsx"));
const ContentScorePanel = lazyPanel(() => import("./ContentScorePanel.jsx"));
const ContentInventoryPanel = lazyPanel(() => import("./ContentInventoryPanel.jsx"));
const MigrationPanel = lazyPanel(() => import("./MigrationPanel.jsx"));
const AiOverviewsPanel = lazyPanel(() => import("./AiOverviewsPanel.jsx"));
const LocalRankGridPanel = lazyPanel(() => import("./LocalRankGridPanel.jsx"));
const LocalDepthPanel = lazyPanel(() => import("./LocalDepthPanel.jsx"));
const ReviewRequestPanel = lazyPanel(() => import("./ReviewRequestPanel.jsx"));
const ReviewSources = lazyPanel(() => import("./ReviewSources.jsx"));
const LocationsPanel = lazyPanel(() => import("./LocationsPanel.jsx"));
const CruxHistoryPanel = lazyPanel(() => import("./CruxHistoryPanel.jsx"));
const LocalSeoPackPanel = lazyPanel(() => import("./LocalSeoPackPanel.jsx"));
const UpdateImpactPanel = lazyPanel(() => import("./UpdateImpactPanel.jsx"));
const ExtractionPanel = lazyPanel(() => import("./ExtractionPanel.jsx"));
const ContentRefreshPanel = lazyPanel(() => import("./ContentRefreshPanel.jsx"));
const QualityAuditPanel = lazyPanel(() => import("./QualityAuditPanel.jsx"));
const BuyingPsychologyPanel = lazyPanel(() => import("./BuyingPsychologyPanel.jsx"));
const SegmentsPanel = lazy(() => import("./SegmentsPanel.jsx"));
const ContentPolicyPanel = lazyPanel(() => import("./ContentPolicyPanel.jsx"));

const aiReadinessPanel = (name) =>
  lazyPanel(() => import("./AiReadinessPanels.jsx").then((module) => ({ default: module[name] })));
const AiAnswerReadinessPanel = aiReadinessPanel("AiAnswerReadinessPanel");
const GrowthOpportunitiesPanel = aiReadinessPanel("GrowthOpportunitiesPanel");
const GeoReadinessPanel = aiReadinessPanel("GeoReadinessPanel");

const SerpInsightsPanel = lazyPanel(() => import("./SerpInsightsPanel.jsx"));
const BrandAuthorityPanel = lazyPanel(() => import("./BrandAuthorityPanel.jsx"));
const PostStackPanel = lazyPanel(() =>
  import("./PostStackPanel.jsx").then((module) => ({ default: module.PostStackPanel }))
);
const LinkOpportunitiesPanel = lazyPanel(() =>
  import("./LinkOpportunitiesPanel.jsx").then((module) => ({ default: module.LinkOpportunitiesPanel }))
);
const DataAssetsPanel = lazyPanel(() =>
  import("./DataAssetsPanel.jsx").then((module) => ({ default: module.DataAssetsPanel }))
);

const PowerLinksPanel = lazyPanel(() => import("./PowerLinksPanel.jsx"));
const InsightsOverviewNew = lazy(() => import("./InsightsOverviewNew.jsx"));

const IgnoredIssuesList = lazy(() =>
  import("./IgnoreIssue.jsx").then((module) => ({ default: module.IgnoredIssuesList }))
);

const FanOutPanel = lazyPanel(() => import("./FanOutPanel.jsx").then((module) => ({ default: module.FanOutPanel })));

/** @param {any} before @param {any} after @returns {boolean} whether two loading shapes draw the same thing */
const sameLoading = (before, after) =>
  before === after || (before?.type === after?.type && before?.props?.message === after?.props?.message);

const ReportPageOnce = memo(ReportPage, (before, after) =>
  Object.keys({ ...before, ...after }).every((key) =>
    key === "loading" ? sameLoading(before.loading, after.loading) : Object.is(before[key], after[key])
  )
);

/** @param {Parameters<typeof ReportPage>[0]} props
 * @description The report page. Its callbacks are passed on as functions that never change and call the latest ones,
 *   so the page draws again only when its report or its own state changes, not each time the app around it does. */
export function ReportView({ onRerun, onSchedule, ...props }) {
  const latest = useRef({ onRerun, onSchedule });
  useLayoutEffect(() => {
    latest.current = { onRerun, onSchedule };
  });
  const [steady] = useState(() => ({
    onRerun: (/** @type {any[]} */ ...args) => latest.current.onRerun?.(...args),
    onSchedule: (/** @type {any[]} */ ...args) => latest.current.onSchedule?.(...args)
  }));
  return (
    <ReportPageOnce
      {...props}
      onRerun={onRerun ? steady.onRerun : undefined}
      onSchedule={onSchedule ? steady.onSchedule : undefined}
    />
  );
}

function ReportPage({
  report: original,
  onRerun,
  rerunStatus,
  rerunMessage,
  onSchedule,
  scheduled = false,
  scheduleStatus = "idle",
  scheduleMessage = "",
  loading = null
}) {
  const newLook = useNewLook();
  const [translation, setTranslation] = useState({ language: "en", dictionary: null });
  const report = useMemo(() => translateReport(original, translation.dictionary), [original, translation.dictionary]);
  const issues = useMemo(() => openFindings(report), [report]);
  const pointsOf = useMemo(() => problemPoints(report), [report]);
  const guarded = useMemo(() => (report.findings || []).filter((finding) => finding.severity === "good"), [report]);
  const topFixes = report.repairPlan || [];
  const [problemFilters, setProblemFilters] = useUrlFilters("problems");
  const severityFilter = problemFilters.severity;
  const setSeverityFilter = (severity) => setProblemFilters({ severity });
  const [briefError, setBriefError] = useState("");
  const [clientLinkFocus, setClientLinkFocus] = useState(0);
  const severityFilters = SEVERITY_FILTERS.map((filter) => ({
    ...filter,
    count: filter.key === "all" ? issues.length : issues.filter((issue) => issue.severity === filter.key).length
  }));
  const issueQuery = problemFilters.q;
  const issueCategoryFilter = problemFilters.category;
  const issueSort = problemFilters.sort;
  const setIssueQuery = (q) => setProblemFilters({ q });
  const setIssueCategoryFilter = (category) => setProblemFilters({ category });
  const setIssueSort = (sort) => setProblemFilters({ sort });
  const issueCategories = useMemo(() => {
    const counts = new Map();
    for (const issue of issues) counts.set(issueCategory(issue), (counts.get(issueCategory(issue)) || 0) + 1);
    const areas = ISSUE_CATEGORIES.filter((item) => counts.has(item.key)).map((item) => ({
      ...item,
      count: counts.get(item.key)
    }));
    const groups = ISSUE_GROUPS.map(({ key, label }) => ({
      key,
      label,
      count: issues.filter((issue) => issueInArea(issue, key)).length
    })).filter((group) => group.count);
    return [...areas, ...groups];
  }, [issues]);
  const visibleIssues = useMemo(
    () =>
      visibleIssueList(issues, {
        query: issueQuery,
        category: issueCategoryFilter,
        severity: severityFilter,
        sort: issueSort,
        points: pointsOf
      }),
    [issues, issueQuery, issueCategoryFilter, severityFilter, issueSort, pointsOf]
  );
  const [wantedSection, setSection] = useUrlState("section");
  const mapPages = useMemo(() => pagesOf(report), [report]);
  const pickedSection = useMemo(
    () => (wantedSection ? crawlMapSections(mapPages).find((item) => item.label === wantedSection) : undefined),
    [mapPages, wantedSection]
  );
  const section = pickedSection?.label || "";
  const sectionPaths = useMemo(
    () => (pickedSection ? new Set(pickedSection.pages.map((page) => page.path)) : null),
    [pickedSection]
  );
  const shownIssues = useMemo(
    () =>
      sectionPaths
        ? visibleIssues.filter((issue) => sectionPaths.has(urlPath(issue.finalUrl || issue.pageUrl)))
        : visibleIssues,
    [visibleIssues, sectionPaths]
  );
  const issueFiltersOn =
    Boolean(issueQuery.trim()) || issueCategoryFilter !== "all" || severityFilter !== "all" || Boolean(sectionPaths);
  const issueGroups = useMemo(() => problemGroups(shownIssues), [shownIssues]);
  const allGroups = useMemo(() => problemGroups(issues), [issues]);
  const [wantedProblem, setWantedProblem] = useUrlState("problem");
  const openProblem = linkedProblem(issues, wantedProblem);
  const competitorBenchmark = report.competitorBenchmark || null;
  const crawlInventory = report.crawlInventory || report.crawl_inventory || null;
  const renderedCrawlScale = report.renderedCrawlScale || report.rendered_crawl_scale || null;
  const crawlIntelligence = report.crawlIntelligence || report.crawl_intelligence || null;
  const reportDelta = report.reportDelta || report.report_delta || null;
  const resourceWaterfall =
    report.resourceWaterfall || report.resource_waterfall || report.pages?.[0]?.resourceWaterfall || null;
  const backlinkAudit = report.backlinkAudit || null;
  const localSeoAudit = report.localSeoAudit || null;
  const keywordRankAudit = report.keywordRankAudit || report.keyword_rank_audit || null;
  const keywordVolumes = report.keywordVolumes || null;
  const keywordIdeas = report.keywordIdeas || report.keyword_ideas || null;
  const linkProfile = report.linkProfile || report.link_profile || null;
  const rankTracking = report.rankTracking || report.rank_tracking || null;
  const competitorPlaybook = report.competitorPlaybook?.status === "ready" ? report.competitorPlaybook : null;
  const localRankGrid = report.localRankGrid || report.local_rank_grid || null;
  const reviewRequest = report.reviewRequest || report.review_request || null;
  const cruxHistory = report.cruxHistory || report.crux_history || null;
  const paidAds = report.paidAds || report.paid_ads || null;
  const localSeoPack = report.localSeoPack || report.local_seo_pack || null;
  const localDepth = report.localDepth || report.local_depth || null;
  const showLocalDepth =
    localDepth?.status === "ready" || (report.id && !report.teaser && localSeoAudit?.status === "ready");
  const multiLocation = report.multiLocation || report.multi_location || null;
  const searchPerformance = report.searchPerformance || report.search_performance || null;
  const updateImpact = report.updateImpact || report.update_impact || [];
  const bingOrganic =
    (report.bingOrganic || report.bing_organic)?.status === "ready" ? report.bingOrganic || report.bing_organic : null;
  const consentGap = report.consentGap || report.consent_gap || null;
  const searchOpportunities = report.searchOpportunities || report.search_opportunities || null;
  const platformSeoAudit = report.platformSeoAudit || report.platform_seo_audit || null;
  const storeMarkup = report.storeMarkup || report.store_markup || null;
  const verticalAudit = report.verticalAudit || report.vertical_audit || null;
  const visualSearch = report.visualSearch || report.visual_search || null;
  const aiAnswerReadiness = report.aiAnswerReadiness || report.ai_answer_readiness || null;
  const growthOpportunities = report.growthOpportunities || report.growth_opportunities || null;
  const geoReadiness = report.geoReadiness || report.geo_readiness || null;
  const remediationBrief = report.remediationBrief || report.remediation_brief || null;
  const pageSummaries = report.pageSummaries || summarizePages(report.pages || [], report.findings || [], report.url);
  const shareUrl = report.reportUrl || `${window.location.origin}${report.reportPath || window.location.pathname}`;
  const topThree = fixFirst(report, issues);
  const formatStamp = (value) =>
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  const scannedAt = report.scannedAt ? formatStamp(report.scannedAt) : "just now";
  const expiresAt = report.retention?.expiresAt ? formatStamp(report.retention.expiresAt) : "";
  const tabsRef = useRef(null);
  const headingRef = useArrivalHeading();
  const search = useLocationSelector((location) => location.search);
  const insightPanels = [
    searchPerformance?.status === "ready" && (
      <SearchPerformancePanel key="search" performance={searchPerformance} site={report.url} bing={bingOrganic} />
    ),
    updateImpact.length > 0 && (
      <Fragment key="update-impact">
        <UpdateImpactPanel cards={updateImpact} />
      </Fragment>
    ),
    searchPerformance?.status !== "ready" && bingOrganic && (
      <Fragment key="bing-organic">
        <BingOrganicPanel bing={bingOrganic} />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="callrail">
        <CallRailProofPanel reportId={report.id} />
      </Fragment>
    ),
    ["ready", "needs-google"].includes(consentGap?.status) && (
      <Fragment key="consent-gap">
        <ConsentGapPanel gap={consentGap} />
      </Fragment>
    ),
    searchOpportunities?.status === "ready" && (
      <Fragment key="search-opportunities">
        <SearchOpportunitiesPanel opportunities={searchOpportunities} reportId={report.id} />
      </Fragment>
    ),
    report.contentRefresh?.status === "ready" &&
      (report.contentRefresh.hasSearchData || report.contentRefresh.pageTypes.length > 1) && (
        <Fragment key="content-refresh">
          <ContentRefreshPanel refresh={report.contentRefresh} brandSplit={searchPerformance?.brandSplit || null} />
        </Fragment>
      ),
    report.qualityAudit?.status === "ready" && (
      <Fragment key="quality-audit">
        <QualityAuditPanel audit={report.qualityAudit} />
      </Fragment>
    ),
    report.buyingPsychology?.pages?.length > 0 && (
      <Fragment key="buying-psychology">
        <BuyingPsychologyPanel review={report.buyingPsychology} />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="content-policy">
        <ContentPolicyPanel reportId={report.id} lastRun={report.contentPolicy || null} />
      </Fragment>
    ),
    competitorBenchmark?.status === "ready" && (
      <CompetitorBenchmarkPanel key="benchmark" benchmark={competitorBenchmark} />
    ),
    report.id && (
      <Fragment key="playbook">
        <CompetitorPlaybookPanel reportId={report.id} fromAudit={competitorPlaybook} />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="content-inventory">
        <ContentInventoryPanel host={hostKey(report.url)} reportId={report.id} />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="content-score">
        <ContentScorePanel reportId={report.id} siteUrl={report.url} />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="migration">
        <MigrationPanel reportId={report.id} siteUrl={report.url} />
      </Fragment>
    ),
    aiAnswerReadiness?.status === "ready" && <AiAnswerReadinessPanel key="ai" audit={aiAnswerReadiness} />,
    !report.teaser && report.brandAuthority?.signals && (
      <Fragment key="brand-authority">
        <BrandAuthorityPanel authority={report.brandAuthority} />
      </Fragment>
    ),
    aiAnswerReadiness?.status === "ready" && report.id && (
      <Fragment key="fan-out">
        <FanOutPanel reportId={report.id} />
      </Fragment>
    ),
    growthOpportunities?.status === "ready" && <GrowthOpportunitiesPanel key="growth" growth={growthOpportunities} />,
    geoReadiness?.status === "ready" && <GeoReadinessPanel key="geo" audit={geoReadiness} />,
    rankTracking?.status === "ready" && (
      <Fragment key="ranks">
        <RankTrackingPanel reportId={report.teaser ? "" : report.id} tracking={rankTracking} />
      </Fragment>
    ),
    report.id && rankTracking?.status === "ready" && !report.teaser && (
      <Fragment key="rank-depth">
        <RankDepthPanel reportId={report.id} />
      </Fragment>
    ),
    !report.teaser && report.id && rankTracking?.status === "ready" && (
      <Fragment key="keyword-trends">
        <KeywordTrendsPanel reportId={report.id} />
      </Fragment>
    ),
    report.id && rankTracking?.status === "ready" && (
      <Fragment key="serp-insights">
        <SerpInsightsPanel reportId={report.id} />
      </Fragment>
    ),
    rankTracking?.status === "ready" &&
      (rankTracking.aiOverviews?.checked > 0 || rankTracking.aiModes?.checked > 0) && (
        <Fragment key="ai-overviews">
          <AiOverviewsPanel tracking={rankTracking} />
        </Fragment>
      ),
    linkProfile?.status === "ready" && (
      <Fragment key="links">
        <LinkProfilePanel profile={linkProfile} />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="research">
        <ResearchPanel reportId={report.id} />
      </Fragment>
    ),
    report.id && (linkProfile?.status === "ready" || rankTracking?.status === "ready") && (
      <Fragment key="link-engine">
        <LinkOpportunitiesPanel
          authority={report.authorityTarget || report.authority_target || null}
          reportId={report.id}
        />
      </Fragment>
    ),
    report.id && !report.teaser && (
      <Fragment key="data-assets">
        <DataAssetsPanel reportId={report.id} />
      </Fragment>
    ),
    report.id &&
      !report.teaser &&
      (keywordRankAudit?.status === "ready" || searchOpportunities?.status === "ready") && (
        <Fragment key="power-links">
          <PowerLinksPanel reportId={report.id} />
        </Fragment>
      ),
    report.id && (
      <Fragment key="post-stack">
        <PostStackPanel reportId={report.id} />
      </Fragment>
    ),
    backlinkAudit?.status === "ready" && (
      <BacklinkAuditPanel key="backlinks" audit={backlinkAudit} history={report.importHistory?.backlinks} />
    ),
    localSeoAudit?.status === "ready" && <LocalSeoAuditPanel key="local" audit={localSeoAudit} />,
    cruxHistory?.status === "ready" && (
      <Fragment key="crux-history">
        <CruxHistoryPanel history={cruxHistory} />
      </Fragment>
    ),
    localRankGrid?.status === "ready" && (
      <Fragment key="rank-grid">
        <LocalRankGridPanel grid={localRankGrid} />
      </Fragment>
    ),
    (reviewRequest?.link || (report.id && !report.teaser)) && (
      <Fragment key="review-request">
        <ReviewRequestPanel kit={reviewRequest} reportId={report.teaser ? "" : report.id} />
      </Fragment>
    ),
    localSeoPack?.status === "ready" && (
      <Fragment key="local-pack">
        <LocalSeoPackPanel pack={localSeoPack} reviewTrend={localDepth?.reviewTrend || null} />
      </Fragment>
    ),
    showLocalDepth && (
      <Fragment key="local-depth">
        <LocalDepthPanel depth={localDepth} reportId={report.teaser ? "" : report.id} />
      </Fragment>
    ),
    !showLocalDepth && report.id && !report.teaser && (
      <Fragment key="review-sources">
        <ReviewSources reportId={report.id} standalone />
      </Fragment>
    ),
    multiLocation?.status === "ready" && (
      <Fragment key="locations">
        <LocationsPanel audit={multiLocation} />
      </Fragment>
    ),
    keywordRankAudit?.status === "ready" && (
      <KeywordRankAuditPanel key="keywords" audit={keywordRankAudit} history={report.importHistory?.keywords} />
    ),
    keywordVolumes?.status === "ready" && (
      <Fragment key="volumes">
        <KeywordVolumePanel volumes={keywordVolumes} />
      </Fragment>
    ),
    keywordIdeas?.status === "ready" && (
      <Fragment key="ideas">
        <KeywordIdeasPanel ideas={keywordIdeas} />
      </Fragment>
    ),
    paidAds?.status === "ready" && (
      <Fragment key="paid-ads">
        <PaidAdsPanel ads={paidAds} reportId={report.id} />
      </Fragment>
    ),
    platformSeoAudit?.status === "ready" && <PlatformSeoAuditPanel key="platform" audit={platformSeoAudit} />,
    report.id && (
      <Fragment key="proof">
        <ProofPanel
          forecast={report.searchForecast || report.search_forecast || null}
          host={hostKey(report.url)}
          reportId={report.id}
        />
      </Fragment>
    ),
    (storeMarkup?.status === "ready" || storeMarkup?.freeListings) && (
      <Fragment key="store">
        <StoreMarkupPanel audit={storeMarkup} />
      </Fragment>
    ),
    storeMarkup?.status === "ready" && report.id && !report.teaser && (
      <Fragment key="amazon-search">
        <AmazonSearchPanel reportId={report.id} />
      </Fragment>
    ),
    verticalAudit?.status === "ready" && (
      <Fragment key="verticals">
        <VerticalPanel audit={verticalAudit} reportId={report.id} />
      </Fragment>
    ),
    visualSearch?.status === "ready" && (
      <Fragment key="visual-search">
        <VisualSearchPanel audit={visualSearch} />
      </Fragment>
    )
  ].filter(Boolean);
  const ignoredCount = report.ignoredFindings?.length || 0;
  const fixedSinceLast = reportDelta?.status === "ready" ? reportDelta.fixedIssues || [] : [];
  const fixedTotal = Math.max(fixedSinceLast.length, Number(reportDelta?.summary?.fixedIssuesCount) || 0);
  const fixedProblems =
    reportDelta?.status === "ready" ? reportDelta.fixedProblems || groupFixedByProblem(fixedSinceLast) : [];
  const tabs = [
    { key: "problems", label: REPORT_TABS.problems, count: newLook ? issueGroups.length : allGroups.length },
    {
      key: "fixed",
      label: REPORT_TABS.fixed,
      count: (newLook ? fixedProblems.length : fixedSinceLast.length) + ignoredCount
    },
    {
      key: "pages",
      label: REPORT_TABS.pages,
      count: newLook && reportServedError(report) ? null : pageSummaries.length
    },
    { key: "history", label: REPORT_TABS.history },
    { key: "repair", label: REPORT_TABS.repair, extra: true },
    ...(insightPanels.length ? [{ key: "insights", label: REPORT_TABS.insights, extra: true }] : []),
    { key: "share", label: REPORT_TABS.share, title: "Share and white-label", extra: true }
  ];
  const viewKeys = newLook ? tabs.filter((tab) => tab.extra).map((tab) => tab.key) : NO_VIEWS;
  const checkoutParam = new URLSearchParams(window.location.search).get("checkout");
  const checkoutReturned = checkoutParam === "return" || checkoutParam === "repair-sprint-return";
  const fixPackBought = checkoutReturned || ["paid", "in_progress", "delivered"].includes(report.fixRequest?.status);

  const pagesScanned = report.summary?.pagesScanned || 0;
  const maxPages = report.summary?.maxPages || DEFAULT_CRAWL_PAGES;
  const morePages = CRAWL_DEPTH_TIERS.find((tier) => tier.pages > maxPages)?.pages || 0;
  const score = Number(report.score);
  const fixKitEnabled = Boolean(report.id && !report.teaser);
  const fixKitLoad = useQuery({ ...fixKitQuery(report.id), enabled: fixKitEnabled });
  const fixKit = fixKitLoad.data;
  const unlockUnknown = fixKitEnabled && awaitingFirstAnswer(fixKitLoad);
  const queryClient = useQueryClient();
  const [, setViewsWarmed] = useState("");
  useEffect(() => {
    if (unlockUnknown) return undefined;
    return prefetchReportViewsWhenIdle(queryClient, original, () => startTransition(() => setViewsWarmed(original.id)));
  }, [queryClient, original, unlockUnknown]);
  const fixesUnlocked = Boolean(fixKit?.unlocked);
  const filesReady = Boolean(fixesUnlocked && fixKit.manifest);
  const filesFailed = fixKitEnabled && !fixKit && fixKitLoad.errorUpdatedAt > 0;
  const fixesLocked = !fixesUnlocked && !filesFailed;
  useEffect(() => {
    if (!newLook || !fixesUnlocked) return;
    loadCmsFixPanel().catch(() => {});
    loadReportAssistant().catch(() => {});
  }, [newLook, fixesUnlocked]);
  const filesNeedFixPack = fixesLocked && !fixPackBought && !report.teaser && topFixes.length > 0;
  const showsPayment = checkoutReturned || Boolean(report.fixRequest && !(fixesUnlocked && !report.fixRequest.paidAt));
  const offersFixPack = !fixPackBought && fixesLocked && topFixes.length > 0;
  const mapSquares = JSON.stringify(sectionSquares(mapPages));
  const paymentStrip = showsPayment ? "paid" : fixKit?.unlockedBy === "grant" ? "note" : "";
  const viewMeta = viewMetaLine(report.url, report.scannedAt);
  useEffect(() => {
    if (newLook && report.id) rememberReportShape(report.id, { meta: viewMeta });
  }, [newLook, report.id, viewMeta]);
  const compared = Boolean(reportDelta?.status === "ready" && reportDelta.previous?.scannedAt);
  const pageLimit = report.summary?.crawlLimitHit && !reportServedError(report) ? maxPages : 0;
  useEffect(() => {
    if (newLook && report.id) rememberReportShape(report.id, { compared, pageLimit });
  }, [newLook, report.id, compared, pageLimit]);
  const headRef = useRememberedHeight(newLook ? reportHeightsKey(report.id) : "", "head");
  useEffect(() => {
    if (!newLook || unlockUnknown || !report.id) return;
    rememberReportShape(report.id, {
      mapSquares: JSON.parse(mapSquares),
      offer: offersFixPack,
      strip: paymentStrip,
      files: filesReady
    });
    rememberOpenedOffer(offersFixPack);
  }, [newLook, unlockUnknown, report.id, mapSquares, offersFixPack, paymentStrip, filesReady]);
  const proposals = report.repairProposals?.length > 0 &&
    (report.repairSprint?.checkoutReady || report.repairSprint?.hasPaidRequest) && (
      <RepairProposalPanel
        initialProposals={report.repairProposals}
        repairSprint={report.repairSprint}
        reportId={report.id}
      />
    );
  const applyFixes = (
    <Suspense fallback={null}>
      {!newLook && <FixKitDownload reportId={report.id} />}
      <CmsFixPanel
        agentFiles={{
          sitemaps: report.crawlerAccess?.sitemaps || [],
          llmsTxt: Boolean(report.llmsTxt?.ok),
          origin: report.origin || ""
        }}
        onRerun={onRerun ? () => onRerun() : undefined}
        reportId={report.id}
      />
      {newLook && <FixKitCodeHosts reportId={report.id} />}
      <ReportAssistant reportId={report.id} />
    </Suspense>
  );
  const rerunButton = (className, close) => (
    <BusyButton
      className={className}
      data-menu-close={close || undefined}
      disabled={rerunStatus === "loading"}
      onClick={() => onRerun()}
      type="button"
    >
      {rerunStatus === "loading" ? "Checking…" : "Check again"}
    </BusyButton>
  );
  const planFor = (finding) =>
    topFixes.find((fix) => fix.title === finding.title) ||
    topFixes.find((fix) => issuePatternKey(fix.title) === issuePatternKey(finding.title));
  const topKeys =
    (issueFiltersOn && !newLook) || issueSort !== "priority" ? [] : topThree.map((fix) => issuePatternKey(fix.title));
  const firstGroups = topKeys.map((key) => issueGroups.find((group) => group.key === key)).filter(Boolean);
  const restGroups = issueGroups.filter((group) => !firstGroups.includes(group));
  const listedGroups = [...firstGroups, ...restGroups];
  const openIndex = listedGroups.findIndex((group) => group.key === openProblem);
  const openGroup = openIndex === -1 ? null : listedGroups[openIndex];
  const topGains = topThree
    .map((fix) => allGroups.find((group) => group.key === issuePatternKey(fix.title)))
    .filter(Boolean)
    .map((group) => pointsOf(group.finding));
  const topGain = topGains.reduce((sum, gain) => sum + gain, 0);
  const firstGain = firstGroups.reduce((sum, group) => sum + pointsOf(group.finding), 0);
  const toStep = (group) => ({
    gain: pointsOf(group.finding),
    label: affectedUrls(group.finding, issues).length > 1 ? group.key : group.finding.title
  });
  const planSteps = topThree
    .map((fix) => allGroups.find((group) => group.key === issuePatternKey(fix.title)))
    .filter(Boolean)
    .map(toStep)
    .filter((step) => step.gain > 0);
  const topSteps = planSteps.length
    ? planSteps
    : allGroups
        .map(toStep)
        .filter((step) => step.gain > 0)
        .sort((a, b) => b.gain - a.gain)
        .slice(0, 3);
  const areaCounts = new Map();
  const areaWorst = new Map();
  const rank = (severity) => ["notice", "warning", "critical"].indexOf(severity);
  for (const group of allGroups) {
    const label = issueArea(group.finding);
    areaCounts.set(label, (areaCounts.get(label) || 0) + 1);
    if (rank(group.finding.severity) > rank(areaWorst.get(label))) areaWorst.set(label, group.finding.severity);
  }
  const problemAreas = [...areaCounts]
    .map(([label, count]) => ({ label, count, severity: areaWorst.get(label) || "notice" }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const pagesWithProblems = new Set(issues.map((issue) => issue.finalUrl || issue.pageUrl || "").filter(Boolean)).size;
  const problemsByPage = new Map();
  for (const issue of issues) {
    const url = issue.pageUrl || issue.finalUrl || "";
    if (url) problemsByPage.set(url, (problemsByPage.get(url) || 0) + 1);
  }
  const severityCounts = ["critical", "warning", "notice"].map(
    (severity) => allGroups.filter((group) => group.finding.severity === severity).length
  );
  const filterCount = [issueQuery.trim(), issueCategoryFilter !== "all", severityFilter !== "all"].filter(
    Boolean
  ).length;
  const problemSeverityFilters = SEVERITY_FILTERS.map((filter) => ({
    ...filter,
    count:
      filter.key === "all"
        ? allGroups.length
        : problemGroups(issues.filter((issue) => issue.severity === filter.key)).length
  }));
  const problemCategories = issueCategories.map((item) => ({
    ...item,
    count: problemGroups(issues.filter((issue) => issueInArea(issue, item.key))).length
  }));
  const clearProblemFilters = () => {
    setSection("");
    setProblemFilters({ q: "", category: "all", severity: "all" });
  };
  const newFilters = newLook && issues.length > 3 && (
    <div className="rnl-toolbar">
      <div className="nl-pills">
        <PillMenu
          label="Severity"
          onChange={setSeverityFilter}
          options={problemSeverityFilters
            .filter((filter) => filter.key === "all" || filter.count)
            .map((filter) => ({ key: filter.key, label: filter.label, count: filter.count }))}
          value={severityFilter}
        />
        {problemCategories.length > 1 && (
          <PillMenu
            label="Area"
            onChange={setIssueCategoryFilter}
            options={[{ key: "all", label: "All areas" }, ...problemCategories]}
            value={issueCategoryFilter}
          />
        )}
        {section && <FilterPill label="Section" onClear={() => setSection("")} value={section} />}
        <PillMenu
          clearable={false}
          label="Sort"
          onChange={setIssueSort}
          options={ISSUE_SORTS.map((item) => ({ key: item.key, label: item.label }))}
          value={issueSort}
        >
          {!report.teaser && report.id && (
            <div className="report-menu-field">
              <SavedViews filters={problemFilters} onApply={setProblemFilters} scope="problems" />
            </div>
          )}
        </PillMenu>
      </div>
      <label className="rnl-search">
        <span className="sr-only">Search problems</span>
        <input
          aria-keyshortcuts="/"
          data-shortcut-search=""
          onChange={(event) => setIssueQuery(event.target.value)}
          placeholder="Search problems"
          type="search"
          value={issueQuery}
        />
      </label>
    </div>
  );
  const problemFilter = issues.length > 3 && (
    <ReportMenu
      arrows={false}
      className="report-filter"
      panelClassName="report-filter-panel"
      panelProps={{ role: "search", "aria-label": "Search and sort problems" }}
      summary={<summary>Filter{filterCount > 0 && <span className="report-filter-count">{filterCount}</span>}</summary>}
    >
      <label>
        <span>Search</span>
        <input
          aria-keyshortcuts="/"
          aria-label="Search problems"
          data-shortcut-search=""
          onChange={(event) => setIssueQuery(event.target.value)}
          placeholder="Search problems, pages or fixes"
          type="search"
          value={issueQuery}
        />
      </label>
      <label>
        <span>Severity</span>
        <select
          aria-label="Severity"
          onChange={(event) => setSeverityFilter(event.target.value)}
          value={severityFilter}
        >
          {severityFilters
            .filter((filter) => filter.key === "all" || filter.count)
            .map((filter) => (
              <option key={filter.key} value={filter.key}>
                {filter.label} ({filter.count})
              </option>
            ))}
        </select>
      </label>
      {issueCategories.length > 1 && (
        <label>
          <span>Area</span>
          <select
            aria-label="Area"
            onChange={(event) => setIssueCategoryFilter(event.target.value)}
            value={issueCategoryFilter}
          >
            <option value="all">All areas</option>
            {issueCategories.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label} ({item.count})
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span>Sort by</span>
        <select aria-label="Sort by" onChange={(event) => setIssueSort(event.target.value)} value={issueSort}>
          {ISSUE_SORTS.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {!report.teaser && report.id && (
        <SavedViews filters={problemFilters} onApply={setProblemFilters} scope="problems" />
      )}
    </ReportMenu>
  );
  const problemProps = (group, number = 0) => {
    const affected = affectedUrls(group.finding, issues);
    return {
      affected: report.teaser ? [] : affected,
      area: issueArea(group.finding),
      finding: group.finding,
      number,
      plan: planFor(group.finding),
      points: pointsOf(group.finding),
      title: newLook || affected.length > 1 ? group.key : group.finding.title
    };
  };
  const showProblem = (group) => setWantedProblem(group.finding.id || group.key);
  const findingRow = (group, number = 0) => (
    <ProblemRow
      key={group.finding.id || group.key}
      {...problemProps(group, number)}
      columns={newLook}
      onOpen={() => showProblem(group)}
      selected={group.key === openProblem}
    />
  );
  const openProps = openGroup ? problemProps(openGroup, openIndex < firstGroups.length ? openIndex + 1 : 0) : null;
  const stepProblem = (step) => {
    const next = listedGroups[openIndex + step];
    if (next) showProblem(next);
  };

  if (unlockUnknown) return loading;

  return (
    <div
      className="report-layout"
      dir={translation.dictionary ? languageDirection(translation.language) : undefined}
      lang={translation.dictionary ? translation.language : undefined}
    >
      <ReportViewScope keys={tabs.map((tab) => tab.key)} views={viewKeys}>
        <ReportOnly>
          <header className="report-header" ref={headRef}>
            <div className="report-header-main">
              <h1 ref={headingRef} tabIndex={-1}>
                {newLook ? <HostName host={new URL(report.url).hostname} /> : new URL(report.url).hostname}
                {newLook && pagesScanned > 0 && !reportServedError(report) && (
                  <span className="rnl-h1-pages">
                    {" "}
                    {formatCount(pagesScanned)} {pagesScanned === 1 ? "page" : "pages"}
                  </span>
                )}
              </h1>
              {newLook ? (
                <p className="report-header-meta">
                  <span>Checked {report.scannedAt ? longDate(report.scannedAt) : "just now"}</span>
                  {compared && <span>{`compared with ${longDate(reportDelta.previous.scannedAt)}`}</span>}
                  {pageLimit > 0 && <span>{`stopped at the ${formatCount(pageLimit)}-page limit`}</span>}
                  {report.storageNote && <span>{report.storageNote}</span>}
                </p>
              ) : (
                <p className="report-header-meta">
                  <span>{`Audited ${scannedAt}`}</span>
                  <span>
                    {report.summary?.crawlLimitHit
                      ? `${formatCount(pagesScanned)} of ${formatCount(maxPages)} pages (page limit reached)`
                      : `${formatCount(pagesScanned)} of ${formatCount(maxPages)} pages`}
                  </span>
                  {report.crawlSettings?.summary?.length > 0 && (
                    <span>{`Crawled with ${report.crawlSettings.summary.join(", ")}`}</span>
                  )}
                  {expiresAt && <span>{`Kept until ${expiresAt}`}</span>}
                  {report.storageNote && <span>{report.storageNote}</span>}
                </p>
              )}
            </div>
            <div className="report-header-actions">
              <ReportMenu panelClassName={newLook ? "report-menu-panel rr4-menu" : "report-menu-panel"} sheet={newLook}>
                {(filesReady || filesNeedFixPack) && onRerun && rerunButton("report-menu-item", true)}
                {topThree.length > 0 && (
                  <CopyButton
                    className="report-menu-item"
                    label="Copy AI prompt for the top fixes"
                    value={reportFixPrompt(report)}
                  />
                )}
                <a className="report-menu-item" href={report.url} target="_blank" rel="noreferrer">
                  Visit the site
                </a>
                <hr />
                {newLook && <p className="report-menu-label">Views</p>}
                <button
                  className="report-menu-item"
                  data-menu-close
                  onClick={() => tabsRef.current?.("repair")}
                  type="button"
                >
                  Repair board
                </button>
                {insightPanels.length > 0 && (
                  <button
                    className="report-menu-item"
                    data-menu-close
                    onClick={() => tabsRef.current?.("insights")}
                    type="button"
                  >
                    Insights
                  </button>
                )}
                <button
                  className="report-menu-item"
                  data-menu-close
                  onClick={() => tabsRef.current?.("share")}
                  type="button"
                >
                  Share and white-label
                </button>
                <hr />
                {newLook && <p className="report-menu-label">Whole report</p>}
                <CopyButton className="report-menu-item" label="Copy link" value={shareUrl} />
                <DownloadLink className="report-menu-item" href={`/api/reports/${report.id}/client.pdf`}>
                  Download report (PDF)
                </DownloadLink>
                <DownloadLink className="report-menu-item" href={`/api/reports/${report.id}/issues.xlsx`}>
                  Download report (Excel)
                </DownloadLink>
                <a
                  className="report-menu-item"
                  href={`/api/reports/${report.id}/brief.md`}
                  onClick={(event) => {
                    event.preventDefault();
                    setBriefError("");
                    fetchBrief(report.id).catch((error) =>
                      setBriefError(error?.message || "The brief didn’t download. Try again.")
                    );
                  }}
                >
                  Download brief
                </a>
                {!report.teaser && (
                  <TableExport
                    className="report-menu-field"
                    filename={reportExportFilename({
                      host: report.domain || reportHost(report.url),
                      what: "problems",
                      date: report.scannedAt,
                      ext: "csv"
                    })}
                    label="problems"
                    names={LIST_EXPORT_NAMES}
                    rows={issueRows(shownIssues, pointsOf)}
                    title="This list"
                  />
                )}
                {newLook && report.retention?.expiresAt && (
                  <p className="report-menu-note">{`Kept until ${shortDate(report.retention.expiresAt)}`}</p>
                )}
                {report.id && (
                  <div className="report-menu-field">
                    <ReportLanguagePicker
                      onChange={(language, dictionary) => setTranslation({ language, dictionary })}
                      reportId={report.id}
                    />
                  </div>
                )}
              </ReportMenu>
              {filesReady ? (
                <DownloadLink className="app-button" href={fixKitDownloadUrl(report.id)}>
                  Download fix files
                </DownloadLink>
              ) : filesNeedFixPack ? (
                <button
                  className="app-button"
                  onClick={() => {
                    tabsRef.current?.("problems", () => {
                      reveal(document.getElementById("fix-pack"), "center");
                      document.getElementById("fix-pack-buy")?.focus({ preventScroll: true });
                    });
                  }}
                  type="button"
                >
                  Get the fix files
                </button>
              ) : (
                onRerun && rerunButton("app-button", false)
              )}
            </div>
            {briefError && (
              <p className="report-rerun-status error" role="alert">
                {briefError}
              </p>
            )}
            {onRerun && rerunMessage && (
              <p className={`report-rerun-status ${rerunStatus}`} role="status">
                {rerunMessage}
              </p>
            )}
          </header>
        </ReportOnly>
        {newLook && reportServedError(report) ? null : newLook ? (
          <ReportOnly>
            <ReportOverview
              reportId={report.id}
              areas={problemAreas}
              onSection={(label) => {
                setSection(label);
                tabsRef.current?.("problems");
              }}
              offer={
                offersFixPack && (
                  <section className="fix-section rnl-offer" id="fix-pack" aria-label="Fix Pack">
                    <FixQuotePanel compact report={report} hasPriorityFixes={topFixes.length > 0} />
                  </section>
                )
              }
              keep={
                <Card fill title="Keep it this way">
                  <div className="rnl-keep">
                    {scheduled ? (
                      <p>Weekly checks are on, so you&rsquo;ll hear when something breaks.</p>
                    ) : (
                      onSchedule && (
                        <p>
                          Hear when something breaks.{" "}
                          <BusyButton
                            className="rnl-link"
                            disabled={scheduleStatus === "loading"}
                            onClick={onSchedule}
                            type="button"
                          >
                            Turn on weekly checks
                          </BusyButton>
                        </p>
                      )
                    )}
                    {scheduleMessage && scheduleStatus !== "idle" && <p className="nl-caption">{scheduleMessage}</p>}
                    {report.summary?.crawlLimitHit && morePages && onRerun && (
                      <p>
                        {`This check stopped at the ${formatCount(maxPages)}-page limit.`}{" "}
                        <BusyButton
                          className="rnl-link"
                          disabled={rerunStatus === "loading"}
                          onClick={() => onRerun(morePages)}
                          type="button"
                        >{`Check up to ${formatCount(morePages)} pages`}</BusyButton>
                      </p>
                    )}
                  </div>
                </Card>
              }
              pages={mapPages}
              section={section}
              delta={reportDelta}
              onTab={(key) => tabsRef.current?.(key)}
              problems={allGroups.length}
              score={score}
              severityCounts={severityCounts}
              onShare={() => {
                tabsRef.current?.("share");
                setClientLinkFocus((count) => count + 1);
              }}
              projected={report.projectedScore}
              steps={topSteps}
            />
          </ReportOnly>
        ) : (
          <section className="report-summary" aria-label="Audit summary">
            <ScoreRing report={report} />
            <p>
              {issues.length ? (
                <>
                  <strong>
                    {formatCount(allGroups.length)} {allGroups.length === 1 ? "problem" : "problems"}
                  </strong>
                  {pagesWithProblems > 1 && ` on ${formatCount(pagesWithProblems)} pages`}
                  {": "}
                  {severityCounts
                    .map((count, index) =>
                      count > 0 ? `${formatCount(count)} ${SEVERITY_WORDS[index][count === 1 ? 0 : 1]}` : ""
                    )
                    .filter(Boolean)
                    .join(", ")}
                  .
                </>
              ) : (
                <strong>No problems found.</strong>
              )}
              {topGain > 0 && Number.isFinite(score) && (
                <>
                  {" "}
                  Fix{" "}
                  {topGains.length === 1
                    ? "the first one"
                    : `the first ${NUMBER_WORDS[topGains.length] || topGains.length}`}{" "}
                  below and your score could go from {score} to <strong>{Math.min(100, score + topGain)}</strong>.
                </>
              )}
            </p>
          </section>
        )}
        <ServedErrorNotice report={report} />
        {filesFailed && (
          <LoadError error={fixKitLoad.error} what="the fix files" onRetry={() => fixKitLoad.refetch()} />
        )}
        {report.id && (
          <Suspense fallback={null}>
            <FirstReportTour heading={headingRef} />
          </Suspense>
        )}

        {reportDelta?.status === "ready" && !newLook && (
          <ChangeSinceLastCheck
            delta={reportDelta}
            score={score}
            onDetails={() => tabsRef.current?.("history")}
            onShare={() => {
              tabsRef.current?.("share");
              setClientLinkFocus((count) => count + 1);
            }}
          />
        )}

        {checkoutParam === "cancelled" && (
          <StatusMessage tone="info">{checkoutReturnNotice("cancelled").text}</StatusMessage>
        )}
        {showsPayment && (
          <ReportOnly>
            <PaymentStrip newLook={newLook} reportId={report.id}>
              <FixRequestStatusPanel
                action={
                  newLook && fixesUnlocked ? (
                    <button
                      className="text-button board-link"
                      onClick={() => tabsRef.current?.("repair")}
                      type="button"
                    >
                      Open the Repair board <span aria-hidden="true">→</span>
                    </button>
                  ) : null
                }
                checkoutReturned={checkoutReturned}
                fixRequest={report.fixRequest}
              />
            </PaymentStrip>
          </ReportOnly>
        )}

        {fixKit?.unlockedBy === "grant" && (
          <ReportOnly>
            <PaymentStrip newLook={newLook} reportId={report.id}>
              <StatusMessage tone="success">
                {newLook ? (
                  <>
                    {`This report is unlocked free for ${safeHostnameLabel(report.url)}. Apply the fixes on the Repair board, then check again to see the change.`}{" "}
                    <button
                      className="text-button board-link"
                      onClick={() => tabsRef.current?.("repair")}
                      type="button"
                    >
                      Open the Repair board <span aria-hidden="true">→</span>
                    </button>
                  </>
                ) : (
                  `This report is unlocked free for ${safeHostnameLabel(report.url)}. Apply the fixes through WordPress below, then check again to see the change.`
                )}
              </StatusMessage>
            </PaymentStrip>
          </ReportOnly>
        )}

        {fixesUnlocked && !newLook && applyFixes}

        <ReportTabs
          aside={(active) => !newLook && active === "problems" && problemFilter}
          newLook={newLook}
          openFirst={newLook && /[?&](cms(_error)?|github)=/.test(search) ? "repair" : ""}
          reportLabel={report.url ? safeHostnameLabel(report.url) : "Report"}
          selectRef={tabsRef}
          tabs={tabs}
          viewActions={(key) =>
            key === "repair" && filesReady ? (
              <div className="rr5-view-actions">
                <DownloadLink className="app-button-secondary" href={fixKitDownloadUrl(report.id)}>
                  Download fix files
                </DownloadLink>
              </div>
            ) : key === "share" ? (
              <ShareViewActions reportId={report.id} />
            ) : null
          }
          viewMeta={viewMeta}
        >
          <>
            <TabPanel name="problems">
              <section className="findings-section" aria-label="Problems to fix">
                {newFilters}
                {issueFiltersOn && newLook && issueGroups.length === 0 && (
                  <NoMatches
                    actions={
                      <button
                        className="app-button-secondary"
                        onClick={clearProblemFilters}
                        ref={handOnFocus}
                        type="button"
                      >
                        Clear filters
                      </button>
                    }
                    title="No problems match these filters."
                  />
                )}
                {issueFiltersOn && newLook && issueGroups.length > 0 && (
                  <p className="quiet-note" aria-live="polite">
                    {`Showing ${formatCount(issueGroups.length)} of ${formatCount(allGroups.length)}.`}{" "}
                    <button className="text-button" onClick={clearProblemFilters} ref={handOnFocus} type="button">
                      Clear filters
                    </button>
                  </p>
                )}
                {newLook && listedGroups.length > 0 && (
                  <div aria-hidden="true" className="rnl-list-head">
                    <span>Problem</span>
                    <span>Severity</span>
                    <span>Area</span>
                    <span>Pages</span>
                    <span>Gain</span>
                  </div>
                )}
                {issueFiltersOn && !newLook && (
                  <p className="quiet-note" aria-live="polite">
                    {`Showing ${visibleIssues.length} of ${issues.length}.`}{" "}
                    <button
                      className="text-button"
                      onClick={() => setProblemFilters({ q: "", category: "all", severity: "all" })}
                      ref={handOnFocus}
                      type="button"
                    >
                      Clear filters
                    </button>
                  </p>
                )}
                {firstGroups.length > 0 && (
                  <>
                    <h2 className="finding-group-label">
                      Fix these first
                      {newLook && firstGain > 0 && (
                        <span className="rnl-group-gain">
                          {" "}
                          {firstGain === 1 ? "· +1 point" : `· +${firstGain} points`}
                        </span>
                      )}
                    </h2>
                    <ul className="finding-list">{firstGroups.map((group, index) => findingRow(group, index + 1))}</ul>
                  </>
                )}
                {firstGroups.length > 0 && restGroups.length > 0 && <h2 className="finding-group-label">Then</h2>}
                {restGroups.length > 0 && (
                  <ul className="finding-list">{restGroups.map((group) => findingRow(group))}</ul>
                )}
                {!issues.length &&
                  (newLook ? (
                    reportServedError(report) ? (
                      <EmptyState
                        minHeight={160}
                        text="The site sent an error page, so there are no problems to list yet. Check again once the site loads."
                        title="Nothing was checked"
                      />
                    ) : (
                      <EmptyState minHeight={160} text="Every page checked passed." title="Nothing to fix" />
                    )
                  ) : (
                    <p className="quiet-note">No critical problems or warnings on the pages checked.</p>
                  ))}
                {issues.length > 0 && !shownIssues.length && !newLook && (
                  <p className="quiet-note">Nothing matches this filter.</p>
                )}
                {openProps && (
                  <SidePanel
                    className="problem-panel"
                    step={
                      newLook && listedGroups.length > 1
                        ? {
                            noun: "problem",
                            position: `${openIndex + 1} of ${listedGroups.length}`,
                            onPrevious: openIndex > 0 ? () => stepProblem(-1) : null,
                            onNext: openIndex < listedGroups.length - 1 ? () => stepProblem(1) : null
                          }
                        : null
                    }
                    footer={
                      !newLook &&
                      listedGroups.length > 1 && (
                        <>
                          <BusyButton
                            className="app-button-secondary"
                            disabled={openIndex <= 0}
                            onClick={() => stepProblem(-1)}
                            type="button"
                          >
                            Previous
                          </BusyButton>
                          <span className="problem-panel-position">{`${openIndex + 1} of ${listedGroups.length}`}</span>
                          <BusyButton
                            className="app-button-secondary"
                            disabled={openIndex >= listedGroups.length - 1}
                            onClick={() => stepProblem(1)}
                            type="button"
                          >
                            Next
                          </BusyButton>
                        </>
                      )
                    }
                    onClose={() => {
                      const current = openGroup.finding;
                      setWantedProblem((wanted) => (linkedProblem(issues, wanted) === openGroup.key ? "" : wanted));
                      handBackToRow(`#${CSS.escape(findingAnchor(current))} .finding-row-button`);
                    }}
                    title={openProps.title}
                  >
                    <ProblemBody {...openProps} report={report} />
                  </SidePanel>
                )}
              </section>

              {!fixPackBought && fixesLocked && !newLook && (
                <section className="fix-section" id="fix-pack" aria-label="Fix Pack">
                  <FixQuotePanel compact report={report} hasPriorityFixes={topFixes.length > 0} />
                </section>
              )}
            </TabPanel>

            <TabPanel name="fixed">
              <section className="fixed-section" aria-labelledby="fixed-title">
                <div className="section-heading">
                  <h2 id="fixed-title">
                    {newLook && reportDelta?.previous?.scannedAt
                      ? `Fixed since ${shortDate(reportDelta.previous.scannedAt)}`
                      : "Fixed since the last check"}
                  </h2>
                </div>
                {fixedSinceLast.length && newLook ? (
                  <>
                    <FixedProblems problems={fixedProblems} />
                    {fixedTotal > 0 && (
                      <p className="nl-caption">
                        {fixedTotal === 1
                          ? "1 page fix in all. A page with two problems fixed counts twice."
                          : `${formatCount(fixedTotal)} page fixes in all. A page with two problems fixed counts twice.`}
                      </p>
                    )}
                  </>
                ) : fixedSinceLast.length ? (
                  <DeltaIssueColumn empty="" issues={fixedSinceLast} title="" tone="fixed" />
                ) : newLook ? (
                  <EmptyState
                    action={onRerun ? rerunButton("app-button-secondary", false) : null}
                    minHeight={120}
                    visual={<EmptyArt kind="fixed" />}
                    text={
                      reportDelta?.status === "ready"
                        ? "Nothing fixed since the last check yet."
                        : onRerun
                          ? "Fix something, then check this site again. What you fixed shows up here."
                          : "Fix something, then run a new audit of this site. What you fixed shows up here."
                    }
                    title="Nothing fixed yet"
                  />
                ) : (
                  <p className="quiet-note">
                    {reportDelta?.status === "ready"
                      ? "Nothing fixed since the last check yet."
                      : "Fix something, then press Check again. What you fixed shows up here."}
                  </p>
                )}
              </section>
              {ignoredCount > 0 && (
                <Suspense fallback={null}>
                  <IgnoredIssuesList findings={report.ignoredFindings} reportId={report.id} />
                </Suspense>
              )}
              {!(newLook && !guarded.length) && (
                <section className="guard-section" aria-labelledby="guards-title">
                  <div className="section-heading">
                    <h2 id="guards-title">False alarms filtered out</h2>
                    <p>These show up in the raw HTML but are fine once the page loads in a browser.</p>
                  </div>
                  {guarded.length && newLook ? (
                    <IssueTable caption="False alarms filtered out" issues={guarded.slice(0, 6)} />
                  ) : guarded.length ? (
                    <div className="guard-list">
                      {guarded.slice(0, 6).map((finding) => (
                        <FindingItem key={finding.id} finding={finding} compact />
                      ))}
                    </div>
                  ) : (
                    <p className="quiet-note">None on the pages checked.</p>
                  )}
                </section>
              )}
            </TabPanel>

            <TabPanel name="history">
              {newLook && report.id && !report.teaser && (
                <ScoreHistory reportId={report.id} scannedAt={report.scannedAt} score={score} />
              )}
              {newLook ? null : ["ready", "first_run", "skipped_served_error"].includes(reportDelta?.status) ? (
                <ReportDeltaPanel delta={reportDelta} reportId={report.teaser ? "" : report.id || ""} />
              ) : (
                <p className="quiet-note">
                  This is the first check of this site. Check again later to see what changed.
                </p>
              )}
            </TabPanel>

            <TabPanel name="repair" view={newLook}>
              {!newLook && proposals}
              <TeamRepairBoard report={report} />
              {newLook && proposals}
              {newLook && fixesUnlocked && applyFixes}
              {remediationBrief && (
                <RemediationBriefPanel
                  proofHistory={!newLook}
                  brief={remediationBrief}
                  developerBrief={report.repairBrief}
                  reportId={report.id}
                />
              )}
            </TabPanel>

            <TabPanel name="pages">
              {newLook && mapPages.length > 1 && (
                <div className="rnl-map">
                  <CrawlMap pages={mapPages} />
                </div>
              )}
              <section className="page-table-section" aria-labelledby="pages-title">
                <div className="section-heading">
                  <h2 id="pages-title">Every page we checked</h2>
                </div>
                <PageSummaryTable pages={pageSummaries} problemsByPage={problemsByPage} />
                {issues.length > allGroups.length && pageSummaries.length > 1 && (
                  <p className="quiet-note">{`A problem found on more than one page counts once in the ${formatCount(allGroups.length)} at the top.`}</p>
                )}
              </section>
              {report.customExtraction?.rules?.length > 0 && (
                <Suspense fallback={null}>
                  <ExtractionPanel extraction={report.customExtraction} />
                </Suspense>
              )}
              {["ready", "empty"].includes(crawlInventory?.status) && (
                <CrawlInventoryPanel inventory={crawlInventory} />
              )}
              {renderedCrawlScale?.status === "ready" && <RenderedCrawlScalePanel plan={renderedCrawlScale} />}
              {crawlIntelligence?.status === "ready" && <CrawlIntelligencePanel audit={crawlIntelligence} />}
              {report.url && pageSummaries.length > 1 && (
                <Suspense fallback={null}>
                  <SegmentsPanel pages={pageSummaries} report={report} />
                </Suspense>
              )}
              {report.performance && <PerformancePanel performance={report.performance} />}
              {["ready", "empty"].includes(resourceWaterfall?.status) && (
                <ResourceWaterfallPanel waterfall={resourceWaterfall} />
              )}
              {report.id && !report.teaser && (
                <Suspense fallback={null}>
                  <ReportConnections host={hostKey(report.url)} reportId={report.id} />
                </Suspense>
              )}
              {report.pages?.length > 0 && newLook && (
                <div className="section-heading rnl-proof-head">
                  <h2>Raw HTML and the loaded page</h2>
                  <p>What each page sends before scripts run, next to what a browser ends up showing.</p>
                </div>
              )}
              {report.pages?.length > 0 && (
                <section className="proof-grid" aria-label="Page evidence">
                  {report.pages.map((page) => (
                    <PageProof key={page.url} page={page} />
                  ))}
                </section>
              )}
            </TabPanel>

            {insightPanels.length > 0 && (
              <TabPanel name="insights" view={newLook}>
                <Suspense fallback={newLook ? <InsightsViewShape id={report.id} /> : null}>
                  <InsightsReady panels={insightPanels} report={original}>
                    {newLook ? <InsightsOverviewNew panels={insightPanels} report={original} /> : insightPanels}
                  </InsightsReady>
                </Suspense>
              </TabPanel>
            )}

            <TabPanel name="share" view={newLook}>
              {newLook ? (
                <ShareTabNew focusCreateLink={clientLinkFocus} report={report} />
              ) : (
                <>
                  <ClientReportPanel focusCreateLink={clientLinkFocus} report={report} />
                  <Suspense fallback={null}>
                    <AgencyKitPanel report={report} />
                  </Suspense>
                  <ScoreBadgePanel report={report} />
                </>
              )}
            </TabPanel>
          </>
        </ReportTabs>
      </ReportViewScope>
    </div>
  );
}

function urlPath(url) {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return String(url || "/");
  }
}

const SEVERITY_FILTERS = [
  { key: "all", label: "All" },
  { key: "critical", label: "Critical" },
  { key: "warning", label: "Warnings" },
  { key: "notice", label: "Notices" }
];

const NUMBER_WORDS = ["", "one", "two", "three", "four", "five"];
const SEVERITY_WORDS = [
  ["critical", "critical"],
  ["warning", "warnings"],
  ["notice", "notices"]
];

/** @param {any[]} issues @param {string} wanted the address's problem: a finding's id or its pattern key
 * @returns {string} the key of the problem to show, "" when the address names none of them */
function linkedProblem(issues, wanted) {
  if (!wanted) return "";
  const match = issues.find((issue) => issue.id === wanted || issuePatternKey(issue.title) === wanted);
  return match ? issuePatternKey(match.title) : "";
}

const tabPanelProps = (key, view = false) => ({
  id: `report-panel-${key}`,
  role: view ? "region" : "tabpanel",
  "aria-labelledby": view ? `report-view-${key}` : `report-tab-${key}`
});

const NO_VIEWS = [];

/** @type {import("react").Context<string>} */
const OpenView = createContext("");

/** @param {string} hash the address's hash without its # @param {string[]} keys the report's tabs and views
 * @param {string} last the tab or view open before @returns {string} the tab or view the address opens: its own key, the
 *   tab or view that holds an in-panel anchor such as #client-summary or #insight-<key>, or, for any other hash, the one
 *   already open */
function resolveReportView(hash, keys, last) {
  const anchored = anchorView(hash);
  if (anchored && keys.includes(anchored)) return anchored;
  if (keys.includes(hash)) return hash;
  return hash ? last : keys[0];
}

/** @typedef {{ active: string, shown: string, views: string[], hash: string }} ReportViewState */

/** @type {import("react").Context<ReportViewState>} */
const ReportViewContext = createContext(
  /** @type {ReportViewState} */ ({ active: "", shown: "", views: [], hash: "" })
);

/** @param {{ keys: string[], views: string[], children: import("react").ReactNode }} props
 * @description Decides, in one place, which tab or view of the report is open. `active` follows the address at once,
 *   for the tab row's selected state; `shown` is the same value deferred, and drives everything that draws a view: the
 *   report's header and summary, the view's own heading and the panels. So those always change together, in a render
 *   that never holds up the click's next paint. It follows the address on its own, so a switch doesn't draw the whole
 *   report again. */
function ReportViewScope({ keys, views, children }) {
  const hash = useLocationSelector((location) => location.hash.slice(1));
  const [last, setLast] = useState(keys[0]);
  const active = resolveReportView(hash, keys, last);
  if (active !== last) setLast(active);
  const shown = useDeferredValue(active);
  const state = useMemo(() => ({ active, shown, views, hash }), [active, shown, views, hash]);
  return <ReportViewContext.Provider value={state}>{children}</ReportViewContext.Provider>;
}

/** @param {{ children: import("react").ReactNode }} props
 * @description Parts of the report page that stay behind while one of its own views (Repair board, Insights, Share) is
 *   open. They leave and come back in the same render as the view's panels. */
function ReportOnly({ children }) {
  const { shown, views } = useContext(ReportViewContext);
  return views.includes(shown) ? null : children;
}

/** @param {{ report: Record<string, any>, panels: import("react").ReactNode, children: import("react").ReactNode }} props
 *   panels is the list of Insights panels whose code is asked for, whether children draws them as they are or inside
 *   the new look's overview
 * @description The Insights panels, held back while open until every panel's own data and code are in, all asked for
 *   at once, so they reveal together (one Suspense boundary above) and as soon as the slowest request answers. Hidden,
 *   they draw at once and ask for their code; the idle warm-up fills their data before the view opens. */
function InsightsReady({ report, panels, children }) {
  const queryClient = useQueryClient();
  const code = insightPanelCode(report, panels);
  if (useContext(OpenView) === "insights") use(insightsDrawn(queryClient, report, code));
  return children;
}

/** @param {() => void} move
 * @description Runs a focus move at once, or once every modal dialog has closed: the page behind one is inert, and a
 *   drawer whose panel a switch just hid closes only after that switch is drawn. */
function onceNoModal(move) {
  const modal = document.querySelector("dialog:modal");
  if (modal) modal.addEventListener("close", () => onceNoModal(move), { once: true });
  else move();
}

/** @param {Element} node */
function whollyOnScreen(node) {
  const box = node.getBoundingClientRect();
  return box.height > 0 && box.top >= 0 && box.bottom <= window.innerHeight;
}

/** @description One report view. Views that aren't open draw at idle priority with their effects paused, so the open
 *   view draws first and a view you open next is ready and keeps its state. The open view comes from the tabs above
 *   by context, so a switch changes only which view shows, and leaves each view's own tree as it was. The tab row
 *   answers the click at once and the views follow in a deferred render, so revealing a large view never holds up the
 *   click's next paint. */
function TabPanel({ name, view = false, children }) {
  const open = useContext(OpenView) === name;
  return (
    <div className="report-tab-panel" hidden={!open} {...tabPanelProps(name, view)}>
      <Activity mode={open ? "visible" : "hidden"}>{children}</Activity>
    </div>
  );
}

function ChangeSinceLastCheck({ delta, score, onDetails, onShare }) {
  const summary = delta.summary || {};
  const scoreDelta = Number(summary.scoreDelta || 0);
  const fixed = Number(summary.fixedIssuesCount || 0);
  const added = Number(summary.newIssuesCount || 0);
  const milestone = scoreDelta > 0 ? [100, 90].find((mark) => score >= mark && score - scoreDelta < mark) : undefined;
  const tone = milestone
    ? "win"
    : scoreDelta > 0 || (fixed > 0 && added === 0)
      ? "up"
      : scoreDelta < 0 || added > fixed
        ? "down"
        : "flat";
  const headline =
    milestone === 100
      ? `A perfect 100. Up ${scoreDelta} since your last check`
      : milestone
        ? `You crossed 90. Up ${scoreDelta} since your last check`
        : scoreDelta > 0
          ? `Score up ${scoreDelta} since your last check`
          : scoreDelta < 0
            ? `Score down ${Math.abs(scoreDelta)} since your last check`
            : "Score unchanged since your last check";
  return (
    <section className={`report-change ${tone}`} aria-label="Change since your last check">
      <strong>
        {milestone && (
          <span aria-hidden="true" className="report-change-mark">
            ★
          </span>
        )}
        {headline}
      </strong>
      <span>{`${fixed} fixed · ${added} new`}</span>
      <button className="report-change-link" onClick={onDetails} type="button">
        See what changed
      </button>
      {(tone === "win" || tone === "up") && scoreDelta > 0 && (
        <button className="report-change-link" onClick={onShare} type="button">
          Share this win
        </button>
      )}
    </section>
  );
}

function ReportTabs({
  tabs,
  children,
  selectRef,
  aside,
  newLook = false,
  reportLabel = "Report",
  viewMeta = "",
  viewActions = null,
  openFirst = ""
}) {
  const crumbSlot = useContext(BreadcrumbSlot);
  const keys = tabs.map((tab) => tab.key);
  const location = useLocation();
  const navigate = useNavigate();
  const { active, shown: shownView, hash: fromHash } = useContext(ReportViewContext);
  const [backTo, setBackTo] = useState(keys[0]);
  const anchorTab = ANCHOR_TABS[fromHash];
  const isView = (key) => newLook && Boolean(tabs.find((tab) => tab.key === key)?.extra);
  if (!isView(active) && active !== backTo) setBackTo(active);
  const listRef = useSelectedTabVisible(active);
  const viewRef = useRef(null);
  const focusNext = useRef("");
  const byShortcut = useRef(false);
  const view = isView(shownView) ? tabs.find((tab) => tab.key === shownView) : null;
  const inShell = crumbSlot !== undefined;
  const ViewHeading = inShell ? "h1" : "h2";

  const offsets = useRef(/** @type {Record<string, number>} */ ({}));
  const lastShown = useRef(shownView);
  const placeOf = (key) => (isView(key) ? key : "");
  useLayoutEffect(() => {
    if (placeOf(active) !== placeOf(shownView)) offsets.current[placeOf(shownView)] = window.scrollY;
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const heldAt = useRef(/** @type {number | null} */ (null));
  const revealNext = useRef(/** @type {(() => void) | null} */ (null));
  useLayoutEffect(() => {
    const jump = revealNext.current;
    revealNext.current = null;
    if (jump) jump();
    else if (heldAt.current !== null) window.scrollTo(0, heldAt.current);
    heldAt.current = null;
  }, [shownView]);

  /** @param {string} key a tab @param {boolean} shortcut whether a keyboard shortcut asked for it
   * @param {boolean} [fromView] a view was just left: the page stays where the report was left, and where the tab is off
   *   screen there the menu that opens views takes focus if it is on screen */
  function focusTab(key, shortcut, fromView = false) {
    const tab = listRef.current?.querySelector(`#report-tab-${key}`);
    const menu = /** @type {HTMLElement | null} */ (document.querySelector(".report-header .report-menu-button"));
    const back = fromView && !shortcut;
    if (back && menu && tab && !whollyOnScreen(tab) && whollyOnScreen(menu)) return menu.focus({ preventScroll: true });
    if (shortcut) focusArrival(tab, true);
    else tab?.focus({ preventScroll: true });
    if (!back) tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  useLayoutEffect(() => {
    const left = lastShown.current;
    lastShown.current = shownView;
    if (placeOf(left) === placeOf(shownView)) return;
    const kept = offsets.current[placeOf(shownView)] ?? 0;
    window.scrollTo(0, isView(shownView) && location.type !== "POP" ? 0 : kept);
    if (isView(shownView) || (focusNext.current !== shownView && location.type !== "POP")) return;
    focusNext.current = "";
    const shortcut = location.type !== "POP" && byShortcut.current;
    onceNoModal(() => focusTab(shownView, shortcut, isView(left)));
  });

  useEffect(() => {
    const target = focusNext.current;
    if (!target || target !== active) return;
    const shortcut = byShortcut.current;
    if (isView(target)) {
      if (shownView !== target) return;
      focusNext.current = "";
      onceNoModal(() => {
        if (!document.getElementById(`report-panel-${target}`)?.contains(document.activeElement))
          focusArrival(viewRef.current, shortcut);
      });
    } else if (!isView(shownView)) {
      focusNext.current = "";
      onceNoModal(() => focusTab(target, shortcut));
    }
  });

  const arrival = view && !anchorView(fromHash) && shownView === active && location.type === "POP" ? location : null;
  useFocusRequest(arrival, () => focusInPlace(viewRef.current, { reveal: false }));
  const headingAsked = useRef(Boolean(location.state?.focusHeading));
  useEffect(() => {
    if (!headingAsked.current || (isView(active) && !viewRef.current)) return;
    headingAsked.current = false;
    const focused = document.activeElement;
    if (view && (!focused || focused === document.body || focused.id === "app-main"))
      focusInPlace(viewRef.current, { reveal: false });
  });

  function select(key, focus = false, shortcut = false) {
    const arrive = () => (isView(key) ? focusArrival(viewRef.current, shortcut) : focusTab(key, shortcut));
    if (shortcut && key === active && dismissSidePanel(() => window.requestAnimationFrame(arrive))) return;
    const hash = key === keys[0] ? "" : `#${key}`;
    const opensView = isView(key) && !isView(active);
    if (newLook && key !== active && !isView(key) && !isView(active)) heldAt.current = window.scrollY;
    navigate(`${window.location.pathname}${window.location.search}${hash}`, {
      replace: !opensView,
      state: opensView ? { ...location.state, reportView: true } : location.state
    });
    if (key === active) {
      if (focus) focusTab(key, shortcut);
    } else if (isView(key) || focus) {
      focusNext.current = key;
      byShortcut.current = shortcut;
    }
  }

  function leaveView() {
    if (location.state?.reportView) {
      focusNext.current = backTo;
      byShortcut.current = false;
      window.history.back();
    } else select(backTo, true);
  }

  const shown = tabs.filter((tab) => !tab.extra || (!newLook && tab.key === active));
  const shownKeys = shown.map((tab) => tab.key);

  useEffect(() => {
    if (!anchorTab) return undefined;
    return revealAnchor(fromHash);
  }, [anchorTab, fromHash]);

  const [landOnTabs] = useState(
    () =>
      !location.returned &&
      keys.includes(fromHash) &&
      !isView(fromHash) &&
      !new URLSearchParams(location.search).get("page")
  );
  useLayoutEffect(() => {
    if (!landOnTabs) return undefined;
    return keepPlaced(() => {
      listRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
      return window.scrollY < document.documentElement.scrollHeight - window.innerHeight - 1;
    });
  }, [landOnTabs, listRef]);

  const openedFirst = useRef(false);
  useEffect(() => {
    if (openedFirst.current || !openFirst) return;
    openedFirst.current = true;
    if (!location.hash) select(openFirst);
  });

  const listed = JSON.stringify(tabs.map((tab) => ({ key: tab.key, label: (newLook && tab.title) || tab.label })));
  useEffect(() => publishReportTabs(JSON.parse(listed)), [listed]);

  useEffect(() => {
    function onTab(event) {
      if (event instanceof CustomEvent && keys.includes(event.detail)) select(event.detail, true, true);
    }
    window.addEventListener("report:tab", onTab);
    return () => window.removeEventListener("report:tab", onTab);
  });

  useEffect(() => {
    selectRef.current = (key, arrive) => {
      if (!keys.includes(key)) return;
      const jump =
        arrive ||
        (() => {
          const tab = /** @type {HTMLElement | null | undefined} */ (
            listRef.current?.querySelector(`#report-tab-${key}`)
          );
          tab?.focus({ preventScroll: true });
          reveal(listRef.current, "start");
        });
      const later = !isView(key) && key !== shownView;
      if (later) revealNext.current = jump;
      select(key);
      if (!later && !isView(key)) jump();
    };
  });

  function onKeyDown(event) {
    const index = shownKeys.indexOf(active);
    const next =
      event.key === "ArrowRight"
        ? shownKeys[(index + 1) % shownKeys.length]
        : event.key === "ArrowLeft"
          ? shownKeys[(index - 1 + shownKeys.length) % shownKeys.length]
          : event.key === "Home"
            ? shownKeys[0]
            : event.key === "End"
              ? shownKeys[shownKeys.length - 1]
              : null;
    if (!next) return;
    event.preventDefault();
    select(next, true);
  }

  return (
    <>
      <div className="report-tabs-row" hidden={Boolean(view)}>
        <div className="report-tabs" role="tablist" aria-label="Report sections" ref={listRef}>
          {shown.map((tab) => (
            <button
              aria-controls={`report-panel-${tab.key}`}
              aria-selected={active === tab.key}
              id={`report-tab-${tab.key}`}
              key={tab.key}
              onClick={() => select(tab.key)}
              onKeyDown={onKeyDown}
              role="tab"
              tabIndex={active === tab.key || (view && tab.key === shownKeys[0]) ? 0 : -1}
              type="button"
            >
              {tab.label}
              {Number.isFinite(tab.count) && tab.count > 0 && (
                <span className="report-tab-count">{formatCount(tab.count)}</span>
              )}
            </button>
          ))}
        </div>
        {aside?.(active)}
      </div>
      {view &&
        crumbSlot &&
        createPortal(
          <>
            <span aria-hidden="true" className="app-breadcrumb-sep">
              /
            </span>
            <a
              href={`${location.pathname}${location.search}`}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                leaveView();
              }}
            >
              {reportLabel}
            </a>
          </>,
          crumbSlot
        )}
      {view && (
        <div className="rr5-view-head">
          <div className="rr5-view-title">
            {!inShell && (
              <button className="rr5-view-back" onClick={leaveView} type="button">
                <span aria-hidden="true">←</span> Back to report
              </button>
            )}
            <ViewHeading id={`report-view-${view.key}`} ref={viewRef} tabIndex={-1}>
              {view.title || view.label}
            </ViewHeading>
            {viewMeta && <p className="rr5-view-meta">{viewMeta}</p>}
          </div>
          {viewActions?.(view.key)}
        </div>
      )}
      <OpenView.Provider value={shownView}>{children}</OpenView.Provider>
    </>
  );
}
