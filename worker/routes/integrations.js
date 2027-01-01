import { clearConnectionBroken } from "../lib/connection-alerts.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { issuePatternKey } from "../../shared/fix-patterns.js";
import { deriveRepairQueueItems } from "../../shared/repair-queue.js";
import { csv } from "../../shared/text.js";
import {
  TRACKERS,
  TRACKER_PUSH_LIMIT,
  cleanTrackerConfig,
  trackerFollowUp,
  trackerLabel,
  trackerRequest,
  trackerResult
} from "../../shared/trackers.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { GitLabError, freshGitLabConfig, guardedGitLabFetcher } from "../lib/gitlab.js";
import { vendorConfigured } from "../lib/vendor-oauth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ignoreRulesFor } from "../lib/ignored-issues.js";
import { hasFullReportAccess } from "../lib/plan-access.js";
import { hydrateReportRow, ownerReportRow } from "../lib/report-data.js";
import { openJson, sealJson, secretBoxConfigured } from "../lib/secret-box.js";
import { randomToken, sha256Hex } from "../lib/security.js";
import { parseJson } from "../lib/text.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {{ issue_key: string, issue_id: string, provider: string, external_key: string, external_url: string, created_at: string }} TrackerRow A tracker row */

const FEED_PREFIX = "sfk_feed_";

/** @param {string} ownerEmail
 * @param {string} provider */
const sealContext = (ownerEmail, provider) => `tracker:${ownerEmail}:${provider}`;

/** @param {Request} request
 * @param {Env} env */
export async function listTrackers(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, label, created_at FROM tracker_connections WHERE owner_email = ? ORDER BY provider`
  )
    .bind(access.ownerEmail)
    .all();
  return jsonNoStore({
    ok: true,
    available: secretBoxConfigured(env),
    gitlabSignIn: vendorConfigured(env, "gitlab"),
    providers: Object.fromEntries(Object.entries(TRACKERS).map(([id, spec]) => [id, spec])),
    trackers: (rows.results || []).map((row) => ({
      provider: row.provider,
      label: row.label,
      connectedAt: row.created_at
    }))
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function saveTracker(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!secretBoxConfigured(env)) return jsonNoStore({ error: "Issue tracker connections are switching on soon." }, 503);
  const body = await request.json().catch(() => ({}));
  const provider = String(body?.provider || "");
  const cleaned = cleanTrackerConfig(provider, body?.config);
  if (cleaned.error) return jsonNoStore({ error: cleaned.error, field: cleaned.field }, 400);
  const label = trackerLabel(provider, cleaned.config);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO tracker_connections (owner_email, provider, config_sealed, label, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(owner_email, provider) DO UPDATE SET config_sealed = excluded.config_sealed, label = excluded.label,
      created_at = excluded.created_at`
  )
    .bind(
      access.ownerEmail,
      provider,
      await sealJson(env, cleaned.config, sealContext(access.ownerEmail, provider)),
      label,
      new Date().toISOString()
    )
    .run();
  if (provider === "gitlab") await clearConnectionBroken(env, access.ownerEmail, "gitlab", "gitlab");
  return jsonNoStore({ ok: true, tracker: { provider, label } });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function deleteTracker(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const result = await env.WAITLIST_DB.prepare(`DELETE FROM tracker_connections WHERE owner_email = ? AND provider = ?`)
    .bind(access.ownerEmail, String(params.provider || ""))
    .run();
  return jsonNoStore({ ok: true, removed: result.meta?.changes || 0 });
}

/** @param {Request} request
 * @param {Env} env
 * @param {string} reportId */
async function loadReport(request, env, reportId) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, reportId, access);
  const report = row ? parseJson(row.report_json, null) : null;
  if (!row || !report || !row.target_host) return { response: json({ error: "Report not found." }, 404) };
  const ownerEmail = row.owner_email || access.ownerEmail;
  const host = row.target_host.toLowerCase();
  const visible = applyIgnoredIssues(report, await ignoreRulesFor(env, ownerEmail, host));
  return { access, row, ownerEmail, host, report: visible };
}

/** @param {{ title?: string, pageUrl?: string }} item */
const pushKey = (item) => `${issuePatternKey(item.title || "")}|${item.pageUrl || ""}`.slice(0, 500);

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function listTrackerPushes(request, env, params) {
  const loaded = await loadReport(request, env, params.id);
  if (loaded.response) return loaded.response;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, issue_key, external_key, external_url, created_at FROM tracker_pushes WHERE owner_email = ? AND
      target_host = ?`
  )
    .bind(loaded.ownerEmail, loaded.host)
    .all();
  const byKey = new Map((rows.results || []).map((row) => [row.issue_key, row]));
  const pushes = deriveRepairQueueItems(loaded.report)
    .filter((item) => byKey.has(pushKey(item)))
    .map((item) => {
      const row = /** @type {NonNullable<ReturnType<typeof byKey.get>>} filtered by has() */ (byKey.get(pushKey(item)));
      return { issueId: item.issueId, provider: row.provider, key: row.external_key, url: row.external_url };
    });
  return jsonNoStore({ ok: true, pushes });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {{ fetcher?: typeof safeFetch }} [options] */
export async function pushToTracker(request, env, params, options = {}) {
  const loaded = await loadReport(request, env, params.id);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  const provider = String(body?.provider || "");
  const connection = await env.WAITLIST_DB.prepare(
    `SELECT config_sealed FROM tracker_connections WHERE owner_email = ? AND provider = ? LIMIT 1`
  )
    .bind(loaded.access.ownerEmail, provider)
    .first();
  if (!connection) return jsonNoStore({ error: "Connect that issue tracker first." }, 400);
  let config;
  try {
    config = await openJson(env, connection.config_sealed, sealContext(loaded.access.ownerEmail, provider));
  } catch {
    return jsonNoStore({ error: "Reconnect that issue tracker. Its saved details can't be read." }, 400);
  }
  const wanted = new Set((Array.isArray(body?.issueIds) ? body.issueIds : []).map(String));
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT issue_key FROM tracker_pushes WHERE owner_email = ? AND target_host = ? AND provider = ?`
  )
    .bind(loaded.ownerEmail, loaded.host, provider)
    .all();
  const done = new Set((existing.results || []).map((row) => row.issue_key));
  const items = deriveRepairQueueItems(loaded.report)
    .filter((item) => (wanted.size ? wanted.has(item.issueId) : item.severity !== "notice"))
    .filter((item) => !done.has(pushKey(item)));
  const batch = items.slice(0, TRACKER_PUSH_LIMIT);
  const origin = env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin;
  const reportUrl = `${origin}/beta/reports/${encodeURIComponent(params.id)}`;
  let fetcher = options.fetcher || safeFetch;
  if (provider === "gitlab") {
    fetcher = /** @type {typeof safeFetch} */ (
      guardedGitLabFetcher(config.site, /** @type {Parameters<typeof guardedGitLabFetcher>[1]} */ (options))
    );
    try {
      config = await freshGitLabConfig(env, request, loaded.access.ownerEmail, config, options.fetcher);
    } catch (error) {
      if (!(error instanceof GitLabError)) console.error("GitLab sign-in refresh failed", error);
      return jsonNoStore({ error: error instanceof GitLabError ? error.message : "Reconnect GitLab." }, 400);
    }
  }
  const created = [];
  for (const item of batch) {
    const { url, init } = trackerRequest(provider, config, item, reportUrl);
    let result;
    try {
      const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(15_000) });
      result = trackerResult(provider, response.status, await response.json().catch(() => ({})), config);
    } catch (error) {
      result = {
        ok: false,
        error: String(/** @type {Error} */ (error)?.message || "The tracker didn’t answer.").slice(0, 200)
      };
    }
    if (!result.ok) return jsonNoStore({ ok: false, created, error: result.error }, created.length ? 207 : 502);
    const followUp = trackerFollowUp(provider, config, result, item, reportUrl);
    if (followUp)
      await fetcher(followUp.url, { ...followUp.init, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO tracker_pushes (owner_email, target_host, provider, issue_key, external_key, external_url,
        created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(loaded.ownerEmail, loaded.host, provider, pushKey(item), result.key, result.url, new Date().toISOString())
      .run();
    created.push({ issueId: item.issueId, key: result.key, url: result.url });
  }
  return jsonNoStore({ ok: true, created, remaining: items.length - batch.length, skipped: done.size });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function createReportFeed(request, env, params) {
  const loaded = await loadReport(request, env, params.id);
  if (loaded.response) return loaded.response;
  const token = `${FEED_PREFIX}${randomToken()}`;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_feeds (owner_email, target_host, token_hash, created_at) VALUES (?, ?, ?, ?) ON
      CONFLICT(owner_email, target_host) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at`
  )
    .bind(loaded.ownerEmail, loaded.host, await sha256Hex(token), new Date().toISOString())
    .run();
  const base = `${env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin}/api/feeds/${token}`;
  return jsonNoStore({ ok: true, issuesUrl: `${base}/issues.csv`, historyUrl: `${base}/history.csv` });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function revokeReportFeed(request, env, params) {
  const loaded = await loadReport(request, env, params.id);
  if (loaded.response) return loaded.response;
  await env.WAITLIST_DB.prepare(`DELETE FROM report_feeds WHERE owner_email = ? AND target_host = ?`)
    .bind(loaded.ownerEmail, loaded.host)
    .run();
  return jsonNoStore({ ok: true });
}

/** @param {string} text */
function csvResponse(text) {
  return new Response(text, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex"
    }
  });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function serveReportFeed(request, env, params) {
  const token = String(params.token || "");
  if (!token.startsWith(FEED_PREFIX)) return json({ error: "Feed not found." }, 404);
  const feed = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, target_host FROM report_feeds WHERE token_hash = ? LIMIT 1`
  )
    .bind(await sha256Hex(token))
    .first();
  if (!feed) return json({ error: "Feed not found. Copy a fresh link from your report." }, 404);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, score, summary_json, created_at FROM audit_reports WHERE owner_email = ? AND target_host =
      ? ORDER BY created_at DESC LIMIT 400`
  )
    .bind(feed.owner_email, /** @type {string | null} */ (feed.target_host))
    .all();
  const reports = rows.results || [];
  if (!reports.length) return json({ error: "No reports for this site yet." }, 404);
  if (
    !(await hasFullReportAccess(
      env,
      { ownerEmail: /** @type {string} */ (feed.owner_email) },
      /** @type {string} */ (/** @type {unknown} */ (reports[0].id))
    ))
  )
    return json({ error: "This feed needs an active plan." }, 402);
  if (params.view === "history.csv") {
    /** @type {unknown[][]} */
    const lines = [["date", "score", "critical", "warnings", "notices", "pages_scanned", "report_id"]];
    for (const row of [...reports].reverse()) {
      const summary = parseJson(row.summary_json, {});
      lines.push([
        String(row.created_at || "").slice(0, 10),
        row.score ?? "",
        summary.critical ?? "",
        summary.warnings ?? "",
        summary.notices ?? "",
        summary.pagesScanned ?? "",
        row.id
      ]);
    }
    return csvResponse(csv(lines));
  }
  if (params.view !== "issues.csv") return json({ error: "Feed not found." }, 404);
  const latest = await hydrateReportRow(env, { ...reports[0] });
  const report = applyIgnoredIssues(
    parseJson(latest.report_json, {}),
    await ignoreRulesFor(
      env,
      /** @type {string} a saved feed row */ (feed.owner_email),
      /** @type {string | null} */ (feed.target_host)
    )
  );
  /** @type {unknown[][]} */
  const lines = [["priority", "severity", "issue", "page", "fix", "status", "audited_at", "report_id"]];
  deriveRepairQueueItems(report).forEach((item, index) =>
    lines.push([
      index + 1,
      item.severity,
      item.title,
      item.pageUrl,
      item.fix,
      item.status,
      String(reports[0].created_at || "").slice(0, 10),
      reports[0].id
    ])
  );
  return csvResponse(csv(lines));
}
