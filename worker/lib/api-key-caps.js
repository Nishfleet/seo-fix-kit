export const API_KEY_MONTHLY_LIMIT_MAX = 10_000_000;

export const apiKeyMonth = (now = new Date()) => now.toISOString().slice(0, 7);
/** @param {string} tokenId @param {string} [month] */
export const apiKeyUsageBucket = (tokenId, month = apiKeyMonth()) => `api-key:${tokenId}:${month}`;

export function apiKeyMonthResetAt(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** @param {unknown} value */
export const apiKeyMonthlyLimit = (value) => {
  const limit = Math.floor(Number(value || 0));
  return limit > 0 ? limit : 0;
};

export const apiRateLimits = new WeakMap();

/** @description Requests the MCP server makes to /v1 on behalf of one tool call. The outer /mcp request was already counted against the per-minute limit, so these are not counted again. A header can't add a request here. */
export const mcpInnerRequests = new WeakSet();

export const API_KEY_PER_MINUTE_DEFAULT = 300;

/** @param {{ API_KEY_PER_MINUTE?: string | number }} [env] */
export const apiKeyPerMinute = (env) => {
  const value = Math.floor(Number(env?.API_KEY_PER_MINUTE));
  return value > 0 ? value : API_KEY_PER_MINUTE_DEFAULT;
};

/** @param {string} tokenId @param {Date} [now] */
export const apiKeyMinuteBucket = (tokenId, now = new Date()) =>
  `api-key-minute:${tokenId}:${now.toISOString().slice(0, 16)}`;

/** @param {any} env @param {{ id: string }} row @param {Date} [now] @returns {Promise<{ ok: true } | { ok: false, limit: number, retryAfter: number, error: string }>} */
export async function spendApiKeyMinute(env, row, now = new Date()) {
  const limit = apiKeyPerMinute(env);
  const minute = now.toISOString().slice(0, 16);
  const counted = await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(bucket) DO
      UPDATE SET count = audit_usage.count + 1, updated_at = excluded.updated_at WHERE audit_usage.count < ?
      RETURNING count`
  )
    .bind(apiKeyMinuteBucket(row.id, now), minute, now.toISOString(), limit)
    .first()
    .then(
      (/** @type {unknown} */ result) => ({ result }),
      () => null
    );
  if (!counted || counted.result) return { ok: true };
  const retryAfter = Math.max(1, 60 - now.getUTCSeconds());
  return {
    ok: false,
    limit,
    retryAfter,
    error: `This API key sent more than ${limit} requests in one minute. Wait ${retryAfter} seconds and try again, and space out requests from loops and agents.`
  };
}

/** @description Statuses that mean the request was refused for its input before any work was done, so its unit is given back. */
const REFUNDED_STATUSES = new Set([400, 404, 405, 413, 415, 422]);

/** @param {unknown} status */
export const unitRefundedFor = (status) => REFUNDED_STATUSES.has(Number(status));

/** @param {any} env @param {{ tokenId?: string, month?: string }} spent */
export async function refundApiKeyUnit(env, spent) {
  if (!spent?.tokenId || !spent.month) return;
  await env.WAITLIST_DB.prepare(`UPDATE audit_usage SET count = count - 1 WHERE bucket = ? AND count > 0`)
    .bind(apiKeyUsageBucket(spent.tokenId, spent.month))
    .run()
    .catch(() => {});
}

/** @param {any} env @param {{ id: string, monthly_limit?: unknown }} row @param {Date} [now] */
export async function spendApiKeyUnit(env, row, now = new Date()) {
  const limit = apiKeyMonthlyLimit(row?.monthly_limit);
  const resetAt = apiKeyMonthResetAt(now);
  const month = apiKeyMonth(now);
  const counted = await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(bucket) DO
      UPDATE SET count = audit_usage.count + 1, updated_at = excluded.updated_at WHERE audit_usage.count < ?
      RETURNING count`
  )
    .bind(apiKeyUsageBucket(row.id, month), month, now.toISOString(), limit || API_KEY_MONTHLY_LIMIT_MAX)
    .first()
    .catch(() => null);
  const used = Number(counted?.count);
  if (!Number.isFinite(used)) {
    if (!limit) return { ok: true, limit: null, used: null, resetAt, tokenId: row.id, month };
    return {
      ok: false,
      limit,
      used: limit,
      resetAt,
      error: `This API key has used its ${limit.toLocaleString("en-US")} API units for this month. An admin can raise its monthly cap under Alerts & API, or wait until ${resetAt.toISOString().slice(0, 10)}.`
    };
  }
  return { ok: true, limit: limit || null, used, resetAt, tokenId: row.id, month };
}

/** @param {{ limit: number | null, used?: number | null, resetAt: Date }} usage @param {Date} [now] @returns {Record<string, string>} */
export function rateLimitHeaders({ limit, used, resetAt }, now = new Date()) {
  if (!limit) return {};
  const reset = Math.max(0, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));
  return {
    "ratelimit-limit": String(limit),
    "ratelimit-remaining": String(Math.max(0, limit - (used ?? limit))),
    "ratelimit-reset": String(reset)
  };
}

/** @param {any} env @param {string[]} tokenIds @param {Date} [now] @returns {Promise<Record<string, number>>} */
export async function apiKeyUsage(env, tokenIds, now = new Date()) {
  const ids = tokenIds.filter(Boolean);
  if (!ids.length) return {};
  const month = apiKeyMonth(now);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT bucket, count FROM audit_usage WHERE bucket IN (${ids.map(() => "?").join(", ")})`
  )
    .bind(...ids.map((/** @type {string} */ id) => apiKeyUsageBucket(id, month)))
    .all();
  const used = Object.fromEntries(
    (rows.results || []).map((/** @type {Record<string, unknown>} */ row) => [
      String(row.bucket),
      Number(row.count || 0)
    ])
  );
  return Object.fromEntries(ids.map((/** @type {string} */ id) => [id, used[apiKeyUsageBucket(id, month)] || 0]));
}
