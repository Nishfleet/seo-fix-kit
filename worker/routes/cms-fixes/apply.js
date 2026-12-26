import { clearConnectionBroken, markConnectionBroken } from "../../lib/connection-alerts.js";
import { fixApplyHold } from "../../../shared/fix-apply/controls.js";
import { loadFixApplyControls } from "../../lib/fix-apply-controls.js";
import { applyFixes, previewFixes, signInRefused } from "../../../shared/fix-apply/engine.js";
import { opsFromDrafts } from "../../../shared/ai-page-fixes.js";
import {
  detectSitePlatform,
  robotsTxtNeedsReview,
  suggestedRobotsTxt,
  suggestedSiteOps
} from "../../../shared/fix-apply/site-tools.js";
import { LINK_ISSUE_ID, opsFromLinkSuggestions } from "../../../shared/fix-apply/content-links.js";
import { mergeOps, opsFromRepairItems, robotsContentSignal } from "../../../shared/fix-apply/ops.js";
import { shopifyEmbedActivationUrl } from "../../../shared/fix-apply/shopify.js";
import { webflowFieldNote } from "../../../shared/fix-apply/webflow.js";
import { rerunReportProvesIssue, repairProofIssueForAction } from "../../../shared/repair-action-rules.js";
import { loadAiDrafts } from "../../lib/ai-page-fixes.js";
import { templateOpsFor } from "../../lib/meta-templates.js";
import { indexNowOps, indexNowStatus, pingIndexNow } from "../../lib/index-now-sites.js";
import {
  customerSiteRequest,
  listConnections,
  providerAvailability,
  touchConnection
} from "../../lib/fix-connections.js";
import { jsonNoStore } from "../../lib/http.js";
import { ownerReportRow } from "../../lib/report-data.js";
import { parseJson } from "../../lib/text.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";
import { reportFixesUnlocked } from "../fix-kit.js";
import { reportServedError } from "../../../shared/served-error.js";
import { reportContext, unlockedReportContext, repairItems, connectionForReport, cmsError } from "./common.js";

const OpSchema = z.object({
  pageUrl: z.string().max(2048),
  key: z.string().max(2100),
  value: z.string().max(20000).nullable(),
  issueIds: z.array(z.string().max(160)).max(50).optional()
});

const PreviewBody = body({ connectionId: text(64), ops: z.array(OpSchema).max(100).optional() });

const ApplyBody = body({
  connectionId: text(64),
  ops: z.array(OpSchema).min(1).max(100),
  expectedBefore: z
    .union([
      z.record(z.string(), z.string().max(20000).nullable()),
      z
        .array(
          z.object({
            pageUrl: z.string().max(2048),
            key: z.string().max(2100),
            before: z.string().max(20000).nullable()
          })
        )
        .max(100)
    ])
    .optional(),
  publish: z.boolean().optional(),
  publishAll: z.boolean().optional()
});

export const candidateOps = async (env, context) =>
  opsFromDrafts(
    await loadAiDrafts(env, context.access.ownerEmail, context.reportId),
    mergeOps([
      ...opsFromRepairItems(await repairItems(env, context)),
      ...opsFromLinkSuggestions(context.report),
      ...(await robotsOps(context.report)),
      ...suggestedSiteOps(context.report),
      ...(await indexNowOps(env, context.report, context.siteHost)),
      ...(await templateOpsFor(env, context.access.ownerEmail, context.siteHost, context.report))
    ])
  );

export const SUGGESTED_CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";

async function robotsOps(report) {
  try {
    const url = new URL("/robots.txt", report.origin || report.url || report.pages?.[0]?.url).href;
    const response = await customerSiteRequest(
      url,
      { headers: { accept: "text/plain", "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)" } },
      { followRedirects: true }
    );
    const body = response.ok ? (await response.text()).slice(0, 512_000) : "";
    const ops = [];
    const op = robotsTxtNeedsReview(report) ? suggestedRobotsTxt(report, { status: response.status, body }) : null;
    if (op) ops.push(op);
    if (response.status < 500 && !robotsContentSignal(body))
      ops.push({
        pageUrl: url,
        key: "contentSignal",
        value: SUGGESTED_CONTENT_SIGNAL,
        issueIds: ["suggest-content-signal"]
      });
    return ops;
  } catch {
    return [];
  }
}

export function publicApplication(row = {}) {
  const changes = parseJson(row.changes_json, []);
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    published: Boolean(row.published),
    changes: changes.map((change) => ({
      pageUrl: change.pageUrl,
      key: change.key,
      before: change.before,
      after: change.after,
      requested: change.requested,
      issueIds: change.issueIds || [],
      field: webflowFieldNote(change.target, change.key),
      target: { label: change.target?.label || "", adminUrl: change.target?.adminUrl || "" }
    })),
    result: parseJson(row.result_json, null),
    verify: parseJson(row.verify_json, null),
    rerunJobId: row.rerun_job_id || "",
    error: row.error || "",
    createdAt: row.created_at,
    appliedAt: row.applied_at || "",
    rolledBackAt: row.rolled_back_at || "",
    verifiedAt: row.verified_at || ""
  };
}

export const loadApplication = async (env, context, applicationId) =>
  env.WAITLIST_DB.prepare(`SELECT * FROM fix_applications WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`)
    .bind(String(applicationId || ""), context.reportId, context.access.ownerEmail)
    .first();

export async function setQueueStatus(env, context, issueIds, status) {
  const ids = [...new Set(issueIds.filter(Boolean))];
  if (!ids.length) return;
  await env.WAITLIST_DB.prepare(
    `UPDATE repair_queue_items SET status = ?, action_mode = 'cms_draft', updated_at = ?, updated_by_email = ? WHERE
      report_id = ? AND owner_email = ? AND issue_id IN (${ids.map(() => "?").join(", ")})`
  )
    .bind(
      status,
      new Date().toISOString(),
      context.access.ownerEmail,
      context.reportId,
      context.access.ownerEmail,
      ...ids
    )
    .run();
}

export async function getCmsFixes(request, env, params) {
  const context = await reportContext(request, env, params.id);
  if (context.response) return context.response;
  const unlocked = await reportFixesUnlocked(env, context.access, context.reportId);
  const connections = (await listConnections(env, context.access.ownerEmail)).filter(
    (connection) => connection.siteHost === context.siteHost
  );
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_applications WHERE report_id = ? AND owner_email = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(context.reportId, context.access.ownerEmail)
    .all();
  const applications = [];
  for (const row of rows.results) applications.push(await withRerun(env, context, publicApplication(row)));
  const candidates = unlocked ? await candidateOps(env, context) : [];
  const origin = context.report.origin || context.report.url;
  const indexNow = unlocked && origin ? await indexNowStatus(env, origin, context.siteHost) : null;
  return jsonNoStore({
    ok: true,
    unlocked,
    siteHost: context.siteHost,
    platform: detectSitePlatform(context.report),
    providers: providerAvailability(env),
    connections,
    candidateCount: candidates.length,
    candidates,
    indexNow: indexNow ? { state: indexNow.state, live: indexNow.live } : null,
    applications
  });
}

export async function withRerun(env, context, application) {
  if (!application.rerunJobId) return application;
  const job = await env.WAITLIST_DB.prepare(
    `SELECT status, report_id FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(application.rerunJobId, context.access.ownerEmail)
    .first();
  if (!job) return application;
  const rerun = { status: job.status, reportId: job.report_id || "", issues: [] };
  if (job.status === "completed" && job.report_id) {
    const row = await ownerReportRow(env, job.report_id, context.access);
    const rerunReport = row ? parseJson(row.report_json, null) : null;
    const served = reportServedError(rerunReport);
    if (served) rerun.servedError = { title: served.title, nextStep: served.nextStep };
    else if (rerunReport) {
      const issueIds = [...new Set(application.changes.flatMap((change) => change.issueIds))].filter(
        (issueId) =>
          !issueId.startsWith("ai-") &&
          !issueId.startsWith("suggest-") &&
          !issueId.startsWith("template-") &&
          issueId !== LINK_ISSUE_ID
      );
      rerun.issues = issueIds.map((issueId) => {
        const issue = repairProofIssueForAction(context.report, { issue_id: issueId });
        return { issueId, title: issue.title || issueId, fixed: rerunReportProvesIssue(rerunReport, issue, "fixed") };
      });
    }
  }
  return { ...application, rerun };
}

export async function previewCmsFixes(request, env, params) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, PreviewBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const resolved = await connectionForReport(env, context, parsed.data.connectionId);
  if (resolved.response) return resolved.response;
  const ops = parsed.data.ops || (await candidateOps(env, context));
  let preview;
  try {
    preview = await previewFixes(resolved.adapter, resolved.connection, ops);
  } catch (error) {
    return cmsError(error);
  }
  if (preview.rateLimited)
    return jsonNoStore({ error: preview.error, code: preview.code, rateLimited: true }, preview.status);
  await refreshWordPressMeta(env, resolved.connection, preview);
  return jsonNoStore({
    ok: true,
    provider: resolved.connection.provider,
    rows: preview.rows.map((row) => ({
      ...row,
      field: webflowFieldNote(row.target, row.key),
      target: { label: row.target.label, adminUrl: row.target.adminUrl }
    })),
    unsupported: preview.unsupported,
    embedActivationUrl:
      resolved.connection.provider === "shopify" && env.SHOPIFY_API_KEY
        ? shopifyEmbedActivationUrl(resolved.connection.meta.shop, env.SHOPIFY_API_KEY)
        : ""
  });
}

async function refreshWordPressMeta(env, connection, preview) {
  if (connection.provider !== "wordpress") return;
  const target = preview.rows.find((row) => row.target?.seoPlugin !== undefined)?.target;
  const seoPlugin = target?.seoPlugin ?? "";
  const pluginVersion = target ? String(target.connectorVersion || "") : connection.meta.pluginVersion;
  const pluginInstalled =
    preview.rows.length > 0 || !preview.unsupported.some((item) => /Connector plugin/.test(item.reason));
  if (
    pluginInstalled !== connection.meta.pluginInstalled ||
    seoPlugin !== (connection.meta.seoPlugin ?? "") ||
    pluginVersion !== connection.meta.pluginVersion
  ) {
    await touchConnection(env, connection.id, { ...connection.meta, pluginInstalled, seoPlugin, pluginVersion });
  }
}

export async function applyCmsFixes(request, env, params) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, ApplyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const resolved = await connectionForReport(env, context, parsed.data.connectionId);
  if (resolved.response) return resolved.response;
  const { connection, adapter } = resolved;
  let applied;
  try {
    applied = await recordedApply(env, {
      ownerEmail: context.access.ownerEmail,
      reportId: context.reportId,
      connection,
      adapter,
      ops: parsed.data.ops,
      expectedBefore: parsed.data.expectedBefore,
      publish: Boolean(parsed.data.publish),
      publishAll: Boolean(parsed.data.publishAll)
    });
  } catch (error) {
    return cmsError(error);
  }
  const { result, applicationId } = applied;
  if (!result.ok) {
    return jsonNoStore(
      {
        error: result.error,
        code: result.code,
        ...(result.publishHeld && { publishHeld: true }),
        ...(result.heldKinds && { heldKinds: result.heldKinds }),
        conflicts: result.conflicts,
        unsupported: result.unsupported,
        ...(result.unknownKeys ? { unknownKeys: result.unknownKeys } : {}),
        rolledBack: result.rolledBack,
        ...(result.rateLimited && { rateLimited: true }),
        ...(result.restoreErrors?.length && { restoreErrors: result.restoreErrors }),
        ...(result.changes && !result.rolledBack && applicationId && { applicationId })
      },
      result.status || 400
    );
  }
  if (result.noop) return jsonNoStore({ ok: true, noop: true, message: "Every field already has that value." });
  const row = await loadApplication(env, context, applicationId);
  return jsonNoStore({ ok: true, application: publicApplication(row) }, 201);
}

export async function recordedApply(
  env,
  { ownerEmail, reportId, connection, adapter, ops, expectedBefore, publish = false, publishAll = false }
) {
  const hold = fixApplyHold((await loadFixApplyControls(env)).controls, {
    provider: connection.provider,
    label: adapter.label,
    siteHost: connection.siteHost,
    keys: ops.map((/** @type {{ key: string }} */ op) => op.key)
  });
  if (hold) {
    /** @type {import("../../../shared/fix-apply/types").ApplyResult} */
    const held = { ok: false, ...hold };
    return { result: held, applicationId: null };
  }
  const applicationId = crypto.randomUUID();
  const now = new Date().toISOString();
  let snapshotSaved = false;
  let result;
  try {
    result = await applyFixes(adapter, connection, ops, {
      expectedBefore,
      publish,
      publishAll,
      saveSnapshot: async (changes) => {
        await env.WAITLIST_DB.prepare(
          `INSERT INTO fix_applications (id, owner_email, report_id, connection_id, provider, site_host, status,
            changes_json, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'applying', ?, ?, ?, ?)`
        )
          .bind(
            applicationId,
            ownerEmail,
            reportId,
            connection.id,
            connection.provider,
            connection.siteHost,
            JSON.stringify(changes),
            publish ? 1 : 0,
            now,
            now
          )
          .run();
        snapshotSaved = true;
      }
    });
  } catch (error) {
    if (snapshotSaved)
      await finishApplication(env, applicationId, "partially_applied", { error: String(error?.message || error) });
    if (signInRefused(error)) await cmsSignInBroken(env, ownerEmail, connection, adapter);
    throw error;
  }
  await touchConnection(env, connection.id);
  if (result.signInRefused) await cmsSignInBroken(env, ownerEmail, connection, adapter);
  else if (result.ok) await clearConnectionBroken(env, ownerEmail, "cms", connection.id);
  if (!result.ok) {
    if (snapshotSaved) {
      await finishApplication(env, applicationId, result.rolledBack ? "rolled_back" : "partially_applied", {
        error: result.error,
        result: { restoreErrors: result.restoreErrors || [] },
        changes: result.changes || null
      });
    }
    return { result, applicationId };
  }
  if (result.noop) return { result, applicationId };
  const applied =
    /** @type {NonNullable<typeof result.changes>} @description an applied batch that changed something always lists its changes */ (
      result.changes
    );
  const pageUrls = applied.map((change) => change.pageUrl);
  const indexNow = pageUrls.length
    ? await pingIndexNow(env, { origin: new URL(pageUrls[0]).origin, siteHost: connection.siteHost, urls: pageUrls })
    : null;
  await finishApplication(env, applicationId, "applied", {
    result: { afterApply: result.afterApply, indexNow },
    appliedAt: now,
    changes: result.changes
  });
  await setQueueStatus(
    env,
    { access: { ownerEmail }, reportId },
    applied.flatMap((change) => change.issueIds),
    "applied"
  );
  return { result, applicationId };
}

function cmsSignInBroken(env, ownerEmail, connection, adapter) {
  const name = adapter?.label || connection.provider;
  return markConnectionBroken(env, ownerEmail, "cms", connection.id, {
    label: `${name} · ${connection.siteHost}`,
    site: connection.siteHost,
    reason: `${name} refused our saved sign-in. Reconnect it to keep applying fixes.`
  });
}

/** @param {Env} env
 * @param {string} id
 * @param {string} status
 * @param {{ error?: string, result?: object | null, appliedAt?: string | null, rolledBackAt?: string | null, changes?: object[] | null }} [options] */
export async function finishApplication(
  env,
  id,
  status,
  { error = "", result = null, appliedAt = null, rolledBackAt = null, changes = null } = {}
) {
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_applications SET status = ?, error = ?, result_json = COALESCE(?, result_json), applied_at =
      COALESCE(?, applied_at), rolled_back_at = COALESCE(?, rolled_back_at), changes_json = COALESCE(?, changes_json),
      updated_at = ? WHERE id = ?`
  )
    .bind(
      status,
      error || null,
      result ? JSON.stringify(result) : null,
      appliedAt,
      rolledBackAt,
      changes ? JSON.stringify(changes) : null,
      new Date().toISOString(),
      id
    )
    .run();
}
