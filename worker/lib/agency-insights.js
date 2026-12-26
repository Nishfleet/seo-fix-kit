import { implementationRate } from "../../shared/agency-kit.js";
import {
  PEER_MAX_ISSUES,
  PEER_WINDOW_DAYS,
  buildPeerAggregates,
  peerBenchmark,
  peerFields
} from "../../shared/peer-benchmark.js";
import { currentFingerprints, reportIssueFingerprints } from "../../shared/report-delta.js";
import { isServedErrorReport } from "../../shared/served-error.js";
import { aiTrafficForReport } from "./ai-traffic.js";
import { aiVisibilityForReport } from "./ai-visibility-report.js";
import { latestReviewThemes } from "./review-themes.js";
import { reportJsonForRow } from "./report-data.js";
import { hasAgencyWorkspace } from "./paid-features.js";
import { parseJson } from "./text.js";

/** @typedef {{ report_id: string, target_host: string, created_at: string, issue_keys_json: string | null }} ScoreHistoryRow */
/** @typedef {{ group_key: string, day: string, sites: number, scores_json: string, issues_json: string }} PeerRow A peer_benchmarks row */
/** @typedef {NonNullable<Parameters<typeof reportPeerSite>[0]>} PeerReport */

const HISTORY_PER_HOST = 12;
const BACKFILL_PER_CALL = 10;

async function backfillIssueKeys(/** @type {Env} */ env, /** @type {Record<string, unknown>[]} */ rows) {
  const missing = rows
    .filter(
      (row) =>
        row.issue_keys_json === null ||
        (row.issue_keys_json !== "null" && !currentFingerprints(parseJson(row.issue_keys_json, null)))
    )
    .slice(0, BACKFILL_PER_CALL);
  for (const row of missing) {
    const report = await env.WAITLIST_DB.prepare(`SELECT id, report_json FROM audit_reports WHERE id = ? LIMIT 1`)
      .bind(row.report_id)
      .first()
      .catch(() => null);
    const parsed = report ? parseJson(await reportJsonForRow(env, report).catch(() => ""), null) : null;
    const keys = parsed ? reportIssueFingerprints(parsed) : null;
    if (!keys && row.issue_keys_json !== null) continue;
    row.issue_keys_json = JSON.stringify(keys);
    await env.WAITLIST_DB.prepare(`UPDATE score_history SET issue_keys_json = ? WHERE report_id = ?`)
      .bind(row.issue_keys_json, row.report_id)
      .run()
      .catch(() => {});
  }
}

function historyOf(/** @type {ScoreHistoryRow[]} */ rows) {
  return rows
    .map((row) => ({ at: row.created_at, keys: currentFingerprints(parseJson(row.issue_keys_json, null)) }))
    .filter((row) => Array.isArray(row.keys));
}

export async function implementationByHost(
  /** @type {Env} */ env,
  /** @type {string} */ owner,
  /** @type {string[] | null} */ hosts = null
) {
  const result = await env.WAITLIST_DB.prepare(
    `SELECT report_id, target_host, created_at, issue_keys_json FROM (SELECT report_id, target_host, created_at,
      issue_keys_json, ROW_NUMBER() OVER (PARTITION BY target_host ORDER BY created_at DESC) AS rn FROM score_history
      WHERE owner_email = ? AND target_host <> '' AND served_error IS NULL) WHERE rn <= ?`
  )
    .bind(owner, HISTORY_PER_HOST)
    .all()
    .catch(() => ({ results: /** @type {ScoreHistoryRow[]} */ ([]) }));
  const wanted = hosts ? new Set(hosts) : null;
  const rows = /** @type {ScoreHistoryRow[]} */ (result.results).filter(
    (row) => !wanted || wanted.has(row.target_host)
  );
  await backfillIssueKeys(env, rows);
  /** @type {Map<string, ScoreHistoryRow[]>} */
  const byHost = new Map();
  for (const row of rows) {
    if (!byHost.has(row.target_host)) byHost.set(row.target_host, []);
    /** @type {ScoreHistoryRow[]} */ (byHost.get(row.target_host)).push(row);
  }
  const out = new Map();
  for (const [host, list] of byHost) out.set(host, implementationRate(historyOf(list)));
  return out;
}

export async function hostImplementation(
  /** @type {Env} */ env,
  /** @type {string} */ owner,
  /** @type {string} */ host
) {
  return (await implementationByHost(env, owner, [host])).get(host) || null;
}

export async function peerGroups(/** @type {Env} */ env, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const cached = await env.WAITLIST_DB.prepare(
    `SELECT group_key, day, sites, scores_json, issues_json FROM peer_benchmarks`
  )
    .all()
    .catch(() => ({ results: [] }));
  const toMap = (/** @type {PeerRow[]} */ rows) =>
    new Map(
      rows.map((row) => [
        row.group_key,
        {
          sites: Number(row.sites) || 0,
          day: row.day,
          scores: parseJson(row.scores_json, {}),
          issues: parseJson(row.issues_json, {})
        }
      ])
    );
  if (cached.results.length && cached.results.every((row) => row.day === day))
    return toMap(/** @type {PeerRow[]} */ (cached.results));
  const since = new Date(now.getTime() - PEER_WINDOW_DAYS * 86_400_000).toISOString();
  const latest = `SELECT MAX(id) AS id FROM score_history WHERE created_at > ? AND target_host <> '' AND served_error IS
    NULL GROUP BY target_host`;
  const [scores, issues] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT h.audit_template AS template, h.platform AS platform, h.score AS score, COUNT(*) AS n FROM score_history h
        JOIN (${latest}) l ON l.id = h.id GROUP BY h.audit_template, h.platform, h.score LIMIT 20000`
    )
      .bind(since)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT h.audit_template AS template, h.platform AS platform, MIN(h.total_findings, ?) AS issues, COUNT(*) AS n
        FROM score_history h JOIN (${latest}) l ON l.id = h.id GROUP BY h.audit_template, h.platform,
        MIN(h.total_findings, ?) LIMIT 50000`
    )
      .bind(PEER_MAX_ISSUES, since, PEER_MAX_ISSUES)
      .all()
  ]);
  const groups = buildPeerAggregates(
    scores.results.map((row) => ({ ...row, template: row.template || "", platform: row.platform || "" })),
    issues.results.map((row) => ({ ...row, template: row.template || "", platform: row.platform || "" }))
  );
  if (!groups.has("all")) groups.set("all", { sites: 0, scores: {}, issues: {} });
  const stamp = now.toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM peer_benchmarks`),
    ...[...groups].map(([key, entry]) =>
      env.WAITLIST_DB.prepare(
        `INSERT OR REPLACE INTO peer_benchmarks (group_key, day, sites, scores_json, issues_json, updated_at) VALUES (?,
          ?, ?, ?, ?, ?)`
      ).bind(key, day, entry.sites, JSON.stringify(entry.scores), JSON.stringify(entry.issues), stamp)
    )
  ]);
  for (const entry of groups.values()) /** @type {{ day?: string }} */ (entry).day = day;
  return groups;
}

/** @param {{ findings?: { severity?: string }[], score?: number, summary?: { totalFindings?: number } } & Parameters<typeof peerFields>[0]} [report] */
export function reportPeerSite(report = {}) {
  const findings = (Array.isArray(report.findings) ? report.findings : []).filter(
    (/** @type {{ severity?: string }} */ finding) => finding?.severity && finding.severity !== "good"
  );
  return {
    ...peerFields(report),
    score: Number(report.score) || 0,
    issues: Number(report.summary?.totalFindings ?? findings.length) || 0
  };
}

export async function reportPeerBenchmark(/** @type {Env} */ env, /** @type {PeerReport} */ report, now = new Date()) {
  if (isServedErrorReport(report)) return null;
  try {
    return peerBenchmark(reportPeerSite(report), await peerGroups(env, now));
  } catch (error) {
    console.error("peer benchmark", error);
    return null;
  }
}

export async function reportInsights(
  /** @type {Env} */ env,
  /** @type {string} */ owner,
  /** @type {PeerReport & { url?: string }} */ report
) {
  const host = URL.canParse(report?.url || "")
    ? new URL(/** @type {string} */ (report.url)).hostname.toLowerCase()
    : "";
  const [aiVisibility, reviewThemes, aiTraffic] = await Promise.all([
    aiVisibilityForReport(env, owner, host),
    owner && host ? latestReviewThemes(env, owner, host) : null,
    aiTrafficForReport(env, owner, host, report)
  ]);
  if (!(await hasAgencyWorkspace(env, owner)))
    return { implementation: null, peerBenchmark: null, aiVisibility, reviewThemes, aiTraffic };
  const [implementation, peer] = await Promise.all([
    owner && host ? hostImplementation(env, owner, host).catch(() => null) : null,
    reportPeerBenchmark(env, report)
  ]);
  return { implementation, peerBenchmark: peer, aiVisibility, reviewThemes, aiTraffic };
}
