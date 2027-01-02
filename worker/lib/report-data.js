import { appendReportDeltaBrief, buildReportDelta, reportIssueFingerprints } from "../../shared/report-delta.js";
import { segmentBaseline } from "../../shared/page-segments.js";
import { buildHomeDigest } from "../../shared/home-digest.js";
import { deskIndex } from "../../shared/agent-desk.js";
import { peerFields } from "../../shared/peer-benchmark.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { servedErrorMarker } from "../../shared/served-error.js";
import { canSeeHost } from "../../shared/team-access.js";
import { reportFacts } from "../../src/lib/report-facts.js";
import { ignoreRulesFor } from "./ignored-issues.js";
import { cleanText, isSafeReportId, isoDaysFromNow, parseJson } from "./text.js";
import { logServerError } from "./server-errors.js";
import { hasActiveReportGrant } from "./paid-features.js";

/** @typedef {{ ownerEmail: string, memberEmail?: string, accessMode?: string, inviteId?: string | null, allowedHosts?: unknown, sessionHash?: string }} ReportAccess */
/** @typedef {{ id: string, url: string, report_json: string, owner_email: string, owner_invite_id: string | null,
 *   expires_at: string | null, target_host: string | null, created_at: string, updated_at: string }} ReportRow
 * An audit_reports row as ownerReportRow selects it, with report_json read from R2 when it was stored there. */

const REPORT_RETENTION_DAYS = 30;

const PAID_REPORT_RETENTION_DAYS = 365;
const REPORT_KEEPING_OFFERS = ["proof_monitoring", "agency_workspace"];

const REPORT_KEEPING_STATUSES = ["active", "paused", "on_hold"];
/** @param {string} ownerColumn @returns {string} */
const keepingPlanSql = (ownerColumn) =>
  `EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = ${ownerColumn} AND e.offer_key IN (${REPORT_KEEPING_OFFERS.map(
    (key) => `'${key}'`
  ).join(", ")}) AND e.status IN (${REPORT_KEEPING_STATUSES.map((status) => `'${status}'`).join(", ")}))`;
/** @param {string} column @param {number} days @returns {string} */
const isoFromSql = (column, days) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${column}, '+${days} days')`;

/** @param {Env} env @param {unknown} reportId @param {Date} [now] @returns {Promise<boolean>} */
async function keepPaidPlanReport(env, reportId, now = new Date()) {
  try {
    const result = await env.WAITLIST_DB.prepare(
      `UPDATE audit_reports SET expires_at = ${isoFromSql("created_at", PAID_REPORT_RETENTION_DAYS)}, updated_at = ?
        WHERE id = ? AND expires_at IS NOT NULL AND ${isoFromSql("created_at", PAID_REPORT_RETENTION_DAYS)} > ?
        AND ${keepingPlanSql("audit_reports.owner_email")}`
    )
      .bind(now.toISOString(), reportId, now.toISOString())
      .run();
    return Number(result?.meta?.changes || 0) === 1;
  } catch {
    return false;
  }
}

/** @param {Env} env @param {unknown} ownerEmail @returns {Promise<number>} */
async function reportRetentionDaysFor(env, ownerEmail) {
  if (!ownerEmail) return REPORT_RETENTION_DAYS;
  try {
    const row = await env.WAITLIST_DB.prepare(`SELECT ${keepingPlanSql("?")} AS keeps`)
      .bind(ownerEmail)
      .first();
    return Number(row?.keeps) ? PAID_REPORT_RETENTION_DAYS : REPORT_RETENTION_DAYS;
  } catch {
    return REPORT_RETENTION_DAYS;
  }
}

/** @param {Env} env @param {Date} [now] */
async function reconcileReportRetention(env, now = new Date()) {
  const nowIso = now.toISOString();
  const freeCap = new Date(now.getTime() + REPORT_RETENTION_DAYS * 86400000).toISOString();
  const statements = [];
  for (const [table, idColumn] of [
    ["audit_reports", "id"],
    ["audit_jobs", "report_id"]
  ]) {
    statements.push(
      env.WAITLIST_DB.prepare(
        `UPDATE ${table} SET expires_at = ${isoFromSql("created_at", PAID_REPORT_RETENTION_DAYS)}, updated_at = ?
          WHERE expires_at IS NOT NULL AND expires_at < ${isoFromSql("created_at", PAID_REPORT_RETENTION_DAYS)}
          AND ${isoFromSql("created_at", PAID_REPORT_RETENTION_DAYS)} > ? AND ${idColumn} != ''
          AND ${keepingPlanSql(`${table}.owner_email`)}`
      ).bind(nowIso, nowIso),
      env.WAITLIST_DB.prepare(
        `UPDATE ${table} SET expires_at = ?, updated_at = ? WHERE expires_at IS NOT NULL AND expires_at > ?
          AND NOT ${keepingPlanSql(`${table}.owner_email`)}`
      ).bind(freeCap, nowIso, freeCap)
    );
  }
  const results = await env.WAITLIST_DB.batch(statements);
  const changes = results.map((result) => Number(result?.meta?.changes || 0));
  return { kept: changes[0], cappedReports: changes[1], keptJobs: changes[2], cappedJobs: changes[3] };
}

/** @param {Env} env @param {unknown} reportId @param {ReportAccess} access @returns {Promise<ReportRow | null>} */
async function ownerReportRow(env, reportId, access) {
  if (!isSafeReportId(reportId)) return null;
  /** @type {ReportRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, owner_email, owner_invite_id, expires_at, url, target_host, created_at, updated_at FROM
      audit_reports WHERE id = ? LIMIT 1`
  )
    .bind(reportId)
    .first();
  if (!row?.report_json) return null;
  if (!row.owner_email || row.owner_email !== access.ownerEmail) return null;
  if (
    row.owner_invite_id &&
    !access.memberEmail &&
    access.accessMode !== "founder-override" &&
    row.owner_invite_id !== access.inviteId
  ) {
    return null;
  }
  if (!canSeeHost(access.allowedHosts, row.target_host || row.url)) return null;
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    if (await keepPaidPlanReport(env, reportId)) {
      const kept = await env.WAITLIST_DB.prepare("SELECT expires_at FROM audit_reports WHERE id = ?")
        .bind(reportId)
        .first();
      row.expires_at = /** @type {string | null} */ (kept?.expires_at || null);
    } else {
      const preserved = await preserveProtectedFixRequestReport(env, reportId);
      if (!preserved) return null;
      row.expires_at = null;
    }
  }
  const hydrated = await hydrateReportRow(env, row);
  if (!hydrated?.report_json) throw await reportDataUnavailable(env, row);
  return hydrated;
}

const PRESERVED_FIX_REQUEST_STATUSES = ["paid", "in_progress", "delivered", "refunded", "refund_failed", "disputed"];
const PRESERVED_REPAIR_PROPOSAL_APPROVAL_STATUSES = ["approved"];
const PRESERVED_REPAIR_PROPOSAL_DELIVERY_STATUSES = ["in_progress", "delivered"];

/** @param {Env} env @param {any} fixRequest */
async function preserveFixRequestReports(env, fixRequest) {
  const ids = [fixRequest?.report_id, fixRequest?.final_report_id]
    .map((value) => String(value || ""))
    .filter((value) => isSafeReportId(value));
  const proposalIds = await repairProposalReportIdsForFixRequest(env, fixRequest?.id);
  await preserveReportIds(env, [...ids, ...proposalIds]);
}

/** @param {Env} env @param {unknown} fixRequestId @returns {Promise<string[]>} */
async function repairProposalReportIdsForFixRequest(env, fixRequestId) {
  if (!fixRequestId) return [];
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT report_id, final_report_id FROM repair_proposals WHERE fix_request_id = ?`
    )
      .bind(fixRequestId)
      .all();
    return rows.results
      .flatMap((row) => [row.report_id, row.final_report_id])
      .map((value) => String(value || ""))
      .filter((value) => isSafeReportId(value));
  } catch {
    return [];
  }
}

/** @param {Env} env @param {unknown[]} [reportIds] */
async function preserveReportIds(env, reportIds = []) {
  const ids = [...new Set(reportIds.map((value) => String(value || "")).filter((value) => isSafeReportId(value)))];
  if (!ids.length) return { reportChanges: 0, jobChanges: 0 };
  const placeholders = ids.map(() => "?").join(", ");
  const now = new Date().toISOString();
  const reports = await env.WAITLIST_DB.prepare(
    `UPDATE audit_reports SET expires_at = NULL, updated_at = ? WHERE id IN (${placeholders})`
  )
    .bind(now, ...ids)
    .run();
  const jobs = await env.WAITLIST_DB.prepare(
    `UPDATE audit_jobs SET expires_at = NULL, updated_at = ? WHERE report_id IN (${placeholders})`
  )
    .bind(now, ...ids)
    .run();
  return { reportChanges: Number(reports?.meta?.changes || 0), jobChanges: Number(jobs?.meta?.changes || 0) };
}

/** @param {Env} env @param {unknown} reportId */
async function protectedFixRequestForReport(env, reportId) {
  if (!isSafeReportId(reportId)) return null;
  const placeholders = PRESERVED_FIX_REQUEST_STATUSES.map(() => "?").join(", ");
  return env.WAITLIST_DB.prepare(
    `SELECT id, status FROM fix_requests WHERE status IN (${placeholders}) AND (report_id = ? OR final_report_id = ?)
      LIMIT 1`
  )
    .bind(...PRESERVED_FIX_REQUEST_STATUSES, reportId, reportId)
    .first();
}

/** @param {Env} env @param {unknown} reportId */
async function protectedRepairExecutionForReport(env, reportId) {
  if (!isSafeReportId(reportId)) return null;
  const approvalPlaceholders = PRESERVED_REPAIR_PROPOSAL_APPROVAL_STATUSES.map(() => "?").join(", ");
  const deliveryPlaceholders = PRESERVED_REPAIR_PROPOSAL_DELIVERY_STATUSES.map(() => "?").join(", ");
  const fixRequestPlaceholders = PRESERVED_FIX_REQUEST_STATUSES.map(() => "?").join(", ");
  try {
    return await env.WAITLIST_DB.prepare(
      `SELECT repair_proposals.id, repair_proposals.fix_request_id, repair_proposals.approval_status,
        repair_proposals.delivery_status, fix_requests.status AS fix_request_status FROM repair_proposals LEFT JOIN
        fix_requests ON fix_requests.id = repair_proposals.fix_request_id WHERE (repair_proposals.report_id = ? OR
        repair_proposals.final_report_id = ?) AND ( ( repair_proposals.approval_status IN (${approvalPlaceholders})
        AND fix_requests.status IN (${fixRequestPlaceholders}) ) OR repair_proposals.delivery_status IN
        (${deliveryPlaceholders}) ) LIMIT 1`
    )
      .bind(
        reportId,
        reportId,
        ...PRESERVED_REPAIR_PROPOSAL_APPROVAL_STATUSES,
        ...PRESERVED_FIX_REQUEST_STATUSES,
        ...PRESERVED_REPAIR_PROPOSAL_DELIVERY_STATUSES
      )
      .first();
  } catch {
    return null;
  }
}

/** @param {Env} env @param {unknown} reportId @returns {Promise<boolean>} */
async function preserveProtectedFixRequestReport(env, reportId) {
  if (!isSafeReportId(reportId)) return false;
  const protectedFixRequest = await protectedFixRequestForReport(env, reportId);
  const protectedRepairExecution = protectedFixRequest ? null : await protectedRepairExecutionForReport(env, reportId);
  if (!protectedFixRequest && !protectedRepairExecution) return false;
  const preserved = await preserveReportIds(env, [reportId]);
  return preserved.reportChanges === 1;
}

/** @param {any} report @param {any} previousReport @param {any} reportDelta */
function safeHomeDigest(report, previousReport, reportDelta) {
  try {
    return buildHomeDigest(report, previousReport, reportDelta);
  } catch {
    return null;
  }
}

/** @description Inserts the saved report row, gated on the audit job still belonging to the owner when a job id is given.
 * @param {Env} env @param {string} columns @param {unknown[]} values @param {string} jobId @param {string} ownerEmail */
async function insertAuditReportRow(env, columns, values, jobId, ownerEmail) {
  return jobId
    ? env.WAITLIST_DB.prepare(
        `INSERT INTO audit_reports ${columns} SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1
          FROM audit_jobs WHERE id = ? AND owner_email = ?)`
      )
        .bind(...values, jobId, ownerEmail)
        .run()
    : env.WAITLIST_DB.prepare(`INSERT INTO audit_reports ${columns} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(...values)
        .run();
}

/** @param {any} report @param {Env} env @param {ReportAccess} access @param {string} origin @param {{ jobId?: string }} [options] */
async function saveAuditReportWithContext(report, env, access, origin, { jobId = "" } = {}) {
  const id = makePrivateReportId(report.url);
  const now = new Date().toISOString();
  const retentionDays = await reportRetentionDaysFor(env, access.ownerEmail);
  const expiresAt = isoDaysFromNow(retentionDays);
  const targetHost = new URL(report.url).hostname.toLowerCase();
  const ignoreRules = await ignoreRulesFor(env, access.ownerEmail, targetHost);
  const previousReport = applyIgnoredIssues(await latestSavedReportForDelta(env, access, targetHost, now), ignoreRules);
  const current = applyIgnoredIssues(report, ignoreRules);
  const reportDelta = buildReportDelta(current, previousReport);
  const saved = {
    ...current,
    summary: { ...current.summary, home: safeHomeDigest(current, previousReport, reportDelta) },
    id,
    reportPath: `/beta/reports/${id}`,
    reportUrl: `${origin}/beta/reports/${id}`,
    reportDelta,
    segmentBaseline: segmentBaseline(previousReport),
    ...(current.carbon ? { carbon: { ...current.carbon, previousAvg: previousReport?.carbon?.avgGrams ?? null } } : {}),
    repairBrief: appendReportDeltaBrief(current.repairBrief || "", reportDelta),
    owner: { email: access.ownerEmail, inviteId: access.inviteId || null, accessMode: access.accessMode || "invite" },
    retention: { expiresAt, days: retentionDays }
  };
  const fitted = fitReportForStorage(compactAuditReportForStorage(saved));
  const storageReport = fitted.report;

  let storedReportJson = fitted.json;
  let storedInR2 = false;
  if (env.REPORTS) {
    try {
      await env.REPORTS.put(reportR2Key(id), fitted.json, { httpMetadata: { contentType: "application/json" } });
      storedReportJson = `${R2_REPORT_MARKER}${reportR2Key(id)}`;
      storedInR2 = true;
    } catch {
      storedReportJson = fitted.json;
    }
  }

  const servedError = servedErrorMarker(saved);
  const values = [
    id,
    saved.url,
    saved.origin,
    saved.score,
    JSON.stringify({ ...saved.summary, facts: reportFacts(storageReport) }),
    storedReportJson,
    now,
    now,
    access.ownerEmail,
    access.sessionHash,
    targetHost,
    expiresAt,
    access.inviteId || null,
    servedError
  ];
  const columns =
    "(id, url, origin, score, summary_json, report_json, created_at, updated_at, owner_email, owner_session_hash, target_host, expires_at, owner_invite_id, served_error)";
  let inserted;
  try {
    inserted = await insertAuditReportRow(env, columns, values, jobId, access.ownerEmail);
  } catch (error) {
    if (storedInR2) await deleteOrphanedReportBlob(env, id);
    throw error;
  }
  if (jobId && Number(inserted?.meta?.changes || 0) !== 1) {
    if (storedInR2) await deleteOrphanedReportBlob(env, id);
    return null;
  }
  if (await hasActiveReportGrant(env, access.ownerEmail, id)) {
    await preserveReportIds(env, [id]);
    storageReport.retention = { ...storageReport.retention, expiresAt: "", preserved: true };
  }
  await recordScoreHistory(env, {
    ownerEmail: access.ownerEmail,
    reportId: id,
    url: saved.url,
    targetHost,
    score: saved.score,
    totalFindings: saved.summary?.totalFindings,
    pagesScanned: saved.summary?.pagesScanned ?? saved.pages?.length,
    createdAt: now,
    issueKeys: reportIssueFingerprints(saved),
    servedError,
    ...peerFields(saved)
  });
  if (!servedError) await refreshAgentDesk(env, access.ownerEmail, targetHost, report);

  return storageReport;
}

/** @param {Env} env @param {string} ownerEmail @param {string} targetHost @param {any} report */
async function refreshAgentDesk(env, ownerEmail, targetHost, report) {
  await env.WAITLIST_DB.prepare(
    `UPDATE agent_desks SET index_json = ?, indexed_at = ?, updated_at = ? WHERE target_host = ? AND owner_email = ?`
  )
    .bind(JSON.stringify(deskIndex(report)), new Date().toISOString(), new Date().toISOString(), targetHost, ownerEmail)
    .run()
    .catch(() => null);
}

const SCORE_HISTORY_DAYS = 366;

/** @param {Env} env @param {Record<string, any>} row */
async function recordScoreHistory(env, row) {
  if (!row.ownerEmail) return;
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO score_history (owner_email, report_id, url, target_host, score, total_findings,
        created_at, issue_keys_json, audit_template, platform, served_error, pages_scanned) SELECT ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM audit_reports WHERE id = ?)`
    )
      .bind(
        row.ownerEmail,
        row.reportId,
        row.url,
        row.targetHost || "",
        Math.round(Number(row.score) || 0),
        Math.round(Number(row.totalFindings) || 0),
        row.createdAt,
        JSON.stringify(row.issueKeys || []),
        row.template || null,
        row.platform || null,
        row.servedError || null,
        Number.isFinite(Number(row.pagesScanned)) && Number(row.pagesScanned) > 0
          ? Math.round(Number(row.pagesScanned))
          : null,
        row.reportId
      )
      .run();
  } catch (error) {
    console.error("Score history was not recorded", error);
  }
}

const R2_REPORT_MARKER = "r2:";

/** @param {unknown} reportId @returns {string} */
const reportR2Key = (reportId) => `reports/${reportId}.json`;

const REPORT_DATA_UNAVAILABLE_MESSAGE =
  "This report is still on file, but its saved data could not be loaded. Run the audit again, or email support@seofixkit.com and we will look into it.";
const REPORT_DATA_RETRY_MESSAGE = "We couldn't load this report just now. Try again in a minute.";
const REPORT_READ_RETRY_MS = 150;

/** @param {string} code @param {number} httpStatus @param {string} message @param {unknown} [cause] */
function reportDataError(code, httpStatus, message, cause) {
  return Object.assign(new Error(message, cause ? { cause } : undefined), { code, httpStatus });
}

/** @param {Env} env @param {any} row */
async function reportDataUnavailable(env, row) {
  await logServerError(env, `report-blob-missing:${String(row?.id || "").slice(0, 120)}`, "Report blob missing in R2");
  return reportDataError("REPORT_DATA_UNAVAILABLE", 409, REPORT_DATA_UNAVAILABLE_MESSAGE);
}

/** @param {Env} env @param {string} key @param {(ms: number) => Promise<unknown>} [sleep] @returns {Promise<string>} */
async function readReportBlob(env, key, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const object = await env.REPORTS.get(key);
      return object ? await object.text() : "";
    } catch (error) {
      if (attempt >= 1) {
        await logServerError(env, `report-blob-read:${key.slice(0, 120)}`, error);
        throw reportDataError("REPORT_DATA_RETRY", 503, REPORT_DATA_RETRY_MESSAGE, error);
      }
      await sleep(REPORT_READ_RETRY_MS);
    }
  }
}

/** @param {Env} env @param {any} row @returns {Promise<string>} */
async function reportJsonForRow(env, row) {
  const raw = String(row?.report_json || "");
  if (!raw.startsWith(R2_REPORT_MARKER)) return raw;
  if (!env.REPORTS) return "";
  return readReportBlob(env, raw.slice(R2_REPORT_MARKER.length));
}

/** @template {Record<string, any> | null | undefined} T @param {Env} env @param {T} row @returns {Promise<T>} */
async function hydrateReportRow(env, row) {
  if (row && String(row.report_json || "").startsWith(R2_REPORT_MARKER)) {
    row.report_json = await reportJsonForRow(env, row);
  }
  return row;
}

/** @param {Env} env @param {any[]} [rows] */
async function deleteReportRowsWithBlobs(env, rows = []) {
  const candidateRows = rows.filter((row) => isSafeReportId(row.id));
  if (!candidateRows.length) return { deletedIds: [], protectedIds: [], preservedIds: [], failedBlobDeletes: [] };
  /** @type {any[]} */
  const deletedRows = [];
  /** @type {unknown[]} */
  const protectedIds = [];
  const placeholders = PRESERVED_FIX_REQUEST_STATUSES.map(() => "?").join(", ");
  for (const row of candidateRows) {
    if ((await keepPaidPlanReport(env, row.id)) || (await preserveProtectedFixRequestReport(env, row.id))) {
      protectedIds.push(row.id);
      continue;
    }
    const removed = await deleteReportRowWithRepairCleanup(env, row, placeholders);
    if (removed.deleted) {
      deletedRows.push({ ...row, shareIds: removed.shareIds });
      continue;
    }
    if (await preserveProtectedFixRequestReport(env, row.id)) protectedIds.push(row.id);
  }
  const blobRows = deletedRows
    .map((row) => ({
      id: row.id,
      key: String(row.report_json || "").startsWith(R2_REPORT_MARKER)
        ? String(row.report_json || "").slice(R2_REPORT_MARKER.length)
        : ""
    }))
    .filter((row) => row.key);
  /** @type {Array<{ reportId: unknown, key: string, error: string }>} */
  const failedBlobDeletes = [];
  if (env.REPORTS && deletedRows.length) {
    const derivedKeys = deletedRows.flatMap((row) => [
      ...reportDerivedBlobKeys(row.id),
      ...row.shareIds.map((/** @type {any} */ shareId) => `report-pdfs/shares/${shareId}.pdf`)
    ]);
    try {
      await env.REPORTS.delete(derivedKeys);
    } catch (error) {
      for (const key of derivedKeys) {
        await recordReportBlobDeletionFailure(env, {
          reportId: "",
          key,
          error: cleanText(/** @type {any} */ (error)?.message || "Report file deletion failed.", 500)
        });
      }
    }
  }
  if (env.REPORTS && blobRows.length) {
    try {
      await env.REPORTS.delete(blobRows.map((row) => row.key));
    } catch (error) {
      for (const row of blobRows) {
        const failure = {
          reportId: row.id,
          key: row.key,
          error: cleanText(/** @type {any} */ (error)?.message || "Report blob deletion failed.", 500)
        };
        failedBlobDeletes.push(failure);
        await recordReportBlobDeletionFailure(env, failure);
      }
    }
  }
  return { deletedIds: deletedRows.map((row) => row.id), protectedIds, preservedIds: protectedIds, failedBlobDeletes };
}

/** @param {unknown} reportId @returns {string[]} */
const reportDerivedBlobKeys = (reportId) => [
  `report-pdfs/owner/${reportId}.pdf`,
  `competitor-playbooks/${reportId}.json`,
  `content-scores/${reportId}.json`
];

const REPORT_SCOPED_TABLES = [
  "report_translations",
  "report_client_summaries",
  "client_report_sends",
  "issue_comments",
  "issue_collaboration",
  "report_fan_outs",
  "ai_fix_drafts",
  "gitlab_merge_requests"
];

/** @param {Env} env @param {any} row @param {string} protectedStatusPlaceholders */
async function deleteReportRowWithRepairCleanup(env, row, protectedStatusPlaceholders) {
  const now = new Date().toISOString();
  const cleanupAllowedPredicate = `EXISTS (
         SELECT 1
         FROM audit_reports candidate_report
         WHERE candidate_report.id = ?
           AND NOT EXISTS (
             SELECT 1
             FROM fix_requests
             WHERE status IN (${protectedStatusPlaceholders})
               AND (report_id = candidate_report.id OR final_report_id = candidate_report.id)
           )
       )`;
  const statements = [
    env.WAITLIST_DB.prepare(
      `UPDATE repair_agent_actions SET rerun_state = 'not_run', rerun_report_id = NULL, updated_at = ?,
        updated_by_email = COALESCE(NULLIF(updated_by_email, ''), owner_email) WHERE rerun_report_id = ? AND
        ${cleanupAllowedPredicate}`
    ).bind(now, row.id, row.id, ...PRESERVED_FIX_REQUEST_STATUSES),
    env.WAITLIST_DB.prepare(
      `UPDATE repair_queue_items SET status = CASE WHEN status IN ('fixed', 'regressed') THEN 'applied' ELSE status
        END, rerun_status = 'not_run', last_rerun_report_id = NULL, updated_at = ?, updated_by_email =
        COALESCE(NULLIF(updated_by_email, ''), owner_email) WHERE last_rerun_report_id = ? AND
        ${cleanupAllowedPredicate}`
    ).bind(now, row.id, row.id, ...PRESERVED_FIX_REQUEST_STATUSES),
    env.WAITLIST_DB.prepare(`DELETE FROM repair_agent_actions WHERE report_id = ? AND ${cleanupAllowedPredicate}`).bind(
      row.id,
      row.id,
      ...PRESERVED_FIX_REQUEST_STATUSES
    ),
    env.WAITLIST_DB.prepare(`DELETE FROM repair_queue_items WHERE report_id = ? AND ${cleanupAllowedPredicate}`).bind(
      row.id,
      row.id,
      ...PRESERVED_FIX_REQUEST_STATUSES
    ),
    env.WAITLIST_DB.prepare(`DELETE FROM audit_jobs WHERE report_id = ? AND ${cleanupAllowedPredicate}`).bind(
      row.id,
      row.id,
      ...PRESERVED_FIX_REQUEST_STATUSES
    ),
    ...REPORT_SCOPED_TABLES.map((table) =>
      env.WAITLIST_DB.prepare(`DELETE FROM ${table} WHERE report_id = ? AND ${cleanupAllowedPredicate}`).bind(
        row.id,
        row.id,
        ...PRESERVED_FIX_REQUEST_STATUSES
      )
    ),
    env.WAITLIST_DB.prepare(
      `DELETE FROM report_share_links WHERE report_id = ? AND ${cleanupAllowedPredicate} RETURNING id`
    ).bind(row.id, row.id, ...PRESERVED_FIX_REQUEST_STATUSES),
    env.WAITLIST_DB.prepare(
      `DELETE FROM audit_reports WHERE id = ? AND NOT EXISTS ( SELECT 1 FROM fix_requests WHERE status IN
        (${protectedStatusPlaceholders}) AND (report_id = ? OR final_report_id = ?) )`
    ).bind(row.id, ...PRESERVED_FIX_REQUEST_STATUSES, row.id, row.id)
  ];
  const results = await env.WAITLIST_DB.batch(statements);
  const deleted = results[results.length - 1];
  const shares = results[results.length - 2]?.results || [];
  return {
    deleted: Number(deleted?.meta?.changes || 0) === 1,
    shareIds: shares.map((share) => String(/** @type {any} */ (share).id))
  };
}

/** @param {Env} env @param {{ key?: string, reportId?: string, error?: string }} [failure] */
async function recordReportBlobDeletionFailure(env, failure = {}) {
  if (!failure.key) return;
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_report_blob_deletion_failures (blob_key, report_id, error, retry_count, status, created_at,
      updated_at) VALUES (?, ?, ?, 0, 'pending', ?, ?) ON CONFLICT(blob_key) DO UPDATE SET report_id =
      excluded.report_id, error = excluded.error, retry_count = retry_count + 1, status = 'pending', updated_at =
      excluded.updated_at`
  )
    .bind(failure.key, failure.reportId || "", failure.error || "Report blob deletion failed.", now, now)
    .run();
}

// upstream: https://developers.cloudflare.com/d1/platform/limits/ — D1 rejects a value near its row-size limit.
/** @param {Env} env @param {string} reportId */
async function deleteOrphanedReportBlob(env, reportId) {
  const key = reportR2Key(reportId);
  try {
    await env.REPORTS.delete(key);
  } catch (error) {
    await recordReportBlobDeletionFailure(env, {
      reportId,
      key,
      error: String(/** @type {any} */ (error)?.message || "Report blob deletion failed.").slice(0, 500)
    });
  }
}

const REPORT_STORAGE_MAX_BYTES = 1_500_000;

/** @param {any} storageReport @returns {{ report: any, json: string, trimmed: boolean }} */
function fitReportForStorage(storageReport) {
  const encoder = new TextEncoder();
  let report = storageReport;
  let json = JSON.stringify(report);
  if (encoder.encode(json).length <= REPORT_STORAGE_MAX_BYTES) return { report, json, trimmed: false };

  let pageLimit = Array.isArray(report.pages) ? report.pages.length : 0;
  while (encoder.encode(json).length > REPORT_STORAGE_MAX_BYTES && pageLimit > 1) {
    pageLimit = Math.max(1, Math.floor(pageLimit / 2));
    report = {
      ...report,
      pages: report.pages.slice(0, pageLimit),
      storageNote: `Stored page-by-page proof was trimmed to ${pageLimit} pages to fit report storage. Scores, findings, and the repair brief still cover the full crawl.`
    };
    json = JSON.stringify(report);
  }

  let summaryLimit = Array.isArray(report.pageSummaries) ? report.pageSummaries.length : 0;
  while (encoder.encode(json).length > REPORT_STORAGE_MAX_BYTES && summaryLimit > 1) {
    summaryLimit = Math.max(1, Math.floor(summaryLimit / 2));
    report = { ...report, pageSummaries: report.pageSummaries.slice(0, summaryLimit) };
    json = JSON.stringify(report);
  }

  return { report, json, trimmed: true };
}

/** @param {any} [report] */
const compactAuditReportForStorage = (report = {}) => ({
  ...report,
  pages: Array.isArray(report.pages) ? report.pages.slice(0, 1000).map(compactAuditPageForStorage) : [],
  pageSummaries: Array.isArray(report.pageSummaries) ? report.pageSummaries.slice(0, 1000) : [],
  resourceWaterfall: compactResourceWaterfallForStorage(report.resourceWaterfall)
});

/** @param {any} [page] */
const compactAuditPageForStorage = (page = {}) => ({
  ...page,
  static: compactRenderedFactsForStorage(page.static),
  rendered: compactRenderedFactsForStorage(page.rendered),
  linkChecks: compactResourceChecksForStorage(page.linkChecks, 60),
  imageChecks: compactResourceChecksForStorage(page.imageChecks, 60),
  resourceWaterfall: compactResourceWaterfallForStorage(page.resourceWaterfall)
});

/** @param {any} [facts] */
function compactRenderedFactsForStorage(facts = {}) {
  if (!facts || typeof facts !== "object") return facts;
  const compact = { ...facts };
  if (compact.bodyText && !compact.bodySample) compact.bodySample = cleanText(compact.bodyText, 280);
  delete compact.bodyText;
  delete compact.resourceTimings;
  if (compact.bodySample) compact.bodySample = cleanText(compact.bodySample, 280);
  compact.links = compactListForStorage(compact.links, 80);
  compact.images = compactListForStorage(compact.images, 80);
  compact.internalLinks = compactListForStorage(compact.internalLinks, 120);
  compact.externalLinks = compactListForStorage(compact.externalLinks, 60);
  compact.headings = compactListForStorage(compact.headings, 80);
  compact.h1s = compactListForStorage(compact.h1s, 20);
  compact.hreflangs = compactListForStorage(compact.hreflangs, 80);
  compact.schemaTypes = compactListForStorage(compact.schemaTypes, 40);
  compact.schemaErrors = compactListForStorage(compact.schemaErrors, 20);
  return compact;
}

/** @param {any} [checks] @param {number} [limit] */
function compactResourceChecksForStorage(checks = [], limit = 60) {
  if (!Array.isArray(checks)) return [];
  return checks.slice(0, limit).map((check) => ({
    url: check.url || "",
    finalUrl: check.finalUrl || "",
    label: cleanText(check.label || "", 220),
    kind: check.kind || "",
    ok: Boolean(check.ok),
    status: Number(check.status || 0),
    redirected: Boolean(check.redirected),
    error: cleanText(check.error || "", 300),
    evidence: cleanText(check.evidence || "", 400)
  }));
}

/** @param {any} [waterfall] */
function compactResourceWaterfallForStorage(waterfall = null) {
  if (!waterfall || typeof waterfall !== "object") return waterfall || null;
  return {
    ...waterfall,
    resources: compactListForStorage(waterfall.resources, 25),
    slowResources: compactListForStorage(waterfall.slowResources, 10),
    heavyResources: compactListForStorage(waterfall.heavyResources, 10),
    renderBlockingCandidates: compactListForStorage(waterfall.renderBlockingCandidates, 10),
    thirdPartyHosts: compactListForStorage(waterfall.thirdPartyHosts, 10),
    repairOpportunities: compactListForStorage(waterfall.repairOpportunities, 10)
  };
}

/** @param {unknown} [items] @param {number} [limit] @returns {unknown[]} */
function compactListForStorage(items = [], limit = 50) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, limit).map(compactValueForStorage);
}

/** @param {unknown} value @returns {unknown} */
function compactValueForStorage(value) {
  if (typeof value === "string") return cleanText(value, 500);
  if (!value || typeof value !== "object") return value;
  /** @type {Record<string, unknown>} */
  const compact = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "bodyText" || key === "resourceTimings") continue;
    compact[key] = typeof item === "string" ? cleanText(item, 500) : item;
  }
  return compact;
}

/** @param {Env} env @param {ReportAccess} access @param {string} targetHost @param {string} now */
async function latestSavedReportForDelta(env, access, targetHost, now) {
  if (!access.ownerEmail || !targetHost) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT report_json FROM audit_reports WHERE owner_email = ? AND target_host = ? AND (expires_at IS NULL OR
      expires_at > ?) AND served_error IS NULL ORDER BY created_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, targetHost, now)
    .first();
  return parseJson(row ? await reportJsonForRow(env, row) : "", null);
}

/** @param {string} url @returns {string} */
function makePrivateReportId(url) {
  const host = new URL(url).hostname
    .replace(/^www\./, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 42)
    .toLowerCase();
  return `${host || "report"}-${crypto.randomUUID()}`;
}

export {
  PRESERVED_FIX_REQUEST_STATUSES,
  PRESERVED_REPAIR_PROPOSAL_APPROVAL_STATUSES,
  PRESERVED_REPAIR_PROPOSAL_DELIVERY_STATUSES,
  R2_REPORT_MARKER,
  PAID_REPORT_RETENTION_DAYS,
  REPORT_RETENTION_DAYS,
  reconcileReportRetention,
  reportRetentionDaysFor,
  SCORE_HISTORY_DAYS,
  REPORT_STORAGE_MAX_BYTES,
  compactAuditPageForStorage,
  compactAuditReportForStorage,
  compactListForStorage,
  compactRenderedFactsForStorage,
  compactResourceChecksForStorage,
  compactResourceWaterfallForStorage,
  compactValueForStorage,
  deleteReportRowsWithBlobs,
  fitReportForStorage,
  hydrateReportRow,
  latestSavedReportForDelta,
  makePrivateReportId,
  ownerReportRow,
  recordReportBlobDeletionFailure,
  preserveReportIds,
  preserveProtectedFixRequestReport,
  preserveFixRequestReports,
  protectedFixRequestForReport,
  protectedRepairExecutionForReport,
  reportDataUnavailable,
  reportJsonForRow,
  reportR2Key,
  saveAuditReportWithContext
};
