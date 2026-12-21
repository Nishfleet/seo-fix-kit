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

function apiAuditStatus(status = "") {
  if (status === "completed") return "complete";
  return status || "queued";
}

function issueFixContext(report = {}) {
  const framework = siteFramework(report);
  return { framework, guide: frameworkGuide(framework), url: report.url || "" };
}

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

const siteVerificationText = (token) => `seofixkit-site-verification=${token}`;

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

function repairExecutionModeLabel(mode = "") {
  const labels = {
    generated_proposal: "Generated proposal",
    cms_candidate: "CMS edit candidate",
    github_pr_candidate: "GitHub PR candidate",
    manual_task: "Manual task",
    unsupported: "Unsupported"
  };
  return labels[String(mode || "").trim()] || labels.manual_task;
}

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

function billingFixRequestResponse(row, now = new Date().toISOString(), proposalSummary = null) {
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
