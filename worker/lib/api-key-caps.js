import { checkQuotaSet } from "./security.js";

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

export async function spendApiKeyUnit(env, row, now = new Date()) {
  const limit = apiKeyMonthlyLimit(row?.monthly_limit);
  if (!limit) return { ok: true };
  const resetAt = apiKeyMonthResetAt(now);
  const result = await checkQuotaSet(env, [
    {
      bucket: apiKeyUsageBucket(row.id, apiKeyMonth(now)),
      limit,
      windowStart: apiKeyMonth(now),
      resetAt,
      error: `This API key has used its ${limit.toLocaleString("en-US")} API units for this month. An admin can raise its monthly cap under Alerts & API, or wait until ${resetAt.toISOString().slice(0, 10)}.`
    }
  ]);
  return result.ok ? { ok: true } : { ok: false, error: result.error, resetAt: result.resetAt };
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
