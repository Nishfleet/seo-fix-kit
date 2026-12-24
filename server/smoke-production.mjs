import { pathToFileURL } from "node:url";
import { LANE_NAMES, laneStaleReason } from "../shared/cron-lanes.js";

export const CHECK_PAGE_MARKER = "Check any page the way a browser sees it.";
const MCP_ACCEPT = "application/json, text/event-stream";

function fail(message) {
  throw new Error(message);
}

async function readJson(response, label) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    if (data) return JSON.parse(data);
    return fail(`${label}: answer is not JSON (HTTP ${response.status})`);
  }
}

export function falseFields(object, keys) {
  return keys.filter((key) => object?.[key] !== true);
}

/** @param {{ base: string, fetcher: typeof fetch, env?: Record<string, string> }} options */
export async function checkHealth({ base, fetcher, env = {} }) {
  const health = await readJson(await fetcher(`${base}/api/health`), "health");
  const off = falseFields(health, ["ok", "browserRun", "waitlistDb", "emailNotifications"]);
  if (off.length) fail(`/api/health has ${off.join(", ")} not true`);
  const servedSha = String(health.build?.sha || "unknown");
  const expectedSha = String(env.EXPECTED_SHA || "").trim();
  if (expectedSha && servedSha !== expectedSha) {
    fail(`/api/health serves build ${servedSha.slice(0, 12)}, not the deployed ${expectedSha.slice(0, 12)}`);
  }
  const deep = await readJson(await fetcher(`${base}/api/deep-health`), "deep-health");
  const bindings = falseFields(deep.bindings, Object.keys(deep.bindings || {}));
  const billing = falseFields(deep.billing, ["checkoutReady", "webhookReady", "webhookSelfTest"]);
  if (deep.ok !== true || bindings.length || billing.length || deep.schema?.criticalOk !== true) {
    fail(
      `/api/deep-health not ready: ${[...bindings, ...billing, deep.schema?.criticalOk === true ? "" : "schema"].filter(Boolean).join(", ") || deep.status}`
    );
  }
  return `version ${health.version}, build ${servedSha.slice(0, 12)}`;
}

/** @param {{ base: string, fetcher: typeof fetch, env?: Record<string, string> }} options */
export async function checkServedVersion({ base, fetcher, env = {} }) {
  const expected = String(env.EXPECTED_VERSION_ID || "").trim();
  if (!expected) fail("no Worker version id to compare with (SMOKE_EXPECTED_VERSION_ID is empty)");
  const health = await readJson(await fetcher(`${base}/api/health`), "health");
  const served = String(health.build?.versionId || "");
  if (served !== expected) fail(`/api/health serves Worker version ${served || "unknown"}, not ${expected}`);
  return `Worker version ${served} (build ${String(health.build?.sha || "unknown").slice(0, 12)}) is serving`;
}

export async function checkPage({ base, fetcher }) {
  const response = await fetcher(`${base}/check`);
  const html = await response.text();
  if (response.status !== 200) fail(`/check answered HTTP ${response.status}`);
  if (!html.includes(CHECK_PAGE_MARKER)) fail("/check HTML is missing its heading");
  return "heading present";
}

/** @param {{ base: string, fetcher: typeof fetch }} options */
export async function checkAdminReachable({ base, fetcher }) {
  const response = await fetcher(`${base}/admin/summary`);
  if (response.status !== 401 && response.status !== 429) {
    fail(`/admin/summary without a token answered HTTP ${response.status} instead of 401`);
  }
  return `refuses a request without a token (HTTP ${response.status})`;
}

/** @param {(options: any) => Promise<string>} check */
export function skippedInMaintenance(check) {
  return async (/** @type {any} */ options) => {
    const health = await readJson(await options.fetcher(`${options.base}/api/health`), "health");
    if (health.maintenance === true) return "skipped: maintenance mode is on, so this answers 503 on purpose";
    return check(options);
  };
}

/** @type {Array<[string, (options: any) => Promise<string>]>} */
export const DEPLOY_CHECKS = [
  ["health", checkHealth],
  ["check-page", skippedInMaintenance(checkPage)],
  ["mcp", skippedInMaintenance(checkMcp)],
  ["admin", checkAdminReachable]
];

async function mcpCall(base, fetcher, token, method, id) {
  const response = await fetcher(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: MCP_ACCEPT, authorization: `Bearer ${token}` },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params:
        method === "initialize"
          ? { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "seofixkit-smoke", version: "1" } }
          : {}
    })
  });
  if (!response.ok) fail(`/mcp ${method} answered HTTP ${response.status}`);
  const payload = await readJson(response, `mcp ${method}`);
  if (payload.error || !payload.result) fail(`/mcp ${method} returned an error`);
  return payload.result;
}

export async function checkMcp({ base, fetcher, env = {} }) {
  const token = String(env.MCP_TOKEN || "").trim();
  if (token) {
    const init = await mcpCall(base, fetcher, token, "initialize", 1);
    if (!init.serverInfo?.name) fail("/mcp initialize has no serverInfo");
    const listed = await mcpCall(base, fetcher, token, "tools/list", 2);
    if (!listed.tools?.length) fail("/mcp tools/list is empty");
    return `initialize + ${listed.tools.length} tools`;
  }
  const anonymous = await fetcher(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: MCP_ACCEPT },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
  });
  if (anonymous.status !== 401 || !/^Bearer /i.test(anonymous.headers.get("www-authenticate") || "")) {
    fail(`/mcp without a token answered HTTP ${anonymous.status} instead of a Bearer challenge`);
  }
  const card = await readJson(await fetcher(`${base}/.well-known/mcp/server-card.json`), "mcp server card");
  if (!card.tools?.length) fail("MCP server card lists no tools");
  return `auth challenge + ${card.tools.length} tools`;
}

export async function checkPublicCheck({ base, fetcher, env = {} }) {
  const response = await fetcher(`${base}/api/public-check`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-ops-token": String(env.OPS_TOKEN || "") },
    body: JSON.stringify({ url: `${base}/fixture/rendered-page` })
  });
  const payload = await readJson(response, "public-check");
  if (!response.ok || payload.ok !== true || typeof payload.score !== "number") {
    fail(`public check answered HTTP ${response.status}: ${String(payload.error || "no score").slice(0, 120)}`);
  }
  return `score ${payload.score}`;
}

export async function checkSignIn({ base, fetcher, env = {} }) {
  const response = await fetcher(`${base}/api/access/request`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: env.CANARY_EMAIL, returnTo: "/beta" })
  });
  const payload = await readJson(response, "sign-in");
  if (!response.ok || payload.status !== "sent") {
    fail(`sign-in link answered HTTP ${response.status}: ${String(payload.error || payload.status).slice(0, 120)}`);
  }
  return "link sent";
}

export async function checkDodoTestCheckout({ base, fetcher, env = {} }) {
  const response = await fetcher("https://test.dodopayments.com/checkouts", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.DODO_TEST_API_KEY}` },
    body: JSON.stringify({
      product_cart: [{ product_id: env.DODO_TEST_PRODUCT_ID, quantity: 1 }],
      return_url: `${base}/beta/billing`,
      metadata: { synthetic: "true" }
    })
  });
  const payload = await readJson(response, "dodo checkout");
  if (!response.ok || !payload.checkout_url) fail(`Dodo test checkout answered HTTP ${response.status}`);
  return "session created";
}

/** @description How long merged work may wait before it is live: one synthetic sample over this fails, and two in a row (15 minutes apart) alert, so work unreleased for about 30 minutes raises the alarm. */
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
  const deployments = await get("/deployments?environment=production&per_page=20", "deployments");
  let live = null;
  for (const deployment of deployments) {
    const [latest] = await get(`/deployments/${deployment.id}/statuses?per_page=1`, "deployment statuses");
    if (latest?.state === "success") {
      live = deployment.sha;
      break;
    }
  }
  if (!live) fail("no successful production deployment among the last 20");
  const compare = await get(`/compare/${live}...main`, "compare");
  const waiting = compare.commits || [];
  if (!compare.ahead_by || !waiting.length) return `live is main (${live.slice(0, 7)})`;
  const oldest = waiting[0];
  const minutes = Math.floor((now.getTime() - Date.parse(oldest.commit.committer.date)) / 60_000);
  const summary = `${compare.ahead_by} commit(s) on main not live; oldest ${oldest.sha.slice(0, 7)} merged ${minutes} min ago; live ${live.slice(0, 7)}`;
  if (minutes > LIVE_LAG_LIMIT_MINUTES) fail(summary);
  return summary;
}

/** @description The external dead-man's switch for the cron: fails when any lane hasn't started within its interval plus grace, or hasn't finished a run within interval, budget and grace, or is missing. The limits live here in the checker (shared/cron-lanes.js), not in the answer, so a broken Worker can't loosen them. */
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

export function plannedChecks(mode, env = {}, now = new Date()) {
  const checks = [];
  if (mode === "deploy") {
    checks.push(...DEPLOY_CHECKS);
    return checks;
  }
  checks.push(["cron-freshness", checkCronFreshness]);
  if (env.OPS_TOKEN) checks.push(["public-check", checkPublicCheck]);
  checks.push(["mcp", checkMcp]);
  if (env.CANARY_EMAIL && (env.FORCE_ALL === "true" || now.getUTCMinutes() < 15)) {
    checks.push(["sign-in", checkSignIn]);
  }
  if (env.DODO_TEST_API_KEY && env.DODO_TEST_PRODUCT_ID) checks.push(["dodo-checkout", checkDodoTestCheckout]);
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
  for (const [name, check] of plannedChecks(mode, env, now)) {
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

export async function reportResults({ base, env, results, fetcher = fetch }) {
  if (!env.OPS_TOKEN) return false;
  const response = await fetcher(`${base}/api/ops/report`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-ops-token": env.OPS_TOKEN },
    body: JSON.stringify({ checks: results })
  });
  return response.ok;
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

/** @description Whether a synthetic run must fail: a check that fails again on a second try, or results the Worker
 * was given a token for but refused. Recording happens first, so the SLO keeps the first result, and the GitHub job
 * goes red (and GitHub emails the owner) even when the Worker, or its cron, can't raise the alert itself.
 * @param {{ base: string, env: Record<string, string>, results: Array<{ name: string, ok: boolean }>, reported: boolean, fetcher?: typeof fetch, delayMs?: number, now?: Date }} options
 * @returns {Promise<string[]>}
 */
export async function syntheticFailures({
  base,
  env,
  results,
  reported,
  fetcher = fetch,
  delayMs = 0,
  now = new Date()
}) {
  const problems = [];
  if (env.OPS_TOKEN && !reported) problems.push("the Worker refused the results (POST /api/ops/report)");
  const failed = new Set(results.filter((result) => !result.ok).map((result) => result.name));
  if (!failed.size) return problems;
  await pause(delayMs);
  for (const [name, check] of plannedChecks("synthetic", env, now).filter(([planned]) => failed.has(planned))) {
    try {
      await check({ base, fetcher, env, now });
    } catch (error) {
      problems.push(`${name} failed twice: ${String(error?.message || error).slice(0, 300)}`);
    }
  }
  return problems;
}

async function main() {
  const mode = ["synthetic", "test-alert", "rollback"].includes(process.argv[2]) ? process.argv[2] : "deploy";
  const base = String(process.env.SMOKE_BASE_URL || "https://seofixkit.com").replace(/\/+$/, "");
  const env = {
    OPS_TOKEN: process.env.SYNTHETIC_CHECK_TOKEN || "",
    MCP_TOKEN: process.env.SMOKE_MCP_TOKEN || "",
    CANARY_EMAIL: process.env.SYNTHETIC_CANARY_EMAIL || "",
    DODO_TEST_API_KEY: process.env.DODO_SYNTHETIC_TEST_API_KEY || "",
    DODO_TEST_PRODUCT_ID: process.env.DODO_SYNTHETIC_TEST_PRODUCT_ID || "",
    FORCE_ALL: process.env.SYNTHETIC_FORCE_ALL || "",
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
    attempts: mode === "deploy" ? 10 : 1,
    delayMs: 6000
  });
  for (const result of results) {
    console.log(`${result.ok ? "ok  " : "FAIL"} ${result.name} (${result.durationMs} ms) ${result.detail}`);
  }
  if (mode === "synthetic") {
    const reported = await reportResults({ base, env, results }).catch(() => false);
    console.log(
      reported
        ? "Results recorded. The Worker alerts after two failures in a row."
        : "Results not recorded (SYNTHETIC_CHECK_TOKEN unset or refused)."
    );
    const problems = await syntheticFailures({ base, env, results, reported, delayMs: 30_000 });
    for (const problem of problems) console.log(`FAIL ${problem}`);
    if (problems.length) process.exit(1);
    return;
  }
  if (results.some((result) => !result.ok)) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
