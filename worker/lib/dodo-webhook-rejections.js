/** @typedef {{ WAITLIST_DB?: D1Database }} RejectionEnv
 */

/** @typedef {"secret_missing" | "missing_headers" | "stale_timestamp" | "bad_signature"} DodoWebhookRejectionReason
 */

const HOUR_MS = 60 * 60 * 1000;
const TOLERANCE_SECONDS = 5 * 60;

export const REJECTED_WEBHOOK_ALERT_PER_HOUR = 3;

/** @param {number} ms
 * @returns {string}
 */
const hourKey = (ms) => new Date(ms).toISOString().slice(0, 13);

/** @param {unknown} value
 * @returns {string}
 */
const safeWebhookId = (value) =>
  String(value || "")
    .replace(/[^\w:.-]/g, "")
    .slice(0, 120);

/** @param {{ webhookId?: string, webhookTimestamp?: string, webhookSignature?: string }} headers
 * @param {number} [now]
 * @returns {DodoWebhookRejectionReason}
 */
export function dodoWebhookRejectionReason({ webhookId, webhookTimestamp, webhookSignature }, now = Date.now()) {
  if (!webhookId || !webhookTimestamp || !webhookSignature) return "missing_headers";
  const sentAt = Number(webhookTimestamp);
  if (!Number.isFinite(sentAt) || Math.abs(now / 1000 - sentAt) > TOLERANCE_SECONDS) return "stale_timestamp";
  return "bad_signature";
}

/** @param {RejectionEnv} env
 * @param {{ reason: DodoWebhookRejectionReason, webhookId?: string, webhookTimestamp?: string, bodyBytes?: number }} rejection
 * @param {number} [now]
 * @returns {Promise<void>}
 */
export async function recordRejectedDodoWebhook(
  env,
  { reason, webhookId = "", webhookTimestamp = "", bodyBytes = 0 },
  now = Date.now()
) {
  const sentAt = Number(webhookTimestamp);
  console.warn("Dodo webhook rejected", {
    reason,
    webhookId: safeWebhookId(webhookId),
    skewSeconds: Number.isFinite(sentAt) && webhookTimestamp ? Math.round(now / 1000 - sentAt) : null,
    bodyBytes
  });
  if (!env.WAITLIST_DB) return;
  const at = new Date(now).toISOString();
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO dodo_webhook_rejections (hour, reason, count, first_at, last_at, last_webhook_id)
       VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(hour, reason) DO UPDATE SET count = count + 1, last_at = excluded.last_at,
         last_webhook_id = excluded.last_webhook_id`
    )
      .bind(hourKey(now), reason, at, at, safeWebhookId(webhookId))
      .run();
  } catch (error) {
    console.error("Dodo webhook rejection count failed", error);
  }
}

/** @param {RejectionEnv} env
 * @param {number} windowHours
 * @param {number} [now]
 * @returns {Promise<{ total: number, byReason: Record<string, number> }>}
 */
export async function rejectedDodoWebhooks(env, windowHours, now = Date.now()) {
  if (!env.WAITLIST_DB) return { total: 0, byReason: {} };
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT reason, SUM(count) AS count FROM dodo_webhook_rejections WHERE last_at >= ? GROUP BY reason ORDER BY reason`
  )
    .bind(new Date(now - windowHours * HOUR_MS).toISOString())
    .all();
  /** @type {Record<string, number>} */
  const byReason = {};
  for (const row of /** @type {{ reason: string, count: number }[]} */ (results)) {
    byReason[row.reason] = Number(row.count) || 0;
  }
  return { total: Object.values(byReason).reduce((sum, count) => sum + count, 0), byReason };
}
