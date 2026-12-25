import { warmRepairBoard } from "./repair-board-data.js";
import {
  agencyProposalsQuery,
  aiFixesQuery,
  callRailReportQuery,
  clientSummaryQuery,
  clientToolsQuery,
  contentInventoryQuery,
  contentScoreQuery,
  dataAssetsQuery,
  fixKitQuery,
  fixPullRequestsQuery,
  gitHubConnectionQuery,
  gitLabMergeRequestsQuery,
  metaTemplatesQuery,
  postStacksQuery,
  powerLinksQuery,
  proofQuery,
  publishAccountsQuery,
  reportsPageQuery,
  researchQuery,
  reviewRequestsQuery,
  reviewSourcesQuery,
  scoreBadgeQuery,
  scoreStepsQuery,
  serpInsightsQuery,
  trackersQuery
} from "./report-view-queries.js";
import { queryKeys } from "../../lib/queries.js";
import { panelCode } from "./panel-code.js";

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {string} reportId
 * @returns {Promise<unknown>} the Repair board's panels beside the list, data and code: AI-written fixes and templates
 *   once the CMS panel is unlocked, the code hosts once the fix files are, and the bulk bar */
async function warmRepairPanels(queryClient, reportId) {
  const ensure = (/** @type {any} */ options) => queryClient.ensureQueryData(options);
  const [fixKit] = await Promise.all([ensure(fixKitQuery(reportId)), warmRepairBoard(queryClient, reportId)]);
  const cms = /** @type {any} */ (queryClient.getQueryData(queryKeys.cmsFixes(reportId)));
  const codeHosts = Boolean(fixKit?.unlocked && fixKit.manifest);
  return Promise.allSettled([
    cms?.unlocked && ensure(aiFixesQuery(reportId)),
    cms?.unlocked && ensure(metaTemplatesQuery(reportId)),
    cms?.unlocked && import("./AiFixesPanel.jsx"),
    cms?.unlocked && import("./MetaTemplates.jsx"),
    codeHosts && import("./GitHubPullRequest.jsx"),
    codeHosts && import("./GitLabMergeRequest.jsx"),
    codeHosts &&
      ensure(gitHubConnectionQuery()).then((github) => github?.configured && ensure(fixPullRequestsQuery(reportId))),
    codeHosts && ensure(gitLabMergeRequestsQuery(reportId)),
    codeHosts && ensure(trackersQuery()),
    import("./BulkBar.jsx")
  ]);
}

const ready = (/** @type {any} */ audit) => audit?.status === "ready";

/** @param {Record<string, any>} report
 * @returns {any[]} the queries of the Insights panels this report shows that load their own data, under
 *   the same conditions the view uses to show them */
function insightQueries(report) {
  const reportId = report.id;
  const rankTracking = report.rankTracking || report.rank_tracking;
  const localDepth = report.localDepth || report.local_depth;
  const showLocalDepth = ready(localDepth) || ready(report.localSeoAudit);
  const keywordRankAudit = report.keywordRankAudit || report.keyword_rank_audit;
  const searchOpportunities = report.searchOpportunities || report.search_opportunities;
  return [
    proofQuery(reportId),
    postStacksQuery(reportId),
    publishAccountsQuery(),
    callRailReportQuery(reportId),
    contentScoreQuery(reportId),
    contentInventoryQuery(reportId),
    researchQuery(reportId),
    reportsPageQuery(),
    dataAssetsQuery(reportId),
    reviewRequestsQuery(reportId),
    !showLocalDepth && reviewSourcesQuery(reportId),
    ready(rankTracking) && serpInsightsQuery(reportId),
    (ready(keywordRankAudit) || ready(searchOpportunities)) && powerLinksQuery(reportId)
  ].filter(Boolean);
}

/** @type {WeakMap<object, Promise<unknown> & { status?: string, value?: unknown }>} */
const insightsWarmed = new WeakMap();

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {Record<string, any>} report
 * @returns {Promise<unknown>} settles once every Insights panel's own data is in the cache. One promise per report, the
 *   same for the warm-up and the view, and marked fulfilled once it settles, so the view can wait on it with use() and
 *   draw at once when the warm-up has already finished. */
export function warmInsights(queryClient, report) {
  let warmed = insightsWarmed.get(report);
  if (!warmed) {
    warmed = markSettled(
      Promise.allSettled(insightQueries(report).map((options) => queryClient.ensureQueryData(options)))
    );
    insightsWarmed.set(report, warmed);
  }
  return warmed;
}

/** @param {Promise<unknown>} settling @returns {Promise<unknown> & { status?: string, value?: unknown }} the same
 *   promise, marked fulfilled once it settles, so use() reads it at once from then on */
function markSettled(settling) {
  settling.then((value) => Object.assign(settling, { status: "fulfilled", value }));
  return settling;
}

/** @typedef {Promise<unknown> & { status?: string, value?: unknown }} Marked */

/** @type {WeakMap<object, Marked>} */
const insightsCode = new WeakMap();

/** @param {Record<string, any>} report @param {import("react").ReactNode} panels the Insights panels the view lists
 * @returns {Marked} settles once the code of every lazy panel among them is in, all asked for at once. One promise per
 *   report, marked fulfilled once it settles. */
export function insightPanelCode(report, panels) {
  let code = insightsCode.get(report);
  if (!code) {
    code = markSettled(panelCode(panels));
    insightsCode.set(report, code);
  }
  return code;
}

/** @type {WeakMap<object, Marked>} */
const insightsDrawable = new WeakMap();

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {Record<string, any>} report
 * @param {Marked} code the panels' code, from insightPanelCode
 * @returns {Promise<unknown>} settles once every Insights panel can draw: its own data in the cache and its code in, asked for
 *   side by side, so a cold Insights waits for the slowest request rather than for each panel's code in turn. When both
 *   are already in (after the idle warm-up), it is fulfilled from the start, so the view draws without waiting. */
export function insightsDrawn(queryClient, report, code) {
  let drawn = insightsDrawable.get(report);
  if (!drawn) {
    const parts = /** @type {Marked[]} */ ([warmInsights(queryClient, report), code]);
    drawn = parts.every((part) => part.status === "fulfilled")
      ? Object.assign(Promise.resolve(), { status: "fulfilled", value: undefined })
      : markSettled(Promise.all(parts));
    insightsDrawable.set(report, drawn);
  }
  return drawn;
}

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {Record<string, any>} report
 * @returns {Promise<unknown>} fetches what each of the report's views asks for when it opens (the Repair board's panels,
 *   History, Share and the Insights panels), under the same queries the views use, so a view opened after the warm-up draws complete at once. Data
 *   already cached is kept, and a request that fails is left for its view to retry and explain. */
export function prefetchReportViews(queryClient, report) {
  const reportId = report?.id;
  if (!reportId || report.teaser) return Promise.resolve();
  const ensure = (/** @type {any} */ options) => queryClient.ensureQueryData(options);
  return Promise.allSettled([
    warmRepairPanels(queryClient, reportId),
    ensure(scoreStepsQuery(reportId)),
    ensure(clientToolsQuery(reportId)).then((tools) => tools?.agencyActive && ensure(agencyProposalsQuery())),
    ensure(clientSummaryQuery(reportId)),
    ensure(scoreBadgeQuery(reportId)),
    warmInsights(queryClient, report)
  ]);
}

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {Record<string, any>} report
 * @param {() => void} onReady called once the views' data is in place
 * @returns {() => void} stops waiting
 * @description Runs prefetchReportViews once the browser is idle, after the open view has drawn, so the warm-up never
 *   competes with what the person is looking at. */
export function prefetchReportViewsWhenIdle(queryClient, report, onReady) {
  let live = true;
  const run = () => prefetchReportViews(queryClient, report).then(() => live && onReady());
  const handle = window.requestIdleCallback ? window.requestIdleCallback(run) : window.setTimeout(run, 1);
  return () => {
    live = false;
    if (window.cancelIdleCallback && window.requestIdleCallback) window.cancelIdleCallback(handle);
    else window.clearTimeout(handle);
  };
}
