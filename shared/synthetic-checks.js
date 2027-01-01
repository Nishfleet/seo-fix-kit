/** @description The production synthetic checks, shared by the Worker's own 15-minute probes
 * (worker/lib/synthetic-probes.js, run in-process from the cron) and the outside smoke script
 * (server/smoke-production.mjs). Each check takes a fetcher, so the same code runs over the network or
 * against the Worker's fetch handler. */

import { forCount } from "./for-count.js";

export const CHECK_PAGE_MARKER = "Check any page the way a browser sees it.";
const MCP_ACCEPT = "application/json, text/event-stream";

/** @typedef {{ base: string, fetcher: typeof fetch, env?: Record<string, string | undefined> }} CheckOptions */

/** @param {string} message @returns {never} */
export function fail(message) {
  throw new Error(message);
}

/** @param {Response} response @param {string} label @returns {Promise<any>} */
export async function readJson(response, label) {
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

/** @param {any} object @param {string[]} keys @returns {string[]} */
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

/** @param {CheckOptions} options */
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

/** @param {string} base @param {typeof fetch} fetcher @param {string} token @param {string} method @param {number} id
 * @returns {Promise<any>}
 */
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

/** @param {CheckOptions} options */
export async function checkMcp({ base, fetcher, env = {} }) {
  const token = String(env.MCP_TOKEN || "").trim();
  if (token) {
    const init = await mcpCall(base, fetcher, token, "initialize", 1);
    if (!init.serverInfo?.name) fail("/mcp initialize has no serverInfo");
    const listed = await mcpCall(base, fetcher, token, "tools/list", 2);
    if (!listed.tools?.length) fail("/mcp tools/list is empty");
    return `initialize + ${listed.tools.length} ${forCount(listed.tools.length, "tool", "tools")}`;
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
  return `auth challenge + ${card.tools.length} ${forCount(card.tools.length, "tool", "tools")}`;
}

/** @param {CheckOptions} options */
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

/** @param {CheckOptions} options */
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

/** @param {CheckOptions} options */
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

/** @description The checks the Worker runs on itself every 15 minutes from its monitoring cron lane, calling its own
 * fetch handler in-process, so they need no ops token: the free page check, MCP, an hourly sign-in link when a canary
 * address is set, and a Dodo test-mode checkout when its test key and product are set.
 * @param {Record<string, string | undefined>} env check settings: CANARY_EMAIL, DODO_TEST_API_KEY, DODO_TEST_PRODUCT_ID
 * @param {Date} [now]
 * @returns {Array<[string, (options: any) => Promise<string>]>}
 */
export function inProcessChecks(env = {}, now = new Date()) {
  /** @type {Array<[string, (options: any) => Promise<string>]>} */
  const checks = [
    ["public-check", checkPublicCheck],
    ["mcp", checkMcp]
  ];
  if (env.CANARY_EMAIL && now.getUTCMinutes() < 15) checks.push(["sign-in", checkSignIn]);
  if (env.DODO_TEST_API_KEY && env.DODO_TEST_PRODUCT_ID) checks.push(["dodo-checkout", checkDodoTestCheckout]);
  return checks;
}

/** @description Every check name the in-process probes can record, for reading their freshness. */
export const IN_PROCESS_CHECK_NAMES = Object.freeze(["public-check", "mcp", "sign-in", "dodo-checkout"]);

/** @description Oldest acceptable in-process synthetic run, in minutes, for the outside watchdog: the probes run every
 * 15 minutes, plus 30 minutes' grace (two missed ticks), so one late trigger never fails the watchdog. */
export const SYNTHETIC_STALE_MINUTES = 45;
