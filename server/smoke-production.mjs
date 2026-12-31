import { pathToFileURL } from "node:url";
import { LANE_NAMES, laneStaleReason } from "../shared/cron-lanes.js";

import {
  CHECK_PAGE_MARKER,
  SYNTHETIC_STALE_MINUTES,
  checkDodoTestCheckout,
  checkHealth,
  checkMcp,
  checkPage,
  checkPublicCheck,
  checkAdminReachable,
  checkServedVersion,
  checkSignIn,
  fail,
  falseFields,
  readJson,
  skippedInMaintenance
} from "../shared/synthetic-checks.js";

export {
  CHECK_PAGE_MARKER,
  checkAdminReachable,
  checkDodoTestCheckout,
  checkHealth,
  checkMcp,
  checkPage,
  checkPublicCheck,
  checkServedVersion,
  checkSignIn,
  falseFields,
  skippedInMaintenance
};

/** @description The post-deploy smoke; any failure rolls back. The public page and MCP checks report skipped while maintenance mode answers 503 on purpose. */
/** @type {Array<[string, (options: any) => Promise<string>]>} */
export const DEPLOY_CHECKS = [
  ["health", checkHealth],
  ["check-page", skippedInMaintenance(checkPage)],
  ["mcp", skippedInMaintenance(checkMcp)],
  ["admin", checkAdminReachable]
];

/** @description How long merged work may wait before it is live. The outside watchdog fails its run (GitHub emails the owner) when the oldest unreleased commit on main is older than this, after one retry. */
export const LIVE_LAG_LIMIT_MINUTES = 15;

/** @description Fails when main holds commits that production doesn't serve yet and the oldest of them was merged more than LIVE_LAG_LIMIT_MINUTES ago. Production is the newest GitHub "production" deployment whose latest status is success: the CI deploy job marks one only after the smoke checks pass, and a rollback leaves it failed. */
export async function checkLiveLag({ fetcher, env = {}, now = new Date() }) {
  const api = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}`;
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" };
  const get = async (path, label) => {
    const response = await fetcher(`${api}${path}`, { headers });
    if (!response.ok) fail(`${label} answered HTTP ${response.status}`);
    return readJson(response, label);
  };
  const deployments = await get("/deployments?environment=production&per_page=100", "deployments");
  let live = null;
  for (const deployment of deployments) {
    const [latest] = await get(`/deployments/${deployment.id}/statuses?per_page=1`, "deployment statuses");
    if (latest?.state === "success") {
      live = deployment.sha;
      break;
    }
  }
  if (!live) fail("no successful production deployment among the last 100");
  const compare = await get(`/compare/${live}...main`, "compare");
  const waiting = compare.commits || [];
  if (!compare.ahead_by || !waiting.length) return `live is main (${live.slice(0, 7)})`;
  const oldest = waiting[0];
  const minutes = Math.floor((now.getTime() - Date.parse(oldest.commit.committer.date)) / 60_000);
  const summary = `${compare.ahead_by} commit(s) on main not live; oldest ${oldest.sha.slice(0, 7)} merged ${minutes} min ago; live ${live.slice(0, 7)}`;
  if (minutes > LIVE_LAG_LIMIT_MINUTES) fail(summary);
  return summary;
}

/** @description Outside watchdog, part 1: the site answers through the real edge (DNS, TLS, Cloudflare routing) with
 * a healthy /api/health. It reads only the public fields, so it needs no secret. */
export async function checkSiteAnswers({ base, fetcher }) {
  const response = await fetcher(`${base}/api/health`);
  const health = await readJson(response, "health");
  if (!response.ok || health.ok !== true) fail(`/api/health answered HTTP ${response.status} without ok`);
  return `version ${health.version}`;
}

/** @description Outside watchdog, part 2: the Worker's own 15-minute probes (worker/lib/synthetic-probes.js) recorded
 * a run within SYNTHETIC_STALE_MINUTES, read from the public GET /api/health/synthetic. The limit lives here in the
 * checker, so a broken Worker can't loosen it, and a missing run fails closed. This is how an outage the Worker can't
 * report itself (no cron, a crash in scheduled(), D1 down) still turns a run red. */
export async function checkSyntheticFreshness({ base, fetcher }) {
  const response = await fetcher(`${base}/api/health/synthetic`);
  const payload = await readJson(response, "synthetic health");
  if (!response.ok || payload.ok !== true) fail(`/api/health/synthetic answered HTTP ${response.status}`);
  const age = payload.lastRunMinutesAgo;
  if (typeof age !== "number") fail("the Worker has recorded no synthetic run");
  if (age > SYNTHETIC_STALE_MINUTES) {
    fail(`the Worker's last synthetic run was ${age} min ago (limit ${SYNTHETIC_STALE_MINUTES})`);
  }
  return `last in-process run ${age} min ago`;
}

/** @description Outside watchdog, part 3: the dead-man's switch for the cron. Fails when any lane hasn't started within
 * its interval plus grace, or hasn't finished a run within interval, budget and grace, or is missing. The limits live
 * here in the checker (shared/cron-lanes.js), not in the answer, so a broken Worker can't loosen them. */
export async function checkCronFreshness({ base, fetcher }) {
  const response = await fetcher(`${base}/api/health/cron`);
  const payload = await readJson(response, "cron health");
  if (!response.ok || payload.ok !== true) fail(`/api/health/cron answered HTTP ${response.status}`);
  const byLane = new Map((payload.lanes || []).map((age) => [age.lane, age]));
  const stale = LANE_NAMES.map((lane) =>
    laneStaleReason(byLane.get(lane) || { lane, startedMinutesAgo: null, finishedMinutesAgo: null })
  ).filter(Boolean);
  if (stale.length) fail(stale.join("; "));
  const oldest = Math.max(...LANE_NAMES.map((lane) => byLane.get(lane).startedMinutesAgo));
  return `${LANE_NAMES.length} lanes fresh, oldest start ${oldest} min ago`;
}

/** @description The checks for one mode. deploy: the post-deploy smoke (any failure rolls back). synthetic: the outside
 * watchdog only, because the 15-minute journeys run inside the Worker's own cron and alert from there; this run must
 * not depend on the Worker to report its own outage, so it checks the real edge, the freshness of those in-process
 * runs and of every cron lane, and live-lag (GitHub data, read with the workflow's own token). */
export function plannedChecks(mode, env = {}) {
  if (mode === "deploy") {
    return DEPLOY_CHECKS;
  }
  const checks = [
    ["site", checkSiteAnswers],
    ["check-page", checkPage],
    ["synthetic-freshness", checkSyntheticFreshness],
    ["cron-freshness", checkCronFreshness]
  ];
  if (env.GITHUB_TOKEN && env.GITHUB_REPOSITORY) checks.push(["live-lag", checkLiveLag]);
  return checks;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runChecks({
  base,
  mode,
  env = {},
  fetcher = fetch,
  attempts = 1,
  delayMs = 0,
  now = new Date()
}) {
  const results = [];
  for (const [name, check] of plannedChecks(mode, env)) {
    const started = Date.now();
    let outcome = { name, ok: false, detail: "" };
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        outcome = { name, ok: true, detail: String(await check({ base, fetcher, env, now })).slice(0, 300) };
        break;
      } catch (error) {
        outcome = { name, ok: false, detail: String(error?.message || error).slice(0, 300) };
        if (attempt < attempts) await pause(delayMs);
      }
    }
    results.push({ ...outcome, durationMs: Date.now() - started });
  }
  return results;
}

/** @param {{ base: string, env: Record<string, string>, fetcher?: typeof fetch, attempts?: number, delayMs?: number }} options */
export async function runRollbackCheck({ base, env, fetcher = fetch, attempts = 10, delayMs = 6000 }) {
  const started = Date.now();
  let outcome = { name: "rollback", ok: false, detail: "" };
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      outcome = { name: "rollback", ok: true, detail: await checkServedVersion({ base, fetcher, env }) };
      break;
    } catch (error) {
      outcome = { name: "rollback", ok: false, detail: String(error?.message || error).slice(0, 300) };
      if (attempt < attempts) await pause(delayMs);
    }
  }
  return [{ ...outcome, durationMs: Date.now() - started }];
}

/** @description Asks the Worker to send a test alert through the real alert path (push and admin email) and says what carried it. Fails when nothing did, or when the ops token is missing. */
export async function sendTestAlert({ base, env = {}, fetcher = fetch }) {
  if (!env.OPS_TOKEN) fail("SYNTHETIC_CHECK_TOKEN is unset, so the Worker can't be asked to send a test alert");
  const response = await fetcher(`${base}/api/ops/test-alert`, {
    method: "POST",
    headers: { "x-ops-token": env.OPS_TOKEN }
  });
  const result = await readJson(response, "test alert");
  const targets = (result.pushTargets || []).join(", ") || "none";
  const summary = `pushed to ${result.pushed || 0} of ${targets}; ${result.emailed ? "email sent" : `email skipped (${result.emailSkipped || "unknown"})`}`;
  if (!response.ok || result.ok !== true) fail(`no alert was delivered: ${summary}`);
  return summary;
}

async function main() {
  const mode = ["synthetic", "test-alert", "rollback"].includes(process.argv[2]) ? process.argv[2] : "deploy";
  const base = String(process.env.SMOKE_BASE_URL || "https://seofixkit.com").replace(/\/+$/, "");
  const env = {
    OPS_TOKEN: process.env.SYNTHETIC_CHECK_TOKEN || "",
    MCP_TOKEN: process.env.SMOKE_MCP_TOKEN || "",
    GITHUB_TOKEN: process.env.GITHUB_TOKEN || "",
    GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY || "",
    EXPECTED_SHA: process.env.SMOKE_EXPECTED_SHA || "",
    EXPECTED_VERSION_ID: process.env.SMOKE_EXPECTED_VERSION_ID || ""
  };
  if (mode === "test-alert") {
    console.log(`Test alert: ${await sendTestAlert({ base, env })}`);
    return;
  }
  if (mode === "rollback") {
    const [result] = await runRollbackCheck({ base, env });
    console.log(`${result.ok ? "ok  " : "FAIL"} rollback (${result.durationMs} ms) ${result.detail}`);
    if (!result.ok) process.exit(1);
    return;
  }
  const results = await runChecks({
    base,
    mode,
    env,
    attempts: mode === "deploy" ? 10 : 2,
    delayMs: mode === "deploy" ? 6000 : 30_000
  });
  for (const result of results) {
    console.log(`${result.ok ? "ok  " : "FAIL"} ${result.name} (${result.durationMs} ms) ${result.detail}`);
  }
  if (results.some((result) => !result.ok)) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
