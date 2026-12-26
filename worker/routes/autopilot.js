import {
  AUTOPILOT_KINDS,
  AUTOPILOT_MAX_CHANGES,
  autopilotPicks,
  cleanKinds,
  expectedBeforeFor,
  shouldPause,
  splitVerified
} from "../../shared/autopilot.js";
import { previewFixes, rollbackFixes, verifyLive } from "../../shared/fix-apply/engine.js";
import { comparableHost } from "../../shared/fix-apply/ops.js";
import { fixKind, kindReleasedFor } from "../../shared/fix-apply/controls.js";
import { loadFixApplyControls } from "../lib/fix-apply-controls.js";
import { emailPreferencesFor } from "../lib/audit-emails.js";
import { AUTOPILOT_PAUSED, buildAutopilotEmail } from "../lib/autopilot-emails.js";
import { dictionaryFor, localizeEmail } from "../lib/email-language.js";
import { workspaceSettings } from "../lib/workspace-settings.js";
import { emailSender, sendWorkerEmail } from "../lib/email.js";
import { siteRedirectTarget } from "../lib/fix-connections.js";
import { jsonNoStore } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import { hydrateReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import {
  candidateOps,
  connectionForReport,
  fetchLiveHtml,
  finishApplication,
  recordedApply,
  reportContext,
  setQueueStatus
} from "./cms-fixes.js";

const PLAN_MESSAGE = "Autopilot comes with Pro and Agency Workspace, because it works on your site every week.";
const RUNS_SHOWN = 10;
const SITES_PER_TICK = 10;

/** @typedef {{ owner_email: string, site_host: string, connection_id: string, enabled: number, publish: number, kinds_json: string, max_changes: number, ask_first: number, paused_reason: string | null, last_report_at: string | null, last_run_at: string | null }} AutopilotSiteRow A row of autopilot_sites */
/** @typedef {{ id: string, report_id: string, status: string, applied: number, kept: number, rolled_back: number, detail_json: string, created_at: string }} AutopilotRunRow A row of autopilot_runs */
/** @typedef {import("../lib/report-data.js").ReportRow} ReportRow */
/** @typedef {import("../lib/report-data.js").ReportAccess & { teamRole?: string }} AutopilotAccess */
/** @typedef {{ access: AutopilotAccess, report: { url?: string }, row: ReportRow, reportId: string, siteHost: string, response?: undefined }} ReportContext */
/** @typedef {Awaited<ReturnType<typeof connectionForReport>>} ResolvedConnection */
/** @typedef {ReturnType<typeof autopilotPicks>["picks"]} Picks */
/** @typedef {{ pageUrl: string, key: string, before: string | null, after: string | null | undefined, issueIds?: string[] }} StagedFix */
/** @typedef {{ applicationId?: string, applied?: number, kept?: number, rolledBack?: number, leftChanged?: number }} RunCounts */
/** @typedef {import("../lib/autopilot-emails.js").AutopilotRun} AutopilotEmailRun */

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} siteHost
 * @returns {Promise<AutopilotSiteRow | null>} */
async function settingsFor(env, ownerEmail, siteHost) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM autopilot_sites WHERE owner_email = ? AND site_host = ? LIMIT 1`)
    .bind(ownerEmail, siteHost)
    .first();
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} siteHost */
async function runsFor(env, ownerEmail, siteHost) {
  /** @type {D1Result<AutopilotRunRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM autopilot_runs WHERE owner_email = ? AND site_host = ? ORDER BY created_at DESC LIMIT ?`
  )
    .bind(ownerEmail, siteHost, RUNS_SHOWN)
    .all();
  return (rows.results || []).map((row) => ({
    id: row.id,
    reportId: row.report_id,
    status: row.status,
    applied: row.applied,
    kept: row.kept,
    rolledBack: row.rolled_back,
    detail: parseJson(row.detail_json, {}),
    createdAt: row.created_at
  }));
}

/** @param {AutopilotSiteRow | null} row */
function publicSettings(row) {
  return row
    ? {
        enabled: Boolean(row.enabled),
        connectionId: row.connection_id,
        publish: Boolean(row.publish),
        kinds: cleanKinds(parseJson(row.kinds_json, [])),
        maxChanges: row.max_changes,
        askFirst: Boolean(row.ask_first),
        pausedReason: row.paused_reason || "",
        lastRunAt: row.last_run_at || ""
      }
    : null;
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ id: string }} params */
export async function autopilotSettings(request, env, params) {
  const context = await contextFor(request, env, params.id);
  if (context.response) return context.response;
  const { ownerEmail } = context.access;
  if (request.method === "PUT") {
    if (!(await hasSubscriptionPlan(env, ownerEmail, context.access)))
      return jsonNoStore({ error: PLAN_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
    const body = await request.json().catch(() => ({}));
    const enabled = Boolean(body.enabled);
    const resolved = enabled ? await connectionForReport(env, context, String(body.connectionId || "")) : null;
    if (resolved?.response) return resolved.response;
    const now = new Date().toISOString();
    const askFirst = typeof body.askFirst === "boolean" ? (body.askFirst ? 1 : 0) : null;
    const maxChanges = Math.max(1, Math.min(AUTOPILOT_MAX_CHANGES, Number(body.maxChanges) || AUTOPILOT_MAX_CHANGES));
    await env.WAITLIST_DB.prepare(
      `INSERT INTO autopilot_sites (owner_email, site_host, connection_id, enabled, publish, kinds_json, max_changes,
        ask_first, paused_reason, last_report_at, last_run_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL,
        NULL, NULL, ?, ?)
        ON CONFLICT(owner_email, site_host) DO UPDATE SET connection_id = COALESCE(excluded.connection_id,
        autopilot_sites.connection_id), enabled = excluded.enabled, publish = excluded.publish, kinds_json =
        excluded.kinds_json, max_changes = excluded.max_changes, ask_first = COALESCE(?, autopilot_sites.ask_first), paused_reason = NULL,
        updated_at = excluded.updated_at`
    )
      .bind(
        ownerEmail,
        context.siteHost,
        resolved?.connection?.id || null,
        enabled ? 1 : 0,
        body.publish === false ? 0 : 1,
        JSON.stringify(cleanKinds(body.kinds)),
        maxChanges,
        askFirst ?? 1,
        now,
        now,
        askFirst
      )
      .run();
    if (!enabled) await expireStaged(env, ownerEmail, context.siteHost);
  }
  return settingsView(env, context);
}

/** @param {Request} request
 * @param {Env} env
 * @param {string} id
 * @returns {Promise<ReportContext | { response: Response }>} */
async function contextFor(request, env, id) {
  return /** @type {ReportContext | { response: Response }} @description reportContext answers one or the other */ (
    await reportContext(request, env, id)
  );
}

/** @param {Env} env
 * @param {ReportContext} context
 * @param {Record<string, unknown>} [extra] */
async function settingsView(env, context, extra = {}) {
  const { ownerEmail } = context.access;
  const included = await hasSubscriptionPlan(env, ownerEmail, context.access);
  return jsonNoStore({
    ...extra,
    canDecide: context.access.teamRole !== "viewer",
    ok: true,
    included,
    ...(included ? {} : { planMessage: PLAN_MESSAGE }),
    siteHost: context.siteHost,
    kinds: Object.entries(AUTOPILOT_KINDS).map(([id, kind]) => ({ id, label: kind.label })),
    settings: publicSettings(await settingsFor(env, ownerEmail, context.siteHost)),
    runs: await runsFor(env, ownerEmail, context.siteHost)
  });
}

const STAGED_GONE =
  "These fixes aren't waiting any more: they were approved, dismissed or replaced by a newer audit's.";

/** @param {Env} env
 * @param {ReportContext} context
 * @param {string} runId
 * @returns {Promise<AutopilotRunRow | null>} */
async function stagedRun(env, context, runId) {
  return env.WAITLIST_DB.prepare(
    `SELECT * FROM autopilot_runs WHERE id = ? AND owner_email = ? AND site_host = ? AND status = 'awaiting_approval'`
  )
    .bind(runId, context.access.ownerEmail, context.siteHost)
    .first();
}

/** @description Moves a staged run out of awaiting_approval once, so a double click or a second tab can't apply it twice. `decision` (who decided and when) is merged into the run's detail.
 * @param {Env} env
 * @param {string} runId
 * @param {string} status
 * @param {Record<string, unknown> | null} [decision] */
async function claimStaged(env, runId, status, decision = null) {
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE autopilot_runs SET status = ?, detail_json = CASE WHEN ? IS NULL THEN detail_json ELSE json_patch(detail_json,
      ?) END WHERE id = ? AND status = 'awaiting_approval'`
  )
    .bind(status, decision && JSON.stringify(decision), decision && JSON.stringify(decision), runId)
    .run();
  return Boolean(claimed.meta?.changes);
}

/** @description Puts an approved run back to waiting when the approval changed nothing on the site, so the owner's yes isn't lost.
 * @param {Env} env
 * @param {string} runId
 * @param {string} note */
async function unclaimStaged(env, runId, note) {
  await env.WAITLIST_DB.prepare(
    `UPDATE autopilot_runs SET status = 'awaiting_approval', detail_json = json_patch(detail_json, ?) WHERE id = ? AND
      status = 'approved'`
  )
    .bind(JSON.stringify({ approvedBy: null, approvedAt: null, lastTry: note }), runId)
    .run();
}

const decidedBy = (/** @type {AutopilotAccess} */ access) => access.memberEmail || access.ownerEmail;

const AUTOPILOT_OFF =
  "Autopilot is off or paused for this site, so these fixes can't be applied. Turn it on again, and the next audit stages fresh ones.";

/** @description Staged fixes stop being approvable once Autopilot is turned off or pauses itself.
 * @param {Env} env
 * @param {string} ownerEmail
 * @param {string} siteHost */
async function expireStaged(env, ownerEmail, siteHost) {
  await env.WAITLIST_DB.prepare(
    `UPDATE autopilot_runs SET status = 'expired' WHERE owner_email = ? AND site_host = ? AND status = 'awaiting_approval'`
  )
    .bind(ownerEmail, siteHost)
    .run();
}

/** @param {Request} request POST /api/reports/:id/autopilot/runs/:runId/dismiss: drops staged fixes without touching the site.
 * @param {Env} env
 * @param {{ id: string, runId: string }} params */
export async function dismissAutopilotRun(request, env, params) {
  const context = await contextFor(request, env, params.id);
  if (context.response) return context.response;
  const run = await stagedRun(env, context, params.runId);
  const decision = { dismissedBy: decidedBy(context.access), dismissedAt: new Date().toISOString() };
  if (!run || !(await claimStaged(env, run.id, "dismissed", decision)))
    return jsonNoStore({ error: STAGED_GONE, code: "AUTOPILOT_NOT_STAGED" }, 409);
  return settingsView(env, context, { dismissed: parseJson(run.detail_json, {}).staged?.length || 0 });
}

/** @param {Request} request POST /api/reports/:id/autopilot/runs/:runId/approve: applies the staged fixes the owner previewed, through the same write, live check and undo path as an automatic run. A page edited since staging is left alone.
 * @param {Env} env
 * @param {{ id: string, runId: string }} params */
export async function approveAutopilotRun(request, env, params) {
  const context = await contextFor(request, env, params.id);
  if (context.response) return context.response;
  const { ownerEmail } = context.access;
  if (!(await hasSubscriptionPlan(env, ownerEmail, context.access)))
    return jsonNoStore({ error: PLAN_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  const settings = await settingsFor(env, ownerEmail, context.siteHost);
  const run = await stagedRun(env, context, params.runId);
  if (!run || !settings) return jsonNoStore({ error: STAGED_GONE, code: "AUTOPILOT_NOT_STAGED" }, 409);
  if (!settings.enabled || settings.paused_reason) {
    await expireStaged(env, ownerEmail, context.siteHost);
    return jsonNoStore({ error: AUTOPILOT_OFF, code: "AUTOPILOT_OFF" }, 409);
  }
  /** @type {ReportRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, report_json, owner_email, target_host, created_at FROM audit_reports WHERE id = ? AND owner_email = ?
      LIMIT 1`
  )
    .bind(run.report_id, ownerEmail)
    .first();
  const hydrated = row ? await hydrateReportRow(env, row) : null;
  const report = parseJson(hydrated?.report_json, null);
  if (!hydrated || !report) {
    await claimStaged(env, run.id, "expired");
    return jsonNoStore(
      { error: "The audit these fixes came from has expired, so nothing was changed.", code: "AUTOPILOT_NOT_STAGED" },
      409
    );
  }
  const runContext = {
    access: { ownerEmail, accessMode: "autopilot" },
    report,
    row: hydrated,
    reportId: hydrated.id,
    siteHost: context.siteHost
  };
  const resolved = await connectionForReport(env, runContext, settings.connection_id);
  if (resolved.response) return resolved.response;
  const decision = { approvedBy: decidedBy(context.access), approvedAt: new Date().toISOString() };
  if (!(await claimStaged(env, run.id, "approved", decision)))
    return jsonNoStore({ error: STAGED_GONE, code: "AUTOPILOT_NOT_STAGED" }, 409);
  /** @type {StagedFix[]} */
  const staged = parseJson(run.detail_json, {}).staged || [];
  const picks = staged.map(({ pageUrl, key, before, after, issueIds }) => ({
    pageUrl,
    key,
    value: after,
    before,
    issueIds: issueIds || []
  }));
  const now = new Date().toISOString();
  const touch = (/** @type {string | null} */ paused) =>
    env.WAITLIST_DB.prepare(
      `UPDATE autopilot_sites SET last_run_at = ?, paused_reason = COALESCE(?, paused_reason), enabled = CASE WHEN ? IS
        NULL THEN enabled ELSE 0 END, updated_at = ? WHERE owner_email = ? AND site_host = ?`
    )
      .bind(now, paused, paused, now, ownerEmail, context.siteHost)
      .run();
  /** @type {{ status: string, changedSince?: unknown, error?: string }} */
  let outcome;
  try {
    outcome = await applyPicks(env, settings, {
      context: runContext,
      connection: resolved.connection,
      adapter: resolved.adapter,
      picks,
      skipped: 0,
      mark: (paused = null) => touch(paused),
      retryLater: () => touch(null)
    });
  } catch (error) {
    await recordRun(
      env,
      settings,
      runContext.reportId,
      "failed",
      {},
      { error: String(/** @type {Error} */ (error)?.message || error).slice(0, 300) }
    );
    outcome = { status: "failed", error: String(/** @type {Error} */ (error)?.message || error).slice(0, 300) };
  }
  const changedNothing =
    ["rate_limited", "publish_held"].includes(outcome.status) || (outcome.status === "failed" && !outcome.changedSince);
  if (changedNothing) {
    const note =
      outcome.status === "rate_limited"
        ? `${resolved.adapter.label}'s API limit was reached, so nothing was changed. Your fixes are still waiting: approve them again in a few minutes.`
        : outcome.status === "publish_held"
          ? `Nothing was changed: your ${resolved.adapter.label} site has other unpublished changes. Publish or discard them, then approve again.`
          : `Nothing was changed${outcome.error ? ` (${outcome.error})` : ""}. Your fixes are still waiting: try again.`;
    await unclaimStaged(env, run.id, note);
    return jsonNoStore({ error: note, code: "AUTOPILOT_APPROVAL_NOT_APPLIED", approved: outcome }, 409);
  }
  return settingsView(env, context, { approved: { ...outcome, count: picks.length } });
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} siteHost
 * @param {string | null} after */
async function latestReport(env, ownerEmail, siteHost, after) {
  /** @type {ReportRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, report_json, owner_email, target_host, created_at FROM audit_reports WHERE owner_email = ? AND
      target_host IN (?, ?) AND created_at > ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, siteHost, `www.${siteHost}`, after || "")
    .first();
  if (!row) return null;
  const hydrated = await hydrateReportRow(env, row);
  const report = parseJson(hydrated?.report_json, null);
  return hydrated && report ? { row: hydrated, report } : null;
}

/** @param {Env} env
 * @param {AutopilotSiteRow} settings
 * @param {string} reportId
 * @param {string} status
 * @param {RunCounts} counts
 * @param {object} detail */
async function recordRun(env, settings, reportId, status, counts, detail) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO autopilot_runs (id, owner_email, site_host, report_id, application_id, status, applied, kept,
      rolled_back, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      settings.owner_email,
      settings.site_host,
      reportId,
      counts.applicationId || null,
      status,
      counts.applied || 0,
      counts.kept || 0,
      counts.rolledBack || 0,
      JSON.stringify(detail),
      now
    )
    .run();
  return id;
}

/** @description Saves the picked fixes as one run waiting for the owner's yes, replacing any older staged run: a newer audit's fixes supersede it. Writes nothing to the CMS.
 * @param {Env} env
 * @param {AutopilotSiteRow} settings
 * @param {string} reportId
 * @param {Picks} picks
 * @param {number} skipped */
async function stageForApproval(env, settings, reportId, picks, skipped) {
  await env.WAITLIST_DB.prepare(
    `UPDATE autopilot_runs SET status = 'expired' WHERE owner_email = ? AND site_host = ? AND status = 'awaiting_approval'`
  )
    .bind(settings.owner_email, settings.site_host)
    .run();
  const staged = picks.map(({ pageUrl, key, before, value, issueIds }) => ({
    pageUrl,
    key,
    before: before ?? null,
    after: value,
    issueIds
  }));
  await recordRun(env, settings, reportId, "awaiting_approval", {}, { staged, skipped });
  return staged.length;
}

/** @param {Env} env
 * @param {AutopilotSiteRow} settings */
export async function runAutopilotSite(env, settings) {
  const now = new Date().toISOString();
  const access = { ownerEmail: settings.owner_email, accessMode: "autopilot" };
  const touch = () =>
    env.WAITLIST_DB.prepare(
      `UPDATE autopilot_sites SET last_run_at = ?, last_report_at = COALESCE(?, last_report_at), paused_reason =
        COALESCE(?, paused_reason), enabled = CASE WHEN ? IS NULL THEN enabled ELSE 0 END, updated_at = ? WHERE
        owner_email = ? AND site_host = ?`
    );
  const latest = await latestReport(env, settings.owner_email, settings.site_host, settings.last_report_at);
  if (!latest) return { status: "waiting" };
  const mark = async (/** @type {string | null} */ paused = null) =>
    touch().bind(now, latest.row.created_at, paused, paused, now, settings.owner_email, settings.site_host).run();
  const retryLater = () => touch().bind(now, null, null, null, now, settings.owner_email, settings.site_host).run();
  if (!(await hasSubscriptionPlan(env, settings.owner_email, access))) {
    await mark("Your Pro or Agency plan ended, so Autopilot stopped.");
    return { status: "paused" };
  }
  const context = {
    access,
    report: latest.report,
    row: latest.row,
    reportId: latest.row.id,
    siteHost: comparableHost(latest.report.url || latest.row.url || settings.site_host)
  };
  const resolved = await connectionForReport(env, context, settings.connection_id);
  if (resolved.response) {
    await mark("The CMS connection is gone or for another site. Reconnect it and turn Autopilot on again.");
    return { status: "paused" };
  }
  const { connection, adapter } = resolved;
  const kinds = cleanKinds(parseJson(settings.kinds_json, []));
  let preview;
  try {
    preview = await previewFixes(adapter, connection, await candidateOps(env, context));
  } catch (error) {
    await recordRun(
      env,
      settings,
      context.reportId,
      "failed",
      {},
      { error: String(/** @type {Error} */ (error)?.message || error).slice(0, 300) }
    );
    await mark();
    return { status: "failed" };
  }
  if (preview.rateLimited) {
    await recordRun(env, settings, context.reportId, "rate_limited", {}, { error: preview.error });
    await retryLater();
    return { status: "rate_limited" };
  }
  const { picks, skipped } = autopilotPicks(preview.rows, { kinds, maxChanges: settings.max_changes });
  if (!picks.length) {
    await recordRun(env, settings, context.reportId, "nothing", {}, { skipped: skipped.length });
    await mark();
    return { status: "nothing" };
  }
  if (settings.ask_first) {
    const staged = await stageForApproval(env, settings, context.reportId, picks, skipped.length);
    await mark();
    await sendAutopilotEmail(env, settings, { staged, reportId: context.reportId });
    return { status: "awaiting_approval", staged };
  }
  return applyPicks(env, settings, { context, connection, adapter, picks, skipped: skipped.length, mark, retryLater });
}

/** @description Writes the picked fixes, checks each on the live page, undoes what didn't show and reports back. Shared by a run that applies straight away and an approved staged run.
 * @param {Env} env
 * @param {AutopilotSiteRow} settings
 * @param {{ context: Pick<ReportContext, "reportId"> & { access: { ownerEmail: string } }, connection: NonNullable<ResolvedConnection["connection"]>, adapter: NonNullable<ResolvedConnection["adapter"]>, picks: Picks, skipped: number, mark: (paused?: string | null) => Promise<unknown>, retryLater: () => Promise<unknown> }} run */
async function applyPicks(env, settings, { context, connection, adapter, picks, skipped, mark, retryLater }) {
  const now = new Date().toISOString();
  const { controls } = await loadFixApplyControls(env);
  const released = picks.filter((/** @type {{ key: string }} */ pick) =>
    kindReleasedFor(controls, fixKind(pick.key), connection.siteHost)
  );
  if (!released.length) {
    await recordRun(env, settings, context.reportId, "nothing", {}, {});
    await mark();
    return { status: "nothing" };
  }
  const ops = /** @type {import("../../shared/fix-apply/types").ValidOp[]} released fixes carry a value */ (
    released.map(({ pageUrl, key, value, issueIds }) => ({ pageUrl, key, value, issueIds }))
  );
  let applied;
  try {
    applied = await recordedApply(env, {
      ownerEmail: settings.owner_email,
      reportId: context.reportId,
      connection,
      adapter,
      ops,
      expectedBefore: expectedBeforeFor(released),
      publish: Boolean(settings.publish)
    });
  } catch (error) {
    await recordRun(
      env,
      settings,
      context.reportId,
      "failed",
      {},
      { error: String(/** @type {Error} */ (error)?.message || error).slice(0, 300) }
    );
    await mark();
    return { status: "failed", error: String(/** @type {Error} */ (error)?.message || error).slice(0, 300) };
  }
  const { result, applicationId } = applied;
  if (!applicationId) {
    await recordRun(env, settings, context.reportId, "paused", {}, { error: result.error || "" });
    await retryLater();
    return { status: "paused" };
  }
  if (result.rateLimited && (result.rolledBack || !result.changes)) {
    await recordRun(env, settings, context.reportId, "rate_limited", { applicationId }, { error: result.error });
    await retryLater();
    return { status: "rate_limited" };
  }
  if (!result.ok && result.code === "CMS_WRITE_FAILED" && !result.rolledBack && result.changes?.length) {
    const left = new Set((result.restoreErrors || []).map((item) => item.pageUrl));
    const leftChanged = result.changes.filter((change) => left.has(change.pageUrl));
    const counts = {
      applicationId,
      applied: result.changes.length,
      kept: 0,
      rolledBack: 0,
      leftChanged: leftChanged.length
    };
    const detail = {
      error: result.error,
      leftChanged: leftChanged.map(({ pageUrl, key, after }) => ({ pageUrl, key, after }))
    };
    await recordRun(env, settings, context.reportId, "left_changed", counts, detail);
    await mark();
    await sendAutopilotEmail(env, settings, { ...counts, detail, unfinished: true, reportId: context.reportId });
    return { status: "left_changed", ...counts };
  }
  if (result.publishHeld) {
    await recordRun(
      env,
      settings,
      context.reportId,
      "publish_held",
      { applicationId },
      {
        error: `Autopilot changed nothing: your ${adapter.label} site has other unpublished changes, and publishing would have put them live too. Publish or discard them in ${adapter.label}, and Autopilot runs again after the next audit.`
      }
    );
    await mark();
    return { status: "publish_held" };
  }
  if (!result.ok || result.noop) {
    await recordRun(
      env,
      settings,
      context.reportId,
      result.noop ? "nothing" : "failed",
      { applicationId },
      {
        error:
          result.code === "CMS_CHANGED_SINCE_PREVIEW"
            ? "A page changed in your CMS after Autopilot picked these fixes, so nothing was changed. The next audit picks fresh ones."
            : result.error || ""
      }
    );
    await mark();
    return {
      status: result.noop ? "nothing" : "failed",
      ...(result.code === "CMS_CHANGED_SINCE_PREVIEW" && { changedSince: true }),
      ...(!result.noop && { error: result.error || "" })
    };
  }
  const changes = result.changes || [];
  const verify = await verifyLive(fetchLiveHtml, changes, { redirectTarget: siteRedirectTarget });
  const { kept, failed } = splitVerified(changes, verify);
  /** @type {typeof failed} */
  let undone = [];
  /** @type {typeof failed} */
  let stillLive = [];
  let undoError = "";
  let publishHeld = "";
  if (failed.length) {
    const undo = await rollbackFixes(adapter, connection, failed, { publish: Boolean(settings.publish) });
    const unfinished = new Set((undo.stillLive || []).map((change) => `${change.pageUrl} ${change.key}`));
    undone = [...undo.restored, ...undo.alreadyRestored].filter(
      (change) => !unfinished.has(`${change.pageUrl} ${change.key}`)
    );
    publishHeld = undo.publishHeld || "";
    const back = new Set(undone);
    stillLive = failed.filter((change) => !back.has(change));
    undoError = undo.error || undo.failed[0]?.error || undo.stillLive?.[0].reason || "";
    await setQueueStatus(
      env,
      context,
      undone.flatMap((change) => change.issueIds || []),
      "open"
    );
  }
  const rolledBack = undone.length;
  const leftChanged = stillLive.length;
  const leftNote = `${leftChanged} change${leftChanged === 1 ? "" : "s"} didn't show on the live page and couldn't be undone${undoError ? ` (${undoError})` : ""}. Use Try undo again.`;
  const leftoverId = leftChanged && kept.length ? crypto.randomUUID() : null;
  if (leftoverId) {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO fix_applications (id, owner_email, report_id, connection_id, provider, site_host, status,
        changes_json, published, error, result_json, created_at, updated_at) SELECT ?, owner_email, report_id,
        connection_id, provider, site_host, 'partially_rolled_back', ?, published, ?, ?, created_at, ? FROM
        fix_applications WHERE id = ?`
    )
      .bind(
        leftoverId,
        JSON.stringify(stillLive),
        leftNote,
        JSON.stringify({ autopilot: true, leftChanged, undoOf: applicationId }),
        now,
        applicationId
      )
      .run();
  }
  const status =
    leftChanged && !kept.length ? "partially_rolled_back" : failed.length && !kept.length ? "rolled_back" : "applied";
  await finishApplication(env, applicationId, status, {
    result: {
      autopilot: true,
      kept: kept.length,
      rolledBack,
      leftChanged,
      ...(leftoverId && { leftoverId }),
      ...(publishHeld && { publishHeld })
    },
    changes: kept.length ? kept : leftChanged ? stillLive : changes,
    ...(leftChanged && !kept.length && { error: leftNote }),
    ...(status === "rolled_back" ? { rolledBackAt: new Date().toISOString() } : {})
  });
  const ownCheck = (/** @type {typeof changes} */ own) => {
    const fields = new Set(own.map((change) => `${change.pageUrl}\u0000${change.key}`));
    const results = verify.results.filter((item) => fields.has(`${item.pageUrl}\u0000${item.key}`));
    return JSON.stringify({ ...verify, ok: results.every((item) => item.ok), results, checkedAt: now });
  };
  await env.WAITLIST_DB.prepare(`UPDATE fix_applications SET verify_json = ?, verified_at = ? WHERE id = ?`)
    .bind(ownCheck(kept.length ? kept : leftChanged ? stillLive : changes), now, applicationId)
    .run();
  if (leftoverId)
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_applications SET verify_json = ?, verified_at = ?, applied_at = (SELECT applied_at FROM
        fix_applications WHERE id = ?) WHERE id = ?`
    )
      .bind(ownCheck(stillLive), now, applicationId, leftoverId)
      .run();
  const counts = { applicationId, applied: changes.length, kept: kept.length, rolledBack, leftChanged };
  const detail = {
    kept: kept.map(({ pageUrl, key, before, after }) => ({ pageUrl, key, before, after })),
    rolledBack: undone.map(({ pageUrl, key, after }) => ({ pageUrl, key, after })),
    ...(leftChanged && { leftChanged: stillLive.map(({ pageUrl, key, after }) => ({ pageUrl, key, after })) }),
    ...(publishHeld && { publishHeld }),
    skipped
  };
  await recordRun(env, settings, context.reportId, failed.length ? "partly_kept" : "kept", counts, detail);
  const pause = shouldPause({ ...counts, rolledBack: failed.length }) ? AUTOPILOT_PAUSED : null;
  await mark(pause);
  await sendAutopilotEmail(env, settings, { ...counts, detail, paused: pause, reportId: context.reportId });
  return { status: failed.length ? "partly_kept" : "kept", ...counts };
}

/** @param {Env} env */
export async function runAutopilot(env, { limit = SITES_PER_TICK } = {}) {
  /** @type {D1Result<AutopilotSiteRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT a.* FROM autopilot_sites a WHERE a.enabled = 1 AND EXISTS (SELECT 1 FROM audit_reports r WHERE
      r.owner_email = a.owner_email AND r.target_host IN (a.site_host, 'www.' || a.site_host) AND r.created_at >
      COALESCE(a.last_report_at, '')) ORDER BY COALESCE(a.last_run_at, '') LIMIT ?`
  )
    .bind(limit)
    .all();
  const results = [];
  for (const settings of rows.results || []) {
    try {
      results.push(await runAutopilotSite(env, settings));
    } catch (error) {
      console.error(`Autopilot for ${settings.site_host} failed`, error);
      results.push({ status: "failed" });
    }
  }
  return results;
}

/** @param {Env} env
 * @param {AutopilotSiteRow} settings
 * @param {Partial<Omit<AutopilotEmailRun, "paused">> & { paused?: string | null, reportId: string }} run */
async function sendAutopilotEmail(env, settings, run) {
  if (!env.EMAIL || !emailSender(env)) return "skipped";
  try {
    const preferences = await emailPreferencesFor(env, settings.owner_email);
    if (!preferences?.auditEmails) return "skipped";
    const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const { language: chosen, locale } = await workspaceSettings(env, preferences.ownerEmail);
    const language = chosen || "en";
    const message = await localizeEmail(
      (t) =>
        buildAutopilotEmail(
          /** @type {AutopilotEmailRun} @description a staged run has no detail, and its email reads none */ ({
            site: settings.site_host,
            ...run,
            reportUrl: `${appOrigin}/beta/reports/${run.reportId}`
          }),
          { unsubscribeUrl, t }
        ),
      await dictionaryFor(env, language),
      language,
      locale
    );
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return "sent";
  } catch (error) {
    console.error("Autopilot email failed", error);
    return "failed";
  }
}
