import { hasAgencyExtras } from "../lib/paid-features.js";
import { json, jsonNoStore } from "../lib/http.js";
import { cleanLocale, cleanTimeZone } from "../../shared/client-locale.js";
import { isUiLanguage } from "../../shared/ui-language.js";
import { fillWorkspaceLanguage, saveWorkspaceSettings, workspaceSettings } from "../lib/workspace-settings.js";
import { setShareSearchTerms, shareSearchTermsOn } from "../lib/keyword-library.js";
import { normalizeEmail, parseJson, safeHostname } from "../lib/text.js";
import { betaAccessResponse, betaAccessStatus, clearSessionCookies } from "../lib/auth.js";
import { hostInClause } from "../lib/team-sites.js";
import { deleteAccount, deletionBlockedMessage } from "../lib/account-deletion.js";
import { exportAccountData } from "../lib/account-export.js";
import { listWorkspaceEvents, workspaceEventsCsv } from "../lib/audit-log.js";
import { body, flag, parseJsonBody, text } from "../lib/validation.js";
import {
  agencyWorkspaceAccessForOwner,
  monitoringAccessForOwner,
  offerCatalogForOwner,
  offerEntitlementsForOwner
} from "../lib/offers.js";
import { KEY_PAGE_CADENCE, keyPageWatchPlan } from "../../shared/key-page-watch.js";
import { homeGlance } from "../lib/home-glance.js";
import { uptimeAlertsIncluded } from "../lib/uptime.js";
import {
  auditJobResponse,
  auditScheduleResponse,
  billingFixRequestResponse,
  siteClaimResponse
} from "../lib/serializers.js";
import { reportJsonForRow } from "../lib/report-data.js";
import { hasFullReportAccess } from "../lib/plan-access.js";
import { deriveRepairQueueItems } from "../../shared/repair-queue.js";
import { repairAccountSummaryFromItems } from "../../shared/account-repair-summary.js";
import { buildSiteProgress, homeSiteFields } from "../../shared/site-progress.js";
import { countToFix } from "../../shared/fix-patterns.js";
import { fixNextList } from "../../shared/fix-order.js";
import { withProgressNotes } from "../lib/site-notes.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {import("../lib/serializers.js").FixRequestRow} FixRequestRow */
/** @typedef {import("../lib/serializers.js").AuditJobRow} AuditJobRow */
/** @typedef {import("../lib/serializers.js").AuditScheduleRow} AuditScheduleRow */
/** @typedef {import("../lib/serializers.js").SiteClaimRow} SiteClaimRow */
/** @typedef {{ id: string, url: string, target_host: string | null, score: number | null, summary_json: string | null, created_at: string, expires_at: string | null, served_error?: string | null, previous_score?: number | null }} ReportListRow An audit_reports row as the report lists read it */
/** @typedef {{ url: string, score: number | null, total_findings: number | null, pages_scanned: number | null, created_at: string, report_id: string, report_exists: number }} ProgressRow A score_history row with whether its report still exists */
/** @typedef {{ id: string, report_json: string }} ReportJsonRow */
/** @typedef {{ id: string, summary_json: string | null }} ReportSummaryRow */
/** @typedef {import("../../shared/repair-queue.js").RepairQueueRow & import("../../shared/repair-queue.js").RepairActionRow & { reportId?: string }} RepairRow A repair_queue_items or repair_agent_actions row (SELECT *) */
/** @typedef {any} ReportSummary A stored summary_json: what the audit saved, read as it is */
/** @typedef {any} SavedReportJson A saved report, as fix-order and fix-patterns read it */
/** @typedef {{ row: ReportListRow, report: SavedReportJson, response: ReturnType<typeof reportListItem> }} ReportContext */

const SITE_PROGRESS_LIMIT = 25;
const HISTORY_PER_SITE = 120;
const HISTORY_LIMIT = 3000;

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} [ctx] */
async function getAccountSummary(request, env, ctx = null) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const glance = homeGlance(env, access.ownerEmail);
  /** @type {Promise<D1Result<ReportListRow>>} */
  const reportsQuery = env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, score, summary_json, created_at, expires_at FROM audit_reports WHERE owner_email =
      ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 12`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .all();
  /** @type {Promise<D1Result<FixRequestRow>>} */
  const fixRequestsQuery = env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_requests WHERE owner_email = ? AND is_test = 0 ORDER BY updated_at DESC LIMIT 12`
  )
    .bind(access.ownerEmail)
    .all();
  /** @type {Promise<D1Result<AuditJobRow>>} */
  const auditJobsQuery = env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_jobs WHERE owner_email = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY updated_at
      DESC LIMIT 12`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .all();
  /** @type {Promise<D1Result<SiteClaimRow>>} */
  const siteClaimsQuery = env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();
  /** @type {Promise<D1Result<AuditScheduleRow>>} */
  const auditSchedulesQuery = env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE owner_email = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();
  /** @type {Promise<D1Result<ProgressRow>>} */
  const progressRows = env.WAITLIST_DB.prepare(
    `SELECT h.url, h.score, h.total_findings, h.pages_scanned, h.created_at, h.report_id, EXISTS ( SELECT 1 FROM
      audit_reports r WHERE r.id = h.report_id AND (r.expires_at IS NULL OR r.expires_at > ?) ) AS report_exists FROM
      ( SELECT *, ROW_NUMBER() OVER (PARTITION BY target_host ORDER BY created_at DESC) AS site_rank FROM score_history
      WHERE owner_email = ? AND served_error IS NULL ) h WHERE h.site_rank <= ${HISTORY_PER_SITE} ORDER BY
      h.created_at DESC LIMIT ${HISTORY_LIMIT}`
  )
    .bind(new Date().toISOString(), access.ownerEmail)
    .all();
  const progressQuery = progressRows.catch(() => ({ results: [] }));
  const [reports, fixRequests, auditJobs, siteClaims, auditSchedules, progressReports] = await Promise.all([
    reportsQuery,
    fixRequestsQuery,
    auditJobsQuery,
    siteClaimsQuery,
    auditSchedulesQuery,
    progressQuery
  ]);
  const reportRows = reports.results;
  const schedules = auditSchedules.results.map(auditScheduleResponse);
  const repairRows = Promise.all([
    accountRepairRowsForReports(env, access, reportRows, "repair_queue_items"),
    accountRepairRowsForReports(env, access, reportRows, "repair_agent_actions")
  ]);
  const fallbackReportById = repairRows.then(async ([repairQueueRows]) => {
    const fallbackReports = await accountFallbackRepairReports(
      env,
      access,
      reportRows,
      repairQueueRows.results,
      auditSchedules.results
    );
    return new Map(
      await Promise.all(
        fallbackReports.map(
          async (row) =>
            /** @type {[string, SavedReportJson]} */ ([row.id, parseJson(await reportJsonForRow(env, row), {})])
        )
      )
    );
  });
  const [
    [repairQueueRows, repairActionRows],
    fallbackById,
    unlocked,
    offers,
    monitoring,
    agencyWorkspace,
    uptimeIncluded,
    entitlements,
    agencyExtras,
    progress,
    glanceData
  ] = await Promise.all([
    repairRows,
    fallbackReportById,
    Promise.all(reportRows.map((row) => hasFullReportAccess(env, access, reportListItem(row).id))),
    offerCatalogForOwner(env, access.ownerEmail),
    monitoringAccessForOwner(env, access.ownerEmail, schedules.length),
    agencyWorkspaceAccessForOwner(env, access.ownerEmail),
    uptimeAlertsIncluded(env, access.ownerEmail, access),
    offerEntitlementsForOwner(env, access.ownerEmail),
    hasAgencyExtras(env, access.ownerEmail, access),
    siteProgressForHome(
      env,
      ctx,
      access.ownerEmail,
      buildSiteProgress(
        progressReports.results.map((row) => ({
          url: row.url,
          score: row.score,
          totalFindings: row.total_findings,
          pagesScanned: row.pages_scanned,
          createdAt: row.created_at,
          reportPath: row.report_exists ? `/beta/reports/${row.report_id}` : ""
        })),
        schedules,
        { limit: SITE_PROGRESS_LIMIT }
      )
    ),
    glance
  ]);

  /** @type {ReportContext[]} */
  const reportContexts = reportRows.map((row) => ({
    row,
    report: fallbackById.get(row.id) || {},
    response: reportListItem(row)
  }));
  const recentReports = reportContexts.map((context) => context.response);
  const requests = fixRequests.results.map((row) => billingFixRequestResponse(row));
  const recentAuditJobs = auditJobs.results.map(auditJobResponse);
  const sites = siteClaims.results.map(siteClaimResponse);
  const verifiedSites = sites.filter((site) => site.status === "verified").length;
  const unlockedContexts = reportContexts.filter((_context, index) => unlocked[index]);
  const repairAgent = accountRepairAgentSummary(
    unlockedContexts,
    repairQueueRows.results,
    repairActionRows.results,
    schedules
  );
  repairAgent.nextItems = withFixPoints(repairAgent.nextItems, reportRows);
  const uptimeAlerts = { included: uptimeIncluded };
  const keyPagePlan = keyPageWatchPlan(entitlements);
  const keyPageWatch = {
    included: Boolean(keyPagePlan),
    cadence: keyPagePlan ? KEY_PAGE_CADENCE[keyPagePlan].label : ""
  };

  return jsonNoStore({
    ok: true,
    owner: { email: access.ownerEmail, accessMode: access.accessMode },
    metrics: {
      reports: recentReports.length,
      fixRequests: requests.length,
      openFixRequests: requests.filter((request) => !["delivered", "refunded"].includes(request.status)).length,
      runningAudits: recentAuditJobs.filter((job) => ["queued", "running"].includes(job.status)).length,
      verifiedSites,
      monitors: schedules.length,
      monitorLimit: monitoring.limit,
      repairItems: repairAgent.counts.total,
      openRepairs: repairAgent.counts.active,
      draftedActions: repairAgent.counts.awaitingApproval,
      approvedActions: repairAgent.counts.approvedActions,
      appliedRepairs: repairAgent.counts.appliedAwaitingRerun,
      regressedRepairs: repairAgent.counts.regressed + repairAgent.counts.monitorRegressions
    },
    recentReports,
    progress,
    recentAuditJobs,
    sites,
    schedules,
    fixRequests: requests,
    repairAgent,
    offers,
    monitoring,
    agencyWorkspace,
    uptimeAlerts,
    keyPageWatch,
    agencyExtras,
    glance: glanceData,
    nextActions: accountNextActions(recentReports, requests, sites, recentAuditJobs, repairAgent)
  });
}

/** @param {Env} env @param {ExecutionContext | null} ctx @param {string} ownerEmail @param {ReturnType<typeof buildSiteProgress>} sites */
async function siteProgressForHome(env, ctx, ownerEmail, sites) {
  const ids = [...new Set(sites.map((site) => reportIdFromPath(site.reportPath)).filter(Boolean))];
  const previousOf = new Map(
    sites
      .map(
        (site) =>
          /** @type {[string, string]} */ ([
            reportIdFromPath(site.reportPath),
            reportIdFromPath(site.points?.at(-2)?.reportPath)
          ])
      )
      .filter(([latest, before]) => latest && before && latest !== before)
  );
  const [withNotes, rows] = await Promise.all([
    withProgressNotes(env, ownerEmail, sites),
    reportSummaries(env, ownerEmail, ids)
  ]);
  const summaries = await withToFix(env, ctx, ownerEmail, rows, { fixNext: true, previousOf });
  return withNotes.map((site) => homeSiteFields(site, summaries.get(reportIdFromPath(site.reportPath)) || {}));
}

const TO_FIX_BACKFILL_LIMIT = 4;

/** @param {any} env @param {any} ctx @param {string} ownerEmail @param {any[]} rows
 * @param {{ fixNext?: boolean, previousOf?: Map<string, string> }} [options] previousOf maps a report to the one
 * checked before it, so a backfill also stores that report's problem count (toFixBefore) in the same read.
 */
async function withToFix(env, ctx, ownerEmail, rows, { fixNext = false, previousOf = new Map() } = {}) {
  const summaries = new Map(rows.map((row) => [row.id, parseJson(row.summary_json, {})]));
  const missing = [...summaries.keys()]
    .filter((id) => {
      const home = summaries.get(id).home;
      return (
        !Number.isFinite(Number(home?.toFix ?? NaN)) ||
        (fixNext && home?.fixNextComplete !== true) ||
        (previousOf.has(id) && home?.toFixBefore === undefined)
      );
    })
    .slice(0, TO_FIX_BACKFILL_LIMIT);
  if (missing.length) await backfillToFix(env, ctx, ownerEmail, missing, summaries, previousOf);
  return summaries;
}

/** @template {{ reportId?: string, title: string }} Item @param {Item[]} [items] @param {ReportListRow[]} [reportRows] */
function withFixPoints(items = [], reportRows = []) {
  const gains = new Map(reportRows.map((row) => [row.id, parseJson(row.summary_json, {}).home?.gains || {}]));
  return items.map((item) => {
    const reportId = /** @type {string} @description an item with no report finds no gain */ (item.reportId);
    const points = Number(gains.get(reportId)?.[item.title]);
    return { ...item, points: points > 0 ? points : null };
  });
}

/** @param {Env} env @param {string} ownerEmail @param {string[]} ids @returns {Promise<ReportSummaryRow[]>} */
async function reportSummaries(env, ownerEmail, ids) {
  if (!ids.length) return [];
  return /** @type {Promise<D1Result<ReportSummaryRow>>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT id, summary_json FROM audit_reports WHERE owner_email = ? AND id IN (${ids.map(() => "?").join(", ")})`
    )
      .bind(ownerEmail, ...ids)
      .all()
  )
    .then((result) => result.results || [])
    .catch(() => []);
}

/** @param {Env} env @param {ExecutionContext | null} ctx @param {string} ownerEmail @param {string[]} ids @param {Map<string, ReportSummary>} summaries @param {Map<string, string>} [previousOf] */
async function backfillToFix(env, ctx, ownerEmail, ids, summaries, previousOf = new Map()) {
  try {
    const before = ids.map((id) => previousOf.get(id)).filter((id) => id && !ids.includes(id));
    const wanted = [...new Set([...ids, ...before])];
    /** @type {D1Result<ReportJsonRow>} */
    const { results } = await env.WAITLIST_DB.prepare(
      `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND id IN (${wanted.map(() => "?").join(", ")})`
    )
      .bind(ownerEmail, ...wanted)
      .all();
    const reports = new Map(
      await Promise.all(
        (results || []).map(
          async (row) =>
            /** @type {[string, SavedReportJson]} */ ([row.id, parseJson(await reportJsonForRow(env, row), null)])
        )
      )
    );
    const updates = [];
    for (const id of ids) {
      const report = reports.get(id);
      if (!report) continue;
      const summary = summaries.get(id) || {};
      const saved = Number(summary.home?.toFix ?? NaN);
      const previous = previousOf.has(id)
        ? reports.get(/** @type {string} has() just checked */ (previousOf.get(id)))
        : null;
      const next = {
        ...summary,
        home: {
          ...(summary.home || {}),
          toFix: Number.isFinite(saved) ? saved : countToFix(report),
          toFixBefore: summary.home?.toFixBefore ?? (previous ? countToFix(previous) : null),
          fixNext: fixNextList(report, Infinity),
          fixNextComplete: true
        }
      };
      summaries.set(id, next);
      updates.push(
        env.WAITLIST_DB.prepare("UPDATE audit_reports SET summary_json = ? WHERE id = ? AND owner_email = ?").bind(
          JSON.stringify(next),
          id,
          ownerEmail
        )
      );
    }
    const save = updates.length ? env.WAITLIST_DB.batch(updates).catch(() => null) : null;
    if (save && ctx?.waitUntil) ctx.waitUntil(save);
    else if (save) await save;
  } catch {
    return;
  }
}

/** @param {string | undefined} [path] */
const reportIdFromPath = (path = "") => String(path).match(/^\/beta\/reports\/([^/?#]+)$/)?.[1] || "";

/** @param {Env} env @param {SignedInAccess} access @param {ReportListRow[]} reports @param {"repair_queue_items" | "repair_agent_actions"} table
 * @returns {Promise<{ results: RepairRow[] }>} */
async function accountRepairRowsForReports(env, access, reports, table) {
  const reportIds = [...new Set(reports.map((row) => row.id).filter(Boolean))];
  if (!reportIds.length) return { results: [] };
  const placeholders = reportIds.map(() => "?").join(", ");
  return env.WAITLIST_DB.prepare(
    `SELECT * FROM ${table} WHERE owner_email = ? AND report_id IN (${placeholders}) ORDER BY updated_at DESC`
  )
    .bind(access.ownerEmail, ...reportIds)
    .all();
}

/** @param {Env} env @param {SignedInAccess} access @param {ReportListRow[]} [reports] @param {RepairRow[]} [queueRows] @param {AuditScheduleRow[]} [schedules] */
async function accountFallbackRepairReports(env, access, reports = [], queueRows = [], schedules = []) {
  if (!reports.length) return [];
  const monitoredIds = new Set(
    (schedules || [])
      .filter((schedule) => schedule.status === "active")
      .map((schedule) => schedule.last_report_id || schedule.lastReportId)
      .filter(Boolean)
  );
  const queuedReportIds = new Set((queueRows || []).map((row) => row.report_id || row.reportId).filter(Boolean));
  const ids = reports
    .filter((row, index) => (!queuedReportIds.has(row.id) && index < 3) || monitoredIds.has(row.id))
    .map((row) => row.id)
    .filter(Boolean);
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(", ");
  /** @type {D1Result<ReportJsonRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND id IN (${placeholders})`
  )
    .bind(access.ownerEmail, ...ids)
    .all();
  return rows.results;
}

/** @param {ReturnType<typeof reportListItem>[]} reports @param {ReturnType<typeof billingFixRequestResponse>[]} requests
 * @param {ReturnType<typeof siteClaimResponse>[]} [sites] @param {ReturnType<typeof auditJobResponse>[]} [jobs]
 * @param {{ nextItems?: { nextActionId: string, nextActionLabel: string, nextActionDetail: string, reportPath?: string }[] }} [repairAgent] */
function accountNextActions(reports, requests, sites = [], jobs = [], repairAgent = {}) {
  if (jobs.some((job) => ["queued", "running"].includes(job.status))) {
    return [
      {
        id: "audit-running",
        label: "Audit running",
        detail: "Your report shows up here when every page has loaded and been checked."
      }
    ];
  }
  if (!reports.length) {
    if (!sites.some((site) => site.status === "verified")) {
      return verifySiteAction();
    }
    return [
      {
        id: "run-audit",
        label: "Run your first audit",
        detail: "Start with your homepage or the page that earns you the most."
      }
    ];
  }
  const nextRepair = repairAgent.nextItems?.[0];
  if (nextRepair) {
    return [
      {
        id: nextRepair.nextActionId,
        label: nextRepair.nextActionLabel,
        detail: nextRepair.nextActionDetail,
        href: nextRepair.reportPath
      }
    ];
  }
  if (!sites.some((site) => site.status === "verified")) {
    return verifySiteAction();
  }
  if (reports.some((report) => Number(report.totalFindings || 0) > 0) && !requests.length) {
    return [
      {
        id: "review-fixes",
        label: "Review your report",
        detail: "Open a report and check the problems. Buy a Fix Pack only if you want help fixing them."
      }
    ];
  }
  if (requests.some((request) => ["paid", "in_progress"].includes(request.status))) {
    return [
      {
        id: "watch-delivery",
        label: "Track your Fix Pack",
        detail: "Your billing page shows the due date, notes, delivery link, and rerun results."
      }
    ];
  }
  return [
    {
      id: "rerun-later",
      label: "Rerun after changes",
      detail: "Rerun the audit after you change content, templates, or page titles and descriptions."
    }
  ];
}

/** @param {ReportContext[]} [reportContexts] @param {RepairRow[]} [queueRows] @param {RepairRow[]} [actionRows] @param {ReturnType<typeof auditScheduleResponse>[]} [schedules] */
function accountRepairAgentSummary(reportContexts = [], queueRows = [], actionRows = [], schedules = []) {
  /** @type {Set<string | null | undefined>} */
  const reportIds = new Set(reportContexts.map((context) => context.response.id));
  const queueRowsByReport = groupRowsByReport(queueRows.filter((row) => reportIds.has(row.report_id)));
  const actionRowsByReport = groupRowsByReport(actionRows.filter((row) => reportIds.has(row.report_id)));
  const contexts = reportContexts.map((context) => {
    const reportId = context.response.id;
    const report = {
      ...context.report,
      id: reportId,
      url: context.row.url || context.report.url || "",
      reportPath: context.response.reportPath
    };
    return {
      report,
      response: context.response,
      items: deriveRepairQueueItems(
        report,
        queueRowsByReport.get(reportId) || [],
        actionRowsByReport.get(reportId) || []
      )
    };
  });
  return repairAccountSummaryFromItems(contexts, schedules);
}

/** @param {RepairRow[]} [rows] */
function groupRowsByReport(rows = []) {
  /** @type {Map<string, RepairRow[]>} */
  const grouped = new Map();
  for (const row of rows) {
    const reportId = row.report_id || row.reportId || "";
    if (!reportId) continue;
    grouped.set(reportId, [...(grouped.get(reportId) || []), row]);
  }
  return grouped;
}

const REPORT_LIST_PAGE_SIZE = 25;

const verifySiteAction = () => [
  {
    id: "verify-site",
    label: "Verify your site",
    detail: "Add a DNS TXT record or upload a file to your site. Then you can run full audits."
  }
];

/** @param {ReportSummary} summary */
function summaryToFix(summary) {
  const saved = Number(summary.home?.toFix);
  if (Number.isFinite(saved)) return saved;
  const open = Number(summary.critical || 0) + Number(summary.warnings || 0) + Number(summary.notices || 0);
  if (!summary.scoring) return open || Number(summary.totalFindings || 0);
  const repeats = (summary.scoring.repeated || []).reduce(
    (/** @type {number} */ sum, /** @type {{ count?: unknown }} */ group) => sum + Math.max(0, Number(group.count) - 1),
    0
  );
  return Math.max(0, open - repeats);
}

/** @param {ReportListRow} row @param {ReportSummary} [summary] */
function reportListItem(row, summary = parseJson(row.summary_json, {})) {
  return {
    id: row.id,
    url: row.url,
    targetHost: row.target_host || safeHostname(row.url),
    score: row.score,
    ...(row.served_error ? { notScored: true } : {}),
    scoreChange:
      row.served_error || row.score == null || row.previous_score == null
        ? null
        : Number(row.score) - Number(row.previous_score),
    pagesScanned: summary.pagesScanned || 0,
    totalFindings: summary.totalFindings || 0,
    toFix: summaryToFix(summary),
    guardedFalsePositives: summary.guardedFalsePositives || 0,
    reportPath: `/beta/reports/${row.id}`,
    createdAt: row.created_at,
    expiresAt: row.expires_at || ""
  };
}

/** @param {{ sql: string, binds: unknown[] }} scope @param {string | null} host
 * @returns {{ sql: string, binds: unknown[] }} the team scope, narrowed to one site (with or without www.) when the
 * list is asked for one host. */
function withHostFilter(scope, host) {
  const bare = safeHostname(`https://${String(host || "").trim()}/`).replace(/^www\./, "");
  if (!bare) return scope;
  return { sql: `${scope.sql} AND target_host IN (?, ?)`, binds: [...scope.binds, bare, `www.${bare}`] };
}

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} [ctx] */
async function listReports(request, env, ctx = null) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const params = new URL(request.url).searchParams;
  const cursor = params.get("cursor") || "";
  const [cursorCreatedAt, cursorId] = cursor.split("|");
  const hasCursor = Boolean(cursorCreatedAt && cursorId);
  const scope = withHostFilter(hostInClause(access, "target_host"), params.get("host"));
  const nowIso = new Date().toISOString();
  /** @type {D1Result<ReportListRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, score, summary_json, created_at, expires_at, served_error,
      (SELECT p.score FROM audit_reports p WHERE p.owner_email = r.owner_email AND p.target_host IS r.target_host
        AND p.url = r.url AND p.score IS NOT NULL AND p.served_error IS NULL AND (p.created_at < r.created_at OR (p.created_at = r.created_at AND p.id < r.id))
        ORDER BY p.created_at DESC, p.id DESC LIMIT 1) AS previous_score
      FROM audit_reports r WHERE owner_email = ?
      AND (expires_at IS NULL OR expires_at > ?)${scope.sql}
      ${hasCursor ? "AND (created_at < ? OR (created_at = ? AND id < ?))" : ""} ORDER BY created_at DESC, id DESC
      LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      nowIso,
      ...scope.binds,
      ...(hasCursor ? [cursorCreatedAt, cursorCreatedAt, cursorId] : []),
      REPORT_LIST_PAGE_SIZE + 1
    )
    .all();
  const results = rows.results;
  const page = results.slice(0, REPORT_LIST_PAGE_SIZE);
  const last = page.at(-1);
  const summaries = await withToFix(env, ctx, access.ownerEmail, page);
  const total = hasCursor
    ? undefined
    : (
        await env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS total FROM audit_reports WHERE owner_email = ? AND (expires_at IS NULL OR expires_at > ?)${scope.sql}`
        )
          .bind(access.ownerEmail, nowIso, ...scope.binds)
          .first()
      )?.total;
  return jsonNoStore({
    ok: true,
    reports: page.map((row) => reportListItem(row, summaries.get(row.id))),
    ...(total == null ? {} : { total: Number(total) }),
    nextCursor: results.length > REPORT_LIST_PAGE_SIZE && last ? `${last.created_at}|${last.id}` : ""
  });
}

const DeleteAccountBody = body({ confirmEmail: text(254) });

/** @param {Request} request @param {Env} env */
async function deleteOwnAccount(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (access.accessMode === "founder-override" || access.accessMode === "support") {
    return jsonNoStore(
      { error: "Founder and support sessions can't delete accounts. Use the admin deletion endpoint." },
      403
    );
  }
  const parsed = await parseJsonBody(request, DeleteAccountBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const ownerEmail = normalizeEmail(access.ownerEmail);
  if (normalizeEmail(parsed.data.confirmEmail) !== ownerEmail) {
    return jsonNoStore({ error: "Type your account email exactly to confirm." }, 400);
  }
  const result = await deleteAccount(env, ownerEmail);
  if (!result.ok)
    return jsonNoStore({ error: deletionBlockedMessage(result.blockers), blockers: result.blockers }, 409);
  const response = jsonNoStore({
    ok: true,
    deletedAt: result.deletedAt,
    paymentRecordsKept: result.paymentRecordsKept,
    storedFilesDeleted: result.storedFilesDeleted || 0,
    storedFilesFailed: result.storedFilesFailed || 0,
    auditRecorded: result.auditRecorded !== false
  });
  for (const cookie of clearSessionCookies()) response.headers.append("set-cookie", cookie);
  return response;
}

/** @param {Request} request @param {Env} env */
async function exportOwnAccount(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const payload = await exportAccountData(env, access.ownerEmail);
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="seofixkit-account-${payload.exportedAt.slice(0, 10)}.json"`
    }
  });
}

/** @param {Request} request @param {Env} env */
async function getAuditLog(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "csv") {
    const events = await listWorkspaceEvents(env, access.ownerEmail, { limit: 5000 });
    return new Response(workspaceEventsCsv(events), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="seofixkit-activity-${new Date().toISOString().slice(0, 10)}.csv"`
      }
    });
  }
  const before = url.searchParams.get("before") || "";
  const events = await listWorkspaceEvents(env, access.ownerEmail, {
    limit: 50,
    before: /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(before) ? before : ""
  });
  return jsonNoStore({ ok: true, events, nextBefore: events.length === 50 ? events.at(-1)?.at : "" });
}

const RegionalBody = body({ timeZone: text(64), locale: text(35), language: text(8), appLanguage: text(8) });

/** @param {Request} request @param {Env} env */
async function getRegionalSettings(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({ ok: true, ...(await workspaceSettings(env, access.ownerEmail)) });
}

/** @param {Request} request @param {Env} env */
async function saveRegionalSettings(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, RegionalBody);
  if (parsed.error) return json(parsed.error, 400);
  const { timeZone, locale, language, appLanguage } = parsed.data;
  if (timeZone && !cleanTimeZone(timeZone)) return json({ error: "Pick a time zone from the list." }, 400);
  if (locale && !cleanLocale(locale)) return json({ error: "Pick a date format from the list." }, 400);
  if (language && !isUiLanguage(language)) return json({ error: "Pick a supported language." }, 400);
  const saved = await saveWorkspaceSettings(env, access.ownerEmail, {
    timeZone: cleanTimeZone(timeZone),
    locale: cleanLocale(locale),
    language,
    appLanguage: isUiLanguage(appLanguage) ? appLanguage : ""
  });
  return jsonNoStore({ ok: true, ...saved });
}

const EmailLanguageBody = body({ language: text(8), replace: flag() });

/** @param {Request} request @param {Env} env */
async function saveEmailLanguage(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, EmailLanguageBody);
  if (parsed.error) return json(parsed.error, 400);
  const { language, replace } = parsed.data;
  if (!isUiLanguage(language)) return json({ error: "Pick a supported language." }, 400);
  const saved = await fillWorkspaceLanguage(env, access.userEmail || access.ownerEmail, language, { replace });
  return jsonNoStore({ ok: true, language: saved });
}

/** @param {Request} request @param {Env} env */
async function getSearchTermSharing(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({ ok: true, on: await shareSearchTermsOn(env, access.ownerEmail) });
}

/** @param {Request} request @param {Env} env */
async function saveSearchTermSharing(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (access.teamRole) return json({ error: "Only the workspace owner can change this." }, 403);
  const input = await request.json().catch(() => null);
  if (typeof input?.on !== "boolean") return json({ error: "Send on as true or false." }, 400);
  return jsonNoStore({ ok: true, on: await setShareSearchTerms(env, access.ownerEmail, input.on) });
}

export {
  deleteOwnAccount,
  exportOwnAccount,
  getAccountSummary,
  getAuditLog,
  getRegionalSettings,
  getSearchTermSharing,
  listReports,
  saveEmailLanguage,
  saveRegionalSettings,
  saveSearchTermSharing
};
