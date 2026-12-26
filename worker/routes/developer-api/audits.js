/** @description Audits through the API: starting, listing, showing, issues, full report, comparing two audits, asking about a report and deleting. */
import { parseCrawlSettings } from "../../../shared/crawl-settings.js";
import { secretBoxConfigured } from "../../lib/secret-box.js";
import {
  clampPageLimit,
  normalizeUrl,
  parseAuditCompetitorUrls,
  publicAuditUrlStatus
} from "../../../shared/audit-engine.js";
import { parseBacklinkRows } from "../../../shared/backlink-audit.js";
import { parseExtractionRules } from "../../../shared/custom-extraction.js";
import { parseKeywordRows } from "../../../shared/keyword-rank-audit.js";
import { parseLocalSeoInput } from "../../../shared/local-seo-audit.js";
import { normalizeRenderedCrawlTarget } from "../../../shared/rendered-crawl-scale.js";
import { teaseReport, teaserSummary } from "../../../shared/report-teaser.js";
import { AiFixError } from "../../lib/ai-page-fixes.js";
import { askReport } from "../../lib/report-assistant.js";
import { apiAccessResponse, apiAccessStatus, auditAuthorizationStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { deleteReportRowsWithBlobs, protectedFixRequestForReport } from "../../lib/report-data.js";
import { apiAuditResponse, apiIssueResponse, apiReportResponse, issueFixContext } from "../../lib/serializers.js";
import { applyIgnoredIssues } from "../../../shared/ignored-issues.js";
import { severityRank } from "../../../shared/text.js";
import { buildReportDelta } from "../../../shared/report-delta.js";
import { ignoreRulesFor } from "../../lib/ignored-issues.js";
import { isSafeUuid, isoSecondsFromNow } from "../../lib/text.js";
import {
  activeAuditJobCount,
  activeAuditJobForTarget,
  auditQuotaStatus,
  createAuditJob,
  enqueueAuditJob,
  auditInputFields,
  failStaleRunningAuditJobs
} from "../audits.js";
import { body, number, parseJsonBody, z } from "../../lib/validation.js";
import { aiPausedResponse, isAiBudgetError } from "../../lib/ai-spend-guard.js";
import { apiAuditIdFromPath, resolveApiAuditReport, apiRepairQueueOverlay, teaserLock } from "./common.js";

/** @typedef {import("../../lib/serializers.js").ReportFinding} ReportFinding */

const ApiAskBody = body({
  question: z.string().trim().min(3).max(500),
  history: z
    .array(z.object({ question: z.string().max(500), answer: z.string().max(4000) }))
    .max(6)
    .optional()
});

const ApiAuditBody = body(
  {
    url: z.string().nullish(),
    max_pages: number(),
    maxPages: number(),
    rendered_crawl_target: number(),
    renderedCrawlTarget: number(),
    crawlScaleTarget: number(),
    ...auditInputFields
  },
  { targetUrl: "url" }
);

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx */
export async function apiCreateAudit(request, env, ctx) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAuditBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  let targetUrl;
  try {
    targetUrl = normalizeUrl(body.url || "");
  } catch {
    return jsonNoStore({ error: "Enter a valid public website URL." }, 400);
  }
  const publicUrlCheck = publicAuditUrlStatus(targetUrl);
  if (!publicUrlCheck.ok) return jsonNoStore({ error: publicUrlCheck.error }, 400);
  const authorization = await auditAuthorizationStatus(env, access, targetUrl);
  if (!authorization.ok) {
    return jsonNoStore(
      { error: authorization.error, code: authorization.code, site: authorization.site },
      authorization.status || 403
    );
  }
  const competitorInput = parseAuditCompetitorUrls(body, targetUrl);
  if (!competitorInput.ok) return jsonNoStore({ error: competitorInput.error }, 400);
  const competitorUrls = competitorInput.urls;
  const backlinkInput = parseBacklinkRows(body, targetUrl, { allowPrivate: false });
  if (!backlinkInput.ok) return jsonNoStore({ error: backlinkInput.error }, 400);
  const backlinkRows = backlinkInput.rows;
  const localSeoInput = parseLocalSeoInput(body, targetUrl, { allowPrivate: false });
  if (!localSeoInput.ok) return jsonNoStore({ error: localSeoInput.error }, 400);
  const localSeo = localSeoInput.input;
  const keywordInput = parseKeywordRows(body, targetUrl, { allowPrivate: false });
  if (!keywordInput.ok) return jsonNoStore({ error: keywordInput.error }, 400);
  const keywordRows = keywordInput.rows;
  const extractionInput = parseExtractionRules(body.extraction_rules ?? body.extractionRules ?? []);
  if (!extractionInput.ok) return jsonNoStore({ error: extractionInput.error }, 400);
  const extractionRules = extractionInput.rules;
  const crawlInput = parseCrawlSettings(body.crawl_settings ?? body.crawlSettings ?? null, targetUrl);
  if (!crawlInput.ok) return jsonNoStore({ error: crawlInput.error }, 400);
  if (crawlInput.auth && !secretBoxConfigured(env))
    return jsonNoStore({ error: "Password-protected sites aren't available yet." }, 400);
  const crawlSettings = crawlInput.settings;
  const renderedCrawlTarget = normalizeRenderedCrawlTarget(
    body.rendered_crawl_target || body.renderedCrawlTarget || body.crawlScaleTarget || 0
  );
  const maxPages = clampPageLimit(body.max_pages || body.maxPages || 10);
  await failStaleRunningAuditJobs(env, access.ownerEmail);
  const existingJob = await activeAuditJobForTarget(
    env,
    access,
    targetUrl,
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    maxPages,
    extractionRules,
    /** @type {Parameters<typeof activeAuditJobForTarget>[10]} jobs.js infers only null from the default */ (
      /** @type {unknown} */ (crawlSettings)
    )
  );
  if (existingJob) {
    return jsonNoStore(
      {
        ok: true,
        deduped: true,
        audit: apiAuditResponse(existingJob),
        audit_id: existingJob.id,
        status_url: `/v1/audits/${existingJob.id}`
      },
      202
    );
  }
  const activeCount = await activeAuditJobCount(env, access);
  if (activeCount >= 3) {
    return jsonNoStore(
      {
        error: "You already have 3 audits running. Wait for one to finish before starting another.",
        code: "AUDIT_JOBS_ACTIVE_LIMIT"
      },
      429
    );
  }

  const quota = await auditQuotaStatus(request, env, access, targetUrl);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const job = await createAuditJob(env, access, targetUrl, maxPages, {
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    extractionRules,
    crawlSettings,
    crawlAuth: crawlInput.auth
  });
  await enqueueAuditJob(env, ctx, job.id, new URL(request.url).origin);
  return jsonNoStore(
    {
      ok: true,
      audit: apiAuditResponse(job),
      audit_id: job.id,
      status_url: `/v1/audits/${job.id}`,
      estimated_completion: isoSecondsFromNow(5 * 60)
    },
    202
  );
}

/** @param {Request} request @param {Env} env */
export async function apiListAudits(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_jobs WHERE owner_email = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY updated_at DESC
      LIMIT 50`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .all();
  return jsonNoStore({ ok: true, audits: rows.results.map(apiAuditResponse) });
}

/** @param {Request} request @param {Env} env */
export async function apiGetAudit(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/");
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Audit not found." }, 404);
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return jsonNoStore({ error: "Audit not found." }, 404);
  return jsonNoStore({ ok: true, audit: apiAuditResponse(row) });
}

/** @param {Request} request @param {Env} env */
export async function apiGetAuditIssues(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/issues");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  if (resolved.locked) {
    const locked = teaserSummary(resolved.report);
    return jsonNoStore({
      ok: true,
      auditId: resolved.job?.id || "",
      reportId: resolved.report.id,
      auditedAt: resolved.report.createdAt || "",
      ...teaserLock(request),
      issues: locked.locked,
      total: locked.total
    });
  }
  const query = issueQuery(new URL(request.url).searchParams);
  if (query.error) return jsonNoStore({ error: query.error, code: "invalid_request" }, 400);
  const filter = /** @type {IssueFilter} issueQuery's error messages are never empty */ (query);
  const findings = (resolved.report.findings || [])
    .filter(
      (/** @type {ReportFinding} */ finding) =>
        finding.severity !== "good" &&
        (!filter.severities.size ||
          filter.severities.has(/** @type {string} a finding with no severity matches none */ (finding.severity))) &&
        (!filter.pageUrl || samePage(finding.pageUrl, filter.pageUrl))
    )
    .sort(
      (/** @type {ReportFinding} */ a, /** @type {ReportFinding} */ b) =>
        severityRank(a.severity) - severityRank(b.severity)
    );
  const queue = await apiRepairQueueOverlay(env, access, resolved.report.id, resolved.report);
  const context = issueFixContext(resolved.report);
  const limit = filter.limit ?? Math.max(findings.length, 1);
  const shown = findings.slice(filter.offset, filter.offset + limit);
  const next = filter.offset + limit;
  return jsonNoStore({
    ok: true,
    auditId: resolved.job?.id || "",
    reportId: resolved.report.id,
    auditedAt: resolved.report.createdAt || "",
    framework: context.framework?.name || "",
    issues: shown.map((/** @type {(typeof shown)[number]} */ finding) =>
      apiIssueResponse(finding, queue.byIssue.get(finding.id), context)
    ),
    total: findings.length,
    offset: filter.offset,
    next_offset: next < findings.length ? next : null
  });
}

const ISSUE_SEVERITIES = new Set(["critical", "warning", "notice"]);

/** @typedef {{ severities: Set<string>, limit: number | null, offset: number, pageUrl: string }} IssueFilter */

/** @param {URLSearchParams} params
 * @returns {{ error: string } | ({ error?: undefined } & IssueFilter)} */
function issueQuery(params) {
  const severities = new Set(
    String(params.get("severity") || "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
  );
  const unknown = [...severities].find((value) => !ISSUE_SEVERITIES.has(value));
  if (unknown) return { error: `Unknown severity "${unknown.slice(0, 40)}". Use critical, warning or notice.` };
  /** @param {string} name @param {number} min @param {number} max */
  const whole = (name, min, max) => {
    if (!params.has(name)) return null;
    const value = Number(params.get(name));
    return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
  };
  const limit = whole("limit", 1, 500);
  const offset = whole("offset", 0, 100_000);
  if (limit === undefined) return { error: "limit must be a whole number from 1 to 500." };
  if (offset === undefined) return { error: "offset must be a whole number from 0 to 100000." };
  return { severities, limit, offset: offset ?? 0, pageUrl: String(params.get("page_url") || "").slice(0, 2048) };
}

/** @param {string} [a] @param {string} [b] */
function samePage(a = "", b = "") {
  /** @param {string} value */
  const clean = (value) =>
    String(value || "")
      .replace(/#.*$/, "")
      .replace(/\/+$/, "")
      .toLowerCase();
  return clean(a) === clean(b);
}

/** @param {Request} request @param {Env} env */
export async function apiGetAuditReport(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/report");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  if (resolved.locked) return jsonNoStore({ ok: true, ...teaserLock(request), report: teaseReport(resolved.report) });
  const queue = await apiRepairQueueOverlay(env, access, resolved.report.id, resolved.report);
  return jsonNoStore({ ok: true, report: apiReportResponse(resolved.report, { repairQueueItems: queue.items }) });
}

/** @param {Request} request @param {Env} env */
export async function apiCompareAudits(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/compare");
  const base = await resolveApiAuditReport(env, access, id);
  if (!base.ok)
    return jsonNoStore({ ...(base.lock ? teaserLock(request) : {}), error: base.error }, base.status || 404);
  const host = base.report.targetHost || "";
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, created_at, score FROM audit_reports WHERE owner_email = ? AND target_host = ? AND id != ? AND
      (expires_at IS NULL OR expires_at > ?) AND served_error IS NULL ORDER BY created_at DESC LIMIT 100`
  )
    .bind(access.ownerEmail, host, base.report.id, new Date().toISOString())
    .all();
  const options = (rows.results || []).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    score: row.score ?? null
  }));
  const withId = String(new URL(request.url).searchParams.get("with") || "");
  if (!withId) return jsonNoStore({ ok: true, reportId: base.report.id, options });
  const other = await resolveApiAuditReport(env, access, withId);
  if (!other.ok || other.report.id === base.report.id || !options.some((option) => option.id === other.report.id))
    return jsonNoStore({ error: "That report isn't kept any more, or it's for another site." }, 404);
  const [newer, older] =
    String(other.report.createdAt) > String(base.report.createdAt)
      ? [other.report, base.report]
      : [base.report, other.report];
  const rules = await ignoreRulesFor(env, access.ownerEmail, host);
  return jsonNoStore({
    ok: true,
    reportId: base.report.id,
    options,
    newer: { id: newer.id, createdAt: newer.createdAt },
    older: { id: older.id, createdAt: older.createdAt },
    delta: buildReportDelta(applyIgnoredIssues(newer, rules), applyIgnoredIssues(older, rules))
  });
}

/** @param {Request} request @param {Env} env */
export async function apiAskAudit(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAskBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ask");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const answer = await askReport(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      report: resolved.report,
      question: parsed.data.question,
      history: parsed.data.history || []
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...answer });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof AiFixError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The assistant didn't answer. Try again." }, 502);
  }
}

/** @param {Request} request @param {Env} env */
export async function apiDeleteAudit(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/");
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Audit not found." }, 404);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_id FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return jsonNoStore({ error: "Audit not found." }, 404);
  let jobDeletedWithReport = false;
  if (row.report_id) {
    const reportRow = await env.WAITLIST_DB.prepare(
      `SELECT id, report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
    )
      .bind(row.report_id, access.ownerEmail)
      .first();
    if (reportRow?.id) {
      const deleted = await deleteReportRowsWithBlobs(env, [reportRow]);
      if (deleted.protectedIds.includes(row.report_id)) {
        const protectedFixRequest = await protectedFixRequestForReport(env, row.report_id);
        return jsonNoStore(
          {
            error: "This report is linked to a paid Fix Pack, so it cannot be deleted.",
            code: "FIX_PACK_REPORT_LOCKED",
            fixRequestId: protectedFixRequest?.id || ""
          },
          409
        );
      }
      if (!deleted.deletedIds.includes(row.report_id)) {
        return jsonNoStore({ error: "The report could not be deleted. Try again in a minute." }, 409);
      }
      jobDeletedWithReport = true;
    }
  }
  if (!jobDeletedWithReport) {
    await env.WAITLIST_DB.prepare(`DELETE FROM audit_jobs WHERE id = ? AND owner_email = ?`)
      .bind(id, access.ownerEmail)
      .run();
  }
  return jsonNoStore({ ok: true, deleted: true, auditId: id });
}
