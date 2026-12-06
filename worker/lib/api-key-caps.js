export const API_KEY_MONTHLY_LIMIT_MAX = 10_000_000;

export const apiKeyMonth = (now = new Date()) => now.toISOString().slice(0, 7);
export const apiKeyUsageBucket = (tokenId, month = apiKeyMonth()) => `api-key:${tokenId}:${month}`;

export function apiKeyMonthResetAt(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export const apiKeyMonthlyLimit = (value) => {
  const limit = Math.floor(Number(value || 0));
  return limit > 0 ? limit : 0;
};

export const apiRateLimits = new WeakMap();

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
    if (!limit) return { ok: true, limit: null, used: null, resetAt };
    return {
      ok: false,
      limit,
      used: limit,
      resetAt,
      error: `This API key has used its ${limit.toLocaleString("en-US")} API units for this month. An admin can raise its monthly cap under Alerts & API, or wait until ${resetAt.toISOString().slice(0, 10)}.`
    };
  }
  return { ok: true, limit: limit || null, used, resetAt };
}

export function rateLimitHeaders({ limit, used, resetAt }, now = new Date()) {
  if (!limit) return {};
  const reset = Math.max(0, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));
  return {
    "ratelimit-limit": String(limit),
    "ratelimit-remaining": String(Math.max(0, limit - (used ?? limit))),
    "ratelimit-reset": String(reset)
  };
}

export async function apiKeyUsage(env, tokenIds, now = new Date()) {
  const ids = tokenIds.filter(Boolean);
  if (!ids.length) return {};
  const month = apiKeyMonth(now);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT bucket, count FROM audit_usage WHERE bucket IN (${ids.map(() => "?").join(", ")})`
  )
    .bind(...ids.map((id) => apiKeyUsageBucket(id, month)))
    .all();
  const used = Object.fromEntries((rows.results || []).map((row) => [String(row.bucket), Number(row.count || 0)]));
  return Object.fromEntries(ids.map((id) => [id, used[apiKeyUsageBucket(id, month)] || 0]));
}
