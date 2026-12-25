import { siteFramework } from "../../shared/ai-fix-prompt.js";
import { fixTopic, frameworkGuide, verifyCommand, whereToFix } from "../../shared/fix-guidance.js";
import { keyPageWatchSummary } from "../../shared/key-page-watch.js";
import { scheduleClientResponse } from "./client-reports.js";
import { crawlDepthSummary } from "../../shared/crawl-depth.js";
import { fixRequestStatusLabel, repairDeliveryReadiness } from "../../shared/fulfillment.js";
import { keywordRowsSummary } from "../../shared/keyword-rank-audit.js";
import { localSeoInputSummary } from "../../shared/local-seo-audit.js";
import { apiRepairQueueStatusResponse, apiRepairQueueSummary } from "../../shared/repair-queue.js";
import { renderedCrawlTargetSummary } from "../../shared/rendered-crawl-scale.js";
import { teaserArea } from "../../shared/report-teaser.js";
import { parseJson, safeHostname, scheduleCadenceLabel } from "./text.js";
import { apiServedError } from "../../shared/served-error.js";

/** @typedef {string | null | undefined} Text A text column, which may be NULL */
/** @typedef {number | string | null | undefined} Num A numeric column */
/** @typedef {{ id?: Text, status?: Text, target_url?: Text, target_host?: Text, competitor_urls_json?: Text, backlink_rows_json?: Text, local_seo_input_json?: Text, keyword_rows_json?: Text, rendered_crawl_target?: Num, extraction_rules_json?: Text, max_pages?: Num, progress_pages?: Num, progress_critical?: Num, progress_warnings?: Num, busy_retries?: Num, busy_since?: Text, report_id?: Text, schedule_id?: Text, error?: Text, created_at?: Text, updated_at?: Text, started_at?: Text, completed_at?: Text, expires_at?: Text }} AuditJobRow An audit_jobs row */
/** @typedef {{ id?: Text, status?: Text, target_url?: Text, target_host?: Text, max_pages?: Num, interval_days?: Num, next_run_at?: Text, last_run_at?: Text, last_job_id?: Text, last_report_id?: Text, last_error?: Text, created_at?: Text, updated_at?: Text, paused_at?: Text, uptime_status?: Text, uptime_checked_at?: Text, uptime_down_since?: Text, uptime_last_error?: Text, domain_expires_at?: Text, cert_expires_at?: Text, expiry_checked_at?: Text, [column: string]: unknown }} AuditScheduleRow An audit_schedules row; the client report and key page columns are read by their own helpers */
/** @typedef {{ id?: Text, host?: Text, status?: Text, verification_method?: Text, verification_token?: Text, verified_at?: Text, last_checked_at?: Text, created_at?: Text, updated_at?: Text }} SiteClaimRow A site_claims row */
/** @typedef {{ id?: string, severity?: string, title?: string, pageUrl?: string, pageLabel?: string, evidence?: string, why?: string, fix?: string, acceptance?: string, snippet?: unknown, confidence?: string, source?: string }} ReportFinding */
/** @typedef {{ framework: ReturnType<typeof siteFramework>, guide: ReturnType<typeof frameworkGuide>, url: string }} IssueFixContext */
/** @typedef {import("../../shared/repair-queue.js").RepairItemLike} RepairItemLike */
/** @typedef {{ id?: string, url?: string, score?: number, summary?: { maxPages?: unknown }, findings?: ReportFinding[], pages?: { resourceWaterfall?: unknown }[], pageSummaries?: unknown, repairPlan?: unknown, repairBrief?: unknown, reportPath?: string, reportUrl?: string, scannedAt?: string, createdAt?: string, retention?: { expiresAt?: string }, [section: string]: unknown }} SavedReport A saved audit report; its many optional sections pass through as they are */
/** @typedef {{ id?: Text, status?: string, target_url?: Text, target_host?: Text, score?: Num, issue_count?: Num, checkout_session_id?: Text, customer_note?: Text, delivery_url?: Text, final_report_id?: Text, in_progress_at?: Text, delivered_at?: Text, paid_at?: Text, due_at?: Text, next_update_at?: Text, status_reason?: Text, is_test?: Num | boolean, refunded_at?: Text, before_after_summary_json?: Text, created_at?: Text, updated_at?: Text, report_id?: Text }} FixRequestRow A fix_requests row */
/** @typedef {{ id?: Text, fix_request_id?: Text, report_id?: Text, issue_id?: Text, issue_title?: Text, target_url?: Text, target_host?: Text, severity?: Text, source?: Text, priority?: Num, execution_mode?: Text, approval_status?: Text, delivery_status?: Text, generated_title?: Text, generated_summary?: Text, proof_json?: Text, proposal_json?: Text, acceptance_json?: Text, owner_note?: Text, delivery_url?: Text, final_report_id?: Text, approved_at?: Text, dismissed_at?: Text, delivered_at?: Text, created_at?: Text, updated_at?: Text }} RepairProposalRow A repair_proposals row */

/** @param {AuditJobRow} [row] */
function auditJobResponse(row = {}) {
  const reportId = row.report_id || "";
  return {
    id: row.id || "",
    status: row.status || "queued",
    targetUrl: row.target_url || "",
    targetHost: row.target_host || safeHostname(row.target_url || ""),
    competitorUrls: parseJson(row.competitor_urls_json, []),
    backlinkRowsCount: parseJson(row.backlink_rows_json, []).length,
    localSeoInput: localSeoInputSummary(parseJson(row.local_seo_input_json, { enabled: false })),
    keywordRowsInput: keywordRowsSummary(parseJson(row.keyword_rows_json, [])),
    renderedCrawlTarget: renderedCrawlTargetSummary(row.rendered_crawl_target || 0),
    maxPages: Number(row.max_pages || 10),
    pagesDone: Number(row.progress_pages || 0),
    criticalSoFar: Number(row.progress_critical || 0),
    warningsSoFar: Number(row.progress_warnings || 0),
    crawlDepth: crawlDepthSummary(row.max_pages || 10),
    busyRetries: Number(row.busy_retries || 0),
    busySince: row.busy_since || "",
    reportId,
    scheduleId: row.schedule_id || "",
    reportPath: reportId ? `/beta/reports/${reportId}` : "",
    error: row.error || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    startedAt: row.started_at || "",
    completedAt: row.completed_at || "",
    expiresAt: row.expires_at || ""
  };
}

/** @param {AuditScheduleRow} [row] */
function auditScheduleResponse(row = {}) {
  const reportId = row.last_report_id || "";
  return {
    id: row.id || "",
    status: row.status || "active",
    targetUrl: row.target_url || "",
    targetHost: row.target_host || safeHostname(row.target_url || ""),
    maxPages: Number(row.max_pages || 10),
    intervalDays: Number(row.interval_days || 7),
    cadenceLabel: scheduleCadenceLabel(row.interval_days || 7),
    nextRunAt: row.next_run_at || "",
    lastRunAt: row.last_run_at || "",
    lastJobId: row.last_job_id || "",
    lastReportId: reportId,
    lastReportPath: reportId ? `/beta/reports/${reportId}` : "",
    lastError: row.last_error || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    pausedAt: row.paused_at || "",
    ...scheduleClientResponse(row),
    uptime: {
      status: row.uptime_status || "",
      checkedAt: row.uptime_checked_at || "",
      downSince: row.uptime_down_since || "",
      lastError: row.uptime_status === "down" ? row.uptime_last_error || "" : ""
    },
    keyPages: keyPageWatchSummary(row),
    expiry: {
      domainExpiresAt: row.domain_expires_at || "",
      certExpiresAt: row.cert_expires_at || "",
      checkedAt: row.expiry_checked_at || ""
    }
  };
}

/** @param {SiteClaimRow} [row] */
const apiProjectResponse = (row = {}) => ({
  id: row.id || "",
  host: row.host || "",
  status: row.status || "pending",
  verification_method: row.verification_method || "",
  verified_at: row.verified_at || "",
  created_at: row.created_at || "",
  updated_at: row.updated_at || "",
  verification: siteClaimInstructions(row)
});

/** @param {AuditJobRow} [row] */
function apiAuditResponse(row = {}) {
  const reportId = row.report_id || "";
  return {
    audit_id: row.id || "",
    status: apiAuditStatus(row.status),
    url: row.target_url || "",
    target_host: row.target_host || safeHostname(row.target_url || ""),
    competitor_urls: parseJson(row.competitor_urls_json, []),
    backlink_rows_count: parseJson(row.backlink_rows_json, []).length,
    local_seo_input: localSeoInputSummary(parseJson(row.local_seo_input_json, { enabled: false })),
    keyword_rows_input: keywordRowsSummary(parseJson(row.keyword_rows_json, [])),
    rendered_crawl_target: renderedCrawlTargetSummary(row.rendered_crawl_target || 0),
    extraction_rules: parseJson(row.extraction_rules_json, []),
    max_pages: Number(row.max_pages || 10),
    crawl_depth: crawlDepthSummary(row.max_pages || 10),
    report_id: reportId,
    report_url: reportId ? `/v1/audits/${row.id}/report` : "",
    issues_url: reportId ? `/v1/audits/${row.id}/issues` : "",
    error: row.error || "",
    created_at: row.created_at || "",
    updated_at: row.updated_at || "",
    started_at: row.started_at || "",
    completed_at: row.completed_at || ""
  };
}

/** @param {Text} [status] */
function apiAuditStatus(status = "") {
  if (status === "completed") return "complete";
  return status || "queued";
}

/** @param {{ url?: string }} [report] @returns {IssueFixContext} */
function issueFixContext(report = {}) {
  const framework = siteFramework(report);
  return { framework, guide: frameworkGuide(framework), url: report.url || "" };
}

/** @param {ReportFinding} [finding] @param {RepairItemLike | null} [repairQueueItem] @param {Partial<IssueFixContext>} [context] */
function apiIssueResponse(finding = {}, repairQueueItem = null, context = {}) {
  const repairQueue = repairQueueItem ? { ...apiRepairQueueStatusResponse(repairQueueItem), unavailable: false } : null;
  const topic = fixTopic(finding.title);
  return {
    id: finding.id || "",
    severity: finding.severity || "notice",
    title: finding.title || "",
    area: teaserArea(finding.title),
    page_url: finding.pageUrl || "",
    page_label: finding.pageLabel || "",
    evidence: finding.evidence || "",
    why: finding.why || "",
    fix: finding.fix || "",
    acceptance: finding.acceptance || "",
    snippet: String(finding.snippet || "").slice(0, 8000),
    fix_location: whereToFix(topic, context.guide),
    verify_command: verifyCommand(topic, finding.pageUrl || context.url || ""),
    confidence: finding.confidence || "verified",
    source: finding.source || "",
    repair_queue: repairQueue
  };
}

/** @param {SavedReport} [report] @param {{ repairQueueItems?: (RepairItemLike & { issueId?: string })[] }} [options] */
function apiReportResponse(report = {}, options = {}) {
  const repairQueueItems = Array.isArray(options.repairQueueItems) ? options.repairQueueItems : [];
  const queueByIssue = new Map(repairQueueItems.map((item) => [item.issueId, item]));
  const repairQueue = repairQueueItems.length
    ? { ...apiRepairQueueSummary(repairQueueItems), unavailable: false }
    : null;
  const fixContext = issueFixContext(report);
  return {
    id: report.id || "",
    url: report.url || "",
    score: report.score || 0,
    served_error: apiServedError(report),
    summary: report.summary || {},
    crawl_depth: report.crawlDepth || crawlDepthSummary(report.summary?.maxPages || 10),
    crawl_inventory: report.crawlInventory || null,
    rendered_crawl_scale: report.renderedCrawlScale || null,
    crawl_intelligence: report.crawlIntelligence || null,
    report_delta: report.reportDelta || null,
    segment_baseline: report.segmentBaseline || null,
    carbon: report.carbon || null,
    performance: report.performance || null,
    resource_waterfall: report.resourceWaterfall || report.pages?.[0]?.resourceWaterfall || null,
    competitor_benchmark: report.competitorBenchmark || null,
    backlink_audit: report.backlinkAudit || null,
    local_seo_audit: report.localSeoAudit || null,
    keyword_rank_audit: report.keywordRankAudit || null,
    keyword_ideas: report.keywordIdeas || null,
    link_profile: report.linkProfile || null,
    rank_tracking: report.rankTracking || null,
    local_rank_grid: report.localRankGrid || null,
    review_request: report.reviewRequest || null,
    crux_history: report.cruxHistory || null,
    paid_ads: report.paidAds || null,
    local_seo_pack: report.localSeoPack || null,
    local_depth: report.localDepth || null,
    multi_location: report.multiLocation || null,
    search_performance: report.searchPerformance || null,
    update_impact: report.updateImpact || null,
    service_city: report.serviceCity || null,
    authority_target: report.authorityTarget || null,
    bing_organic: report.bingOrganic || null,
    consent_gap: report.consentGap || null,
    search_opportunities: report.searchOpportunities || null,
    platform_seo_audit: report.platformSeoAudit || null,
    store_markup: report.storeMarkup || null,
    vertical_audit: report.verticalAudit || null,
    visual_search: report.visualSearch || null,
    search_forecast: report.searchForecast || null,
    ai_answer_readiness: report.aiAnswerReadiness || null,
    growth_opportunities: report.growthOpportunities || null,
    geo_readiness: report.geoReadiness || null,
    quality_audit: report.qualityAudit || null,
    buying_psychology: report.buyingPsychology || null,
    content_policy: report.contentPolicy || null,
    custom_extraction: report.customExtraction || null,
    findings: (report.findings || []).map((finding) =>
      apiIssueResponse(finding, queueByIssue.get(finding.id), fixContext)
    ),
    repair_queue: repairQueue,
    repair_plan: report.repairPlan || [],
    repair_brief: report.repairBrief || "",
    pages: report.pages || [],
    page_summaries: Array.isArray(report.pageSummaries) ? report.pageSummaries : null,
    report_path: report.reportPath || "",
    report_url: report.reportUrl || "",
    created_at: report.scannedAt || report.createdAt || "",
    expires_at: report.retention?.expiresAt || ""
  };
}

/** @param {SiteClaimRow} [row] */
function siteClaimResponse(row = {}) {
  const instructions = siteClaimInstructions(row);
  return {
    id: row.id || "",
    host: row.host || "",
    status: row.status || "pending",
    verificationMethod: row.verification_method || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    verifiedAt: row.verified_at || "",
    lastCheckedAt: row.last_checked_at || "",
    ...instructions
  };
}

/** @param {SiteClaimRow} [row] */
function siteClaimInstructions(row = {}) {
  const host = row.host || "";
  const token = row.verification_token || "";
  const proof = token ? siteVerificationText(token) : "";
  return {
    dnsName: host ? `_seofixkit.${host}` : "",
    dnsType: "TXT",
    dnsValue: proof,
    filePath: "/.well-known/seofixkit.txt",
    fileUrl: host ? `https://${host}/.well-known/seofixkit.txt` : "",
    fileContents: proof,
    metaTag: token ? `<meta name="seofixkit-site-verification" content="${token}" />` : ""
  };
}

/** @param {string} token */
const siteVerificationText = (token) => `seofixkit-site-verification=${token}`;

/** @param {FixRequestRow} row @param {string} [now] */
const fixRequestResponse = (row, now = new Date().toISOString()) => ({
  id: row.id,
  status: row.status || "new",
  statusLabel: fixRequestStatusLabel(row.status || "new"),
  targetUrl: row.target_url,
  targetHost: row.target_host,
  score: row.score,
  issueCount: row.issue_count,
  checkoutSessionId: row.checkout_session_id || "",
  customerNote: row.customer_note || "",
  deliveryUrl: row.delivery_url || "",
  finalReportId: row.final_report_id || "",
  inProgressAt: row.in_progress_at || "",
  deliveredAt: row.delivered_at || "",
  paidAt: row.paid_at || "",
  dueAt: row.due_at || "",
  nextUpdateAt: row.next_update_at || "",
  statusReason: row.status_reason || "",
  isTest: Boolean(row.is_test),
  refundedAt: row.refunded_at || "",
  beforeAfterSummary: parseJson(row.before_after_summary_json, null),
  createdAt: row.created_at || now,
  updatedAt: row.updated_at || now
});

/** @param {unknown} [mode] */
function repairExecutionModeLabel(mode = "") {
  /** @type {Record<string, string>} */
  const labels = {
    generated_proposal: "Generated proposal",
    cms_candidate: "CMS edit candidate",
    github_pr_candidate: "GitHub PR candidate",
    manual_task: "Manual task",
    unsupported: "Unsupported"
  };
  return labels[String(mode || "").trim()] || labels.manual_task;
}

/** @param {RepairProposalRow} [row] @param {string} [now] */
function repairProposalResponse(row = {}, now = new Date().toISOString()) {
  const executionMode = row.execution_mode || "manual_task";
  return {
    id: row.id || "",
    fixRequestId: row.fix_request_id || "",
    reportId: row.report_id || "",
    issueId: row.issue_id || "",
    issueTitle: row.issue_title || "",
    targetUrl: row.target_url || "",
    targetHost: row.target_host || safeHostname(row.target_url || ""),
    severity: row.severity || "",
    source: row.source || "",
    priority: Number(row.priority || 0),
    executionMode,
    executionModeLabel: repairExecutionModeLabel(executionMode),
    approvalStatus: row.approval_status || "pending",
    deliveryStatus: row.delivery_status || "draft",
    generatedTitle: row.generated_title || "",
    generatedSummary: row.generated_summary || "",
    proof: parseJson(row.proof_json, null),
    proposal: parseJson(row.proposal_json, null),
    acceptance: parseJson(row.acceptance_json, []),
    ownerNote: row.owner_note || "",
    deliveryUrl: row.delivery_url || "",
    finalReportId: row.final_report_id || "",
    approvedAt: row.approved_at || "",
    dismissedAt: row.dismissed_at || "",
    deliveredAt: row.delivered_at || "",
    createdAt: row.created_at || now,
    updatedAt: row.updated_at || now
  };
}

/** @param {FixRequestRow} row @param {string} [now] @param {import("../../shared/fulfillment.js").ProposalSummary | null} [proposalSummary] */
function billingFixRequestResponse(row, now = new Date().toISOString(), proposalSummary = null) {
  /** @type {Omit<ReturnType<typeof fixRequestResponse>, "checkoutSessionId"> & { checkoutSessionId?: string, reportId: Text, reportPath: string, briefPath: string, deliveryReadiness?: ReturnType<typeof customerDeliveryReadiness> }} */
  const response = {
    ...fixRequestResponse(row, now),
    reportId: row.report_id,
    reportPath: `/beta/reports/${row.report_id}`,
    briefPath: `/api/reports/${row.report_id}/brief.md`
  };
  delete response.checkoutSessionId;
  if (proposalSummary) response.deliveryReadiness = customerDeliveryReadiness(row, proposalSummary);
  return response;
}

/** @param {FixRequestRow} row @param {import("../../shared/fulfillment.js").ProposalSummary | null} proposalSummary */
function customerDeliveryReadiness(row, proposalSummary) {
  const readiness = repairDeliveryReadiness(row, proposalSummary);
  return {
    status: readiness.status,
    readyForStart: readiness.readyForStart,
    readyForDelivery: readiness.readyForDelivery,
    blockers: (readiness.blockers || []).map((blocker) => ({ id: blocker.id }))
  };
}

export {
  apiAuditResponse,
  apiAuditStatus,
  apiIssueResponse,
  issueFixContext,
  apiProjectResponse,
  apiReportResponse,
  auditJobResponse,
  auditScheduleResponse,
  billingFixRequestResponse,
  fixRequestResponse,
  repairExecutionModeLabel,
  repairProposalResponse,
  siteClaimInstructions,
  siteClaimResponse,
  siteVerificationText
};
