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
import { escapeHtml } from "../../shared/html.js";
import { emailButton } from "../../shared/email-layout.js";
import { emailPreferencesFor } from "../lib/audit-emails.js";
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

async function settingsFor(env, ownerEmail, siteHost) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM autopilot_sites WHERE owner_email = ? AND site_host = ? LIMIT 1`)
    .bind(ownerEmail, siteHost)
    .first();
}

async function runsFor(env, ownerEmail, siteHost) {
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

function publicSettings(row) {
  return row
    ? {
        enabled: Boolean(row.enabled),
        connectionId: row.connection_id,
        publish: Boolean(row.publish),
        kinds: cleanKinds(parseJson(row.kinds_json, [])),
        maxChanges: row.max_changes,
        pausedReason: row.paused_reason || "",
        lastRunAt: row.last_run_at || ""
      }
    : null;
}

export async function autopilotSettings(request, env, params) {
  const context = await reportContext(request, env, params.id);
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
    const maxChanges = Math.max(1, Math.min(AUTOPILOT_MAX_CHANGES, Number(body.maxChanges) || AUTOPILOT_MAX_CHANGES));
    await env.WAITLIST_DB.prepare(
      `INSERT INTO autopilot_sites (owner_email, site_host, connection_id, enabled, publish, kinds_json, max_changes,
        paused_reason, last_report_at, last_run_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)
        ON CONFLICT(owner_email, site_host) DO UPDATE SET connection_id = COALESCE(excluded.connection_id,
        autopilot_sites.connection_id), enabled = excluded.enabled, publish = excluded.publish, kinds_json =
        excluded.kinds_json, max_changes = excluded.max_changes, paused_reason = NULL, updated_at = excluded.updated_at`
    )
      .bind(
        ownerEmail,
        context.siteHost,
        resolved?.connection?.id || null,
        enabled ? 1 : 0,
        body.publish === false ? 0 : 1,
        JSON.stringify(cleanKinds(body.kinds)),
        maxChanges,
        now,
        now
      )
      .run();
  }
  const included = await hasSubscriptionPlan(env, ownerEmail, context.access);
  return jsonNoStore({
    ok: true,
    included,
    ...(included ? {} : { planMessage: PLAN_MESSAGE }),
    siteHost: context.siteHost,
    kinds: Object.entries(AUTOPILOT_KINDS).map(([id, kind]) => ({ id, label: kind.label })),
    settings: publicSettings(await settingsFor(env, ownerEmail, context.siteHost)),
    runs: await runsFor(env, ownerEmail, context.siteHost)
  });
}

async function latestReport(env, ownerEmail, siteHost, after) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, report_json, owner_email, target_host, created_at FROM audit_reports WHERE owner_email = ? AND
      target_host IN (?, ?) AND created_at > ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, siteHost, `www.${siteHost}`, after || "")
    .first();
  if (!row) return null;
  const hydrated = await hydrateReportRow(env, row);
  const report = parseJson(hydrated?.report_json, null);
  return report ? { row: hydrated, report } : null;
}

async function recordRun(env, settings, reportId, status, counts, detail) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO autopilot_runs (id, owner_email, site_host, report_id, application_id, status, applied, kept,
      rolled_back, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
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
}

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
  const mark = async (paused = null) =>
    touch().bind(now, latest.row.created_at, paused, paused, now, settings.owner_email, settings.site_host).run();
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
      { error: String(error?.message || error).slice(0, 300) }
    );
    await mark();
    return { status: "failed" };
  }
  const { picks, skipped } = autopilotPicks(preview.rows, { kinds, maxChanges: settings.max_changes });
  if (!picks.length) {
    await recordRun(env, settings, context.reportId, "nothing", {}, { skipped: skipped.length });
    await mark();
    return { status: "nothing" };
  }
  const ops = picks.map(({ pageUrl, key, value, issueIds }) => ({ pageUrl, key, value, issueIds }));
  let applied;
  try {
    applied = await recordedApply(env, {
      ownerEmail: settings.owner_email,
      reportId: context.reportId,
      connection,
      adapter,
      ops,
      expectedBefore: expectedBeforeFor(picks),
      publish: Boolean(settings.publish)
    });
  } catch (error) {
    await recordRun(
      env,
      settings,
      context.reportId,
      "failed",
      {},
      { error: String(error?.message || error).slice(0, 300) }
    );
    await mark();
    return { status: "failed" };
  }
  const { result, applicationId } = applied;
  if (!result.ok || result.noop) {
    await recordRun(
      env,
      settings,
      context.reportId,
      result.noop ? "nothing" : "failed",
      { applicationId },
      {
        error: result.error || ""
      }
    );
    await mark();
    return { status: result.noop ? "nothing" : "failed" };
  }
  const changes = result.changes || [];
  const verify = await verifyLive(fetchLiveHtml, changes, { redirectTarget: siteRedirectTarget });
  const { kept, failed } = splitVerified(changes, verify);
  let rolledBack = 0;
  if (failed.length) {
    const undo = await rollbackFixes(adapter, connection, failed, { publish: Boolean(settings.publish) });
    rolledBack = undo.restored.length + undo.alreadyRestored.length;
    await setQueueStatus(
      env,
      context,
      [...undo.restored, ...undo.alreadyRestored].flatMap((change) => change.issueIds || []),
      "open"
    );
  }
  await finishApplication(env, applicationId, failed.length ? (kept.length ? "applied" : "rolled_back") : "applied", {
    result: { autopilot: true, kept: kept.length, rolledBack },
    changes: kept.length ? kept : changes,
    ...(failed.length && !kept.length ? { rolledBackAt: new Date().toISOString() } : {})
  });
  await env.WAITLIST_DB.prepare(`UPDATE fix_applications SET verify_json = ?, verified_at = ? WHERE id = ?`)
    .bind(JSON.stringify({ ...verify, checkedAt: now }), now, applicationId)
    .run();
  const counts = { applicationId, applied: changes.length, kept: kept.length, rolledBack };
  const detail = {
    kept: kept.map(({ pageUrl, key, before, after }) => ({ pageUrl, key, before, after })),
    rolledBack: failed.map(({ pageUrl, key, after }) => ({ pageUrl, key, after })),
    skipped: skipped.length
  };
  await recordRun(env, settings, context.reportId, failed.length ? "partly_kept" : "kept", counts, detail);
  const pause = shouldPause(counts)
    ? "More than half of last run's changes didn't show on the live site, so Autopilot paused. Check your cache or theme, then turn it on again."
    : null;
  await mark(pause);
  await sendAutopilotEmail(env, settings, { ...counts, detail, paused: pause, reportId: context.reportId });
  return { status: failed.length ? "partly_kept" : "kept", ...counts };
}

export async function runAutopilot(env, { limit = SITES_PER_TICK } = {}) {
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

const label = (key = "") => (key.startsWith("alt:") ? "image alt text" : key === "jsonLd" ? "structured data" : key);

export function buildAutopilotEmail(
  { site, applied, kept, rolledBack, detail, paused, reportUrl },
  { unsubscribeUrl }
) {
  const subject = rolledBack
    ? `Autopilot kept ${kept} of ${applied} fixes on ${site}`
    : `Autopilot fixed ${kept} thing${kept === 1 ? "" : "s"} on ${site}`;
  const summary = rolledBack
    ? `${rolledBack} change${rolledBack === 1 ? "" : "s"} didn't show on the live page, so Autopilot put the old value back.`
    : "Every change was checked on the live page.";
  const lines = (detail.kept || []).slice(0, 8).map((row) => `${label(row.key)} on ${row.pageUrl}`);
  const html = [
    `<p style="color:#0b0f0d;font-size:20px;font-weight:650;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:#0b0f0d;font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    lines.length
      ? `<ul style="color:#0b0f0d;font-size:14px;line-height:21px;margin:12px 0 0;padding-left:18px">${lines
          .map((line) => `<li>${escapeHtml(line)}</li>`)
          .join("")}</ul>`
      : "",
    paused ? `<p style="color:#b42318;font-size:14px;line-height:21px;margin:12px 0 0">${escapeHtml(paused)}</p>` : "",
    emailButton(reportUrl, "See every change"),
    `<p style="color:#6b6f6c;font-size:12px;line-height:18px;margin:16px 0 0">You get this because Autopilot is on for ${escapeHtml(site)}. Any change can be undone from the report. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6f6c;text-decoration:underline">Stop audit emails</a>.</p>`
  ].join("");
  const text = [
    subject,
    "",
    summary,
    "",
    ...lines.map((line) => `- ${line}`),
    ...(paused ? ["", paused] : []),
    "",
    `See every change: ${reportUrl}`,
    "",
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: "autopilot" };
}

async function sendAutopilotEmail(env, settings, run) {
  if (!env.EMAIL || !emailSender(env)) return "skipped";
  try {
    const preferences = await emailPreferencesFor(env, settings.owner_email);
    if (!preferences?.auditEmails) return "skipped";
    const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildAutopilotEmail(
      { site: settings.site_host, ...run, reportUrl: `${appOrigin}/beta/reports/${run.reportId}` },
      { unsubscribeUrl }
    );
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return "sent";
  } catch (error) {
    console.error("Autopilot email failed", error);
    return "failed";
  }
}
