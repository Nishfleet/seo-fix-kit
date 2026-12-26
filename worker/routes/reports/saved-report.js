import { problemPoints } from "../../../shared/fix-patterns.js";
import { issueSheets } from "../../../shared/issue-list.js";
import { reportExportFilename } from "../../../shared/table-csv.js";
import { XLSX_TYPE, xlsxWorkbook } from "../../../shared/xlsx.js";
import { issuePatternKey, projectedScore } from "../../../shared/audit-engine.js";
import { dodoRepairSprintCheckoutConfigStatus } from "../../../shared/dodo.js";
import { repairSprintEligibilityFromProposals } from "../../../shared/offers.js";
import { buildRemediationBrief } from "../../../shared/remediation-brief.js";
import { repairBriefForDownload } from "../../../shared/fresh-snippets.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { agencyWorkspaceAccessForOwner } from "../../lib/offers.js";
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess, planRequiredResponse } from "../../lib/plan-access.js";
import { teaseReport } from "../../../shared/report-teaser.js";
import {
  deleteReportRowsWithBlobs,
  ownerReportRow,
  reportDataUnavailable,
  reportJsonForRow
} from "../../lib/report-data.js";
import { fixRequestResponse } from "../../lib/serializers.js";
import { cleanText, isSafeReportId, parseJson } from "../../lib/text.js";
import { applyIgnoredIssues } from "../../../shared/ignored-issues.js";
import { buildReportDelta } from "../../../shared/report-delta.js";
import { HISTORY_STEPS, reportSteps } from "../../../shared/report-steps.js";
import { ignoreRulesFor } from "../../lib/ignored-issues.js";
import { advertisedEarlyBird } from "../../lib/plan-pricing.js";
import { repairProposalsForReport, seedRepairProposalsForReport } from "./repair-proposals.js";

/** @typedef {Awaited<ReturnType<typeof betaAccessStatus>>} BetaAccess The signed-in access betaAccessStatus returns, once ok */
/** @typedef {{ id: string, createdAt: string, score: number | null }} CompareOption */
/** @typedef {import("../../lib/report-data.js").ReportRow} ReportRow */

/** @param {Request} request @param {Env} env */
export async function compareReports(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/compare");
  const base = await ownerReportRow(env, reportId, access);
  if (!base) return json({ error: "Report not found." }, 404);
  const host = base.target_host || "";
  /** @type {D1Result<{ id: string, created_at: string, score: number | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, created_at, score FROM audit_reports WHERE owner_email = ? AND target_host = ? AND id != ? AND
      (expires_at IS NULL OR expires_at > ?) AND served_error IS NULL ORDER BY created_at DESC LIMIT 100`
  )
    .bind(base.owner_email || access.ownerEmail, host, reportId, new Date().toISOString())
    .all();
  const options = rows.results.map((row) => ({ id: row.id, createdAt: row.created_at, score: row.score ?? null }));
  if (url.searchParams.get("steps") === "1") {
    if (!(await hasFullReportAccess(env, access, reportId))) return planRequiredResponse();
    return jsonNoStore({ ok: true, options, steps: await historySteps(env, access, base, options) });
  }
  const otherId = String(url.searchParams.get("with") || "");
  if (!otherId) return jsonNoStore({ ok: true, options });
  if (!options.some((option) => option.id === otherId)) {
    return json({ error: "That report isn't kept any more, or it's for another site." }, 404);
  }
  const other = await ownerReportRow(env, otherId, access);
  if (!other) return json({ error: "That report isn't kept any more, or it's for another site." }, 404);
  if (!(await hasFullReportAccess(env, access, otherId))) return planRequiredResponse();
  const [newer, older] = String(other.created_at) > String(base.created_at) ? [other, base] : [base, other];
  const rules = await ignoreRulesFor(env, base.owner_email || access.ownerEmail, host);
  const delta = buildReportDelta(
    applyIgnoredIssues({ ...parseJson(newer.report_json, {}), id: newer.id }, rules),
    applyIgnoredIssues({ ...parseJson(older.report_json, {}), id: older.id }, rules)
  );
  return jsonNoStore({
    ok: true,
    options,
    delta,
    newer: { id: newer.id, createdAt: newer.created_at },
    older: { id: older.id, createdAt: older.created_at }
  });
}

/** @param {Env} env @param {BetaAccess} access @param {ReportRow} base @param {CompareOption[]} options */
async function historySteps(env, access, base, options) {
  const earlier = options
    .filter((option) => String(option.createdAt) < String(base.created_at))
    .slice(0, HISTORY_STEPS - 1)
    .reverse();
  const rules = await ignoreRulesFor(env, base.owner_email || access.ownerEmail, base.target_host || "");
  const baseReport = parseJson(base.report_json, {});
  const rows = await Promise.all(earlier.map((option) => ownerReportRow(env, option.id, access).catch(() => null)));
  const checks = earlier.flatMap((option, index) =>
    rows[index]
      ? [
          {
            id: option.id,
            createdAt: option.createdAt,
            score: option.score,
            report: applyIgnoredIssues({ ...parseJson(rows[index].report_json, {}), id: option.id }, rules)
          }
        ]
      : []
  );
  checks.push({
    id: base.id,
    createdAt: base.created_at,
    score: Number.isFinite(Number(baseReport.score)) ? Number(baseReport.score) : null,
    report: applyIgnoredIssues({ ...baseReport, id: base.id }, rules)
  });
  return reportSteps(checks);
}

/** @param {string} pathname @param {string} suffix */
export const reportIdFromSuffixPath = (pathname, suffix) =>
  decodeURIComponent(pathname.slice("/api/reports/".length, -suffix.length));

/** @param {Request} request @param {Env} env */
export async function getSavedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const relative = decodeURIComponent(url.pathname.slice("/api/reports/".length));
  const wantsBrief = relative.endsWith("/brief.md");
  const wantsRemediationBrief = relative.endsWith("/remediation-brief.json");
  const wantsWorkbook = relative.endsWith("/issues.xlsx");
  const id = wantsBrief
    ? relative.slice(0, -"/brief.md".length)
    : wantsRemediationBrief
      ? relative.slice(0, -"/remediation-brief.json".length)
      : wantsWorkbook
        ? relative.slice(0, -"/issues.xlsx".length)
        : relative;
  if (!isSafeReportId(id)) return json({ error: "Report not found." }, 404);

  /** @type {{ id: string, url: string, target_host: string, report_json: string, owner_email: string | null, owner_invite_id: string | null, expires_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, report_json, owner_email, owner_invite_id, expires_at FROM audit_reports WHERE id = ? LIMIT 1`
  )
    .bind(id)
    .first();
  if (!row?.report_json) return json({ error: "Report not found." }, 404);
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    const deleted = await deleteReportRowsWithBlobs(env, [{ id, report_json: row.report_json }]);
    if (deleted.protectedIds.includes(id)) {
      /** @type {{ expires_at: string | null } | null} */
      const kept = await env.WAITLIST_DB.prepare("SELECT expires_at FROM audit_reports WHERE id = ?").bind(id).first();
      row.expires_at = kept?.expires_at || null;
    } else {
      return json({ error: "This report expired. Run a new audit to get a fresh report." }, 404);
    }
  }
  if (row.owner_email && row.owner_email !== access.ownerEmail) return json({ error: "Report not found." }, 404);
  if (
    row.owner_invite_id &&
    !access.memberEmail &&
    access.accessMode !== "founder-override" &&
    row.owner_invite_id !== access.inviteId
  ) {
    return json({ error: "Report not found." }, 404);
  }

  const reportJson = await reportJsonForRow(env, row);
  if (!reportJson) {
    const unavailable = await reportDataUnavailable(env, row);
    return json({ error: unavailable.message, code: unavailable.code }, unavailable.httpStatus);
  }
  const report = applyIgnoredIssues(
    JSON.parse(reportJson),
    await ignoreRulesFor(env, row.owner_email || access.ownerEmail, row.target_host)
  );
  if (report.projectedScore && Array.isArray(report.repairPlan)) {
    report.projectedScore = projectedScore(report.repairPlan, report.findings || [], report.projectedScore.from);
  }
  report.reportUrl = `${url.origin}${report.reportPath || `/beta/reports/${id}`}`;

  if (report.retention || row.expires_at) {
    report.retention = { ...report.retention, expiresAt: row.expires_at || "", preserved: !row.expires_at };
  }

  const fullAccess = await hasFullReportAccess(env, access, id);
  report.earlyBird = await advertisedEarlyBird(env);
  if (!fullAccess && (wantsBrief || wantsRemediationBrief || wantsWorkbook)) return planRequiredResponse();

  if (wantsWorkbook) {
    const issues = (report.findings || []).filter(
      (/** @type {{ severity?: string }} */ finding) => finding.severity !== "good"
    );
    return new Response(
      xlsxWorkbook(issueSheets(issues, problemPoints(report)), new Date(), { title: `${row.target_host} problems` }),
      {
        headers: {
          "cache-control": "no-store",
          "content-disposition": `attachment; filename="${reportExportFilename({ host: row.target_host, what: "problems", date: report.scannedAt, ext: "xlsx" })}"`,
          "content-type": XLSX_TYPE,
          "x-robots-tag": "noindex, nofollow"
        }
      }
    );
  }

  if (wantsBrief) {
    return new Response(repairBriefForDownload(report), {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="${reportExportFilename({ host: row.target_host, what: "repair brief", date: report.scannedAt, ext: "md" })}"`,
        "content-type": "text/markdown; charset=utf-8",
        "x-robots-tag": "noindex, nofollow"
      }
    });
  }

  if (wantsRemediationBrief) return jsonNoStore(buildRemediationBrief(report));

  const fixRequest = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_requests WHERE report_id = ? AND owner_email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (fixRequest?.id) {
    report.fixRequest = fixRequestResponse(fixRequest);
    if (fixRequest.final_report_id) {
      report.fixRequest.finalReportPath = `/beta/reports/${encodeURIComponent(/** @type {string} fix_requests.final_report_id is TEXT */ (fixRequest.final_report_id))}`;
    }
  }
  if (!fullAccess) {
    return jsonNoStore(
      teaseReport(
        { ...report, id },
        {
          reportUrl: report.reportUrl,
          fixRequest: report.fixRequest || null,
          unlockMessage: PLAN_REQUIRED_MESSAGE,
          earlyBird: report.earlyBird
        }
      )
    );
  }
  try {
    await seedRepairProposalsForReport(env, report, row, access.ownerEmail);
  } catch (error) {
    console.error("Repair proposal seeding failed", error);
  }
  report.repairProposals = await repairProposalsForReport(env, id, access.ownerEmail);
  report.repairSprint = repairSprintEligibilityFromProposals(report.repairProposals, report.fixRequest || null, {
    checkoutReady: dodoRepairSprintCheckoutConfigStatus(env).checkoutReady
  });
  report.agencyWorkspace = await agencyWorkspaceAccessForOwner(env, access.ownerEmail);

  report.remediationBrief = buildRemediationBrief(report);
  return jsonNoStore(report);
}

/** @param {unknown} value @param {number} [max] @param {unknown} [fallback] */
export function jsonForStorage(value, max = 4000, fallback = {}) {
  const json = JSON.stringify(value ?? fallback);
  if (json.length <= max) return json;
  const compactJson = JSON.stringify(compactJsonValue(value, Math.max(120, Math.floor(max / 4))));
  if (compactJson.length <= max) return compactJson;
  return JSON.stringify(fallback);
}

/** @param {unknown} value @param {number} stringMax @returns {unknown} */
function compactJsonValue(value, stringMax) {
  if (typeof value === "string") return cleanText(value, stringMax);
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => compactJsonValue(item, stringMax));
  if (!value || typeof value !== "object") return value;
  /** @type {Record<string, unknown>} */
  const compact = {};
  for (const [key, child] of Object.entries(value).slice(0, 20)) {
    compact[key] = compactJsonValue(child, stringMax);
  }
  compact.truncated = true;
  return compact;
}

/** @param {{ report_json?: unknown }[]} rows */
export function summarizeIssuePatterns(rows) {
  /** @type {Map<string, { title: string, count: number, critical: number, warnings: number, notices: number }>} */
  const counts = new Map();

  for (const row of rows) {
    const report = parseJson(row.report_json, {});
    for (const finding of report.findings || []) {
      if (finding.severity === "good") continue;
      const key = issuePatternKey(finding.title || "Unknown issue");
      const current = counts.get(key) || { title: key, count: 0, critical: 0, warnings: 0, notices: 0 };
      current.count += 1;
      if (finding.severity === "critical") current.critical += 1;
      if (finding.severity === "warning") current.warnings += 1;
      if (finding.severity === "notice") current.notices += 1;
      counts.set(key, current);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12);
}
