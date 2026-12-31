import { normalizeEmail } from "./text.js";

export const EMAIL_EVENTS_QUEUE = "seofixkit-email-events";
export const RECIPIENT_SUPPRESSED = "E_RECIPIENT_SUPPRESSED";
export const BULK_QUOTA_RESERVED = "E_BULK_QUOTA_RESERVED";
export const DAILY_LIMIT_EXCEEDED = "E_DAILY_LIMIT_EXCEEDED";

export const BULK_EMAIL_TAGS = new Set([
  "launch-announcement",
  "win-back",
  "pro-upsell",
  "inactive-nudge",
  "roadmap-shipped",
  "blog"
]);

export const ALWAYS_ATTEMPT_TAGS = new Set([
  "access-link",
  "support-sign-in",
  "client-portal-login",
  "team-invite",
  "account-deleted",
  "email-change",
  "account-recovery",
  "billing-alert",
  "fix-pack-payment",
  "repair-sprint-payment",
  "fix-pack-delivery",
  "fix-pack-status",
  "plan-welcome",
  "plan-paused",
  "plan-cancelled",
  "cancel-confirmed",
  "trial-ending",
  "renewal-notice",
  "ops-alert",
  "ops-digest"
]);

const DEFAULT_BULK_DAILY_CAP = 150;
const RESERVED_SHARE = 0.4;
const SEND_LOG_DAYS = 30;

/** @param {unknown} tag @returns {string} */
const baseTag = (tag) => String(tag || "").split(":")[0];

/** @param {unknown} tag @returns {boolean} */
export const isBulkTag = (tag) => BULK_EMAIL_TAGS.has(baseTag(tag));

/** @param {unknown} email @returns {Promise<string>} */
export async function recipientHash(email) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizeEmail(email)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @description How each Cloudflare Email Service failure code is handled, the one list every sender reads.
 * "permanent": the message, sender or recipient is the problem, so it is never sent again.
 * "next-run": a quota that clears by a following scheduled run but never within seconds, so it is not retried now.
 * "now": the provider was busy or down, so the same send can be tried again straight away.
 * @type {Readonly<Record<string, "permanent" | "next-run" | "now">>}
 */
export const EMAIL_FAILURE_CLASS = Object.freeze({
  E_VALIDATION_ERROR: "permanent",
  E_FIELD_MISSING: "permanent",
  E_TOO_MANY_RECIPIENTS: "permanent",
  E_SENDER_NOT_VERIFIED: "permanent",
  E_SENDER_DOMAIN_NOT_AVAILABLE: "permanent",
  E_RECIPIENT_NOT_ALLOWED: "permanent",
  [RECIPIENT_SUPPRESSED]: "permanent",
  E_CONTENT_TOO_LARGE: "permanent",
  E_HEADER_NOT_ALLOWED: "permanent",
  E_HEADER_USE_API_FIELD: "permanent",
  E_HEADER_VALUE_INVALID: "permanent",
  E_HEADER_VALUE_TOO_LONG: "permanent",
  E_HEADER_NAME_INVALID: "permanent",
  E_HEADERS_TOO_LARGE: "permanent",
  E_HEADERS_TOO_MANY: "permanent",
  [DAILY_LIMIT_EXCEEDED]: "next-run",
  [BULK_QUOTA_RESERVED]: "next-run",
  E_RATE_LIMIT_EXCEEDED: "now",
  E_INTERNAL_SERVER_ERROR: "now",
  E_DELIVERY_FAILED: "now"
});

/** @description The E_ code of a failed send, read from its `code` or, failing that, from its message.
 * @param {unknown} error
 */
export function emailErrorCode(error) {
  const record = /** @type {{ code?: unknown, message?: unknown }} */ (error && typeof error === "object" ? error : {});
  const code = String(record.code || "");
  if (/^E_[A-Z_]+$/.test(code)) return code;
  return String(record.message || (typeof error === "string" ? error : "")).match(/\bE_[A-Z_]{3,}\b/)?.[0] || "";
}

/** @description Whether a failed send may be tried again, on this run or a following one. Unknown causes, such as a
 * network error, are retried, because a lost billing notice costs more than a few capped retries; a 4xx status other
 * than 408 or 429 is not.
 * @param {unknown} error
 */
export function sendFailureIsRetryable(error) {
  const code = emailErrorCode(error);
  if (Object.hasOwn(EMAIL_FAILURE_CLASS, code)) return EMAIL_FAILURE_CLASS[code] !== "permanent";
  const record = /** @type {{ status?: unknown, statusCode?: unknown }} */ (
    error && typeof error === "object" ? error : {}
  );
  const status = Number(record.status || record.statusCode || 0);
  if (status >= 400 && status < 500) return status === 408 || status === 429;
  return true;
}

/** @param {unknown} error
 * @returns {"retry" | "failed" | "unknown"} "unknown" when the provider may have accepted the message, so it must not be sent again */
export function sendOutcomeFor(error) {
  const code = emailErrorCode(error);
  if (code !== "E_INTERNAL_SERVER_ERROR" && Object.hasOwn(EMAIL_FAILURE_CLASS, code))
    return EMAIL_FAILURE_CLASS[code] === "permanent" ? "failed" : "retry";
  const record = /** @type {{ status?: unknown, statusCode?: unknown, providerCalled?: unknown }} */ (
    error && typeof error === "object" ? error : {}
  );
  const status = Number(record.status || record.statusCode || 0);
  if (status === 429) return "retry";
  if (status >= 400 && status < 500 && status !== 408) return "failed";
  return record.providerCalled ? "unknown" : "retry";
}

/** @description Whether to try the same send again straight away, inside one request or run. A "next-run" quota is
 * left for a following scheduled run.
 * @param {unknown} error
 */
export function canRetryNow(error) {
  const code = emailErrorCode(error);
  return (
    !(Object.hasOwn(EMAIL_FAILURE_CLASS, code) && EMAIL_FAILURE_CLASS[code] === "next-run") &&
    sendFailureIsRetryable(error)
  );
}

/** @param {string} code @param {string} message */
function guardError(code, message) {
  return Object.assign(new Error(message), { code });
}

/** @param {Partial<Env>} env @returns {number} */
function bulkDailyCap(env) {
  const configured = Number(env.SEOFIXKIT_BULK_EMAIL_DAILY_CAP);
  const cap = Number.isFinite(configured) && configured >= 0 ? Math.floor(configured) : DEFAULT_BULK_DAILY_CAP;
  const limit = Number(env.SEOFIXKIT_EMAIL_DAILY_LIMIT);
  if (!Number.isFinite(limit) || limit <= 0) return cap;
  return Math.min(cap, Math.floor(limit * (1 - RESERVED_SHARE)));
}

/** @param {Date} [now] @returns {string} */
const today = (now = new Date()) => now.toISOString().slice(0, 10);

/** @param {Partial<Env>} env @param {Date} [now] @returns {Promise<number>} */
export async function bulkEmailRoom(env, now = new Date()) {
  const db = env?.WAITLIST_DB;
  if (!db?.prepare) return bulkDailyCap(env);
  const day = today(now);
  const row = await db
    .prepare(
      `SELECT SUM(CASE WHEN bulk = 1 AND status = 'sent' THEN 1 ELSE 0 END) AS bulk_sent,
        SUM(CASE WHEN error = ? THEN 1 ELSE 0 END) AS limit_hits FROM email_sends WHERE day = ?`
    )
    .bind(DAILY_LIMIT_EXCEEDED, day)
    .first()
    .catch(() => null);
  if (Number(row?.limit_hits || 0) > 0) return 0;
  return Math.max(0, bulkDailyCap(env) - Number(row?.bulk_sent || 0));
}

/** @param {D1Database} db @param {string[]} hashes @returns {Promise<Set<string>>} */
async function suppressedHashes(db, hashes) {
  if (!hashes.length) return new Set();
  const { results = [] } = await db
    .prepare(
      `SELECT recipient_hash FROM email_suppressions WHERE recipient_hash IN (${hashes.map(() => "?").join(", ")})`
    )
    .bind(...hashes)
    .all();
  return new Set(results.map((/** @type {Record<string, unknown>} */ row) => String(row.recipient_hash)));
}

/** @description Writes one send-log row per recipient. `ownerHash` is the hashed account the email was sent for, such as
 * the agency behind a client email, so a workspace's failed client emails can be found and counted.
 * @param {Partial<Env> | null | undefined} env
 * @param {{ tag: unknown, hashes: string[], status: string, error?: string, messageId?: string, ownerHash?: string, now?: Date }} entry
 */
export async function logEmailSend(
  env,
  { tag, hashes, status, error = "", messageId = "", ownerHash = "", now = new Date() }
) {
  const db = env?.WAITLIST_DB;
  if (!db || !hashes.length) return;
  const at = now.toISOString();
  try {
    await db
      .prepare(
        `INSERT INTO email_sends (day, tag, bulk, recipient_hash, status, error, message_id, owner_hash, created_at)
          VALUES ${hashes.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`
      )
      .bind(
        ...hashes.flatMap((hash) => [
          at.slice(0, 10),
          String(tag || ""),
          isBulkTag(tag) ? 1 : 0,
          hash,
          status,
          error,
          messageId,
          ownerHash,
          at
        ])
      )
      .run();
  } catch (failure) {
    console.error("Email send log failed", failure instanceof Error ? failure.message : failure);
  }
}

/** @param {Partial<Env> | null | undefined} env
 * @param {{ email?: unknown, hash?: string, reason: string, source: string, now?: Date }} entry
 * @returns {Promise<boolean>}
 */
export async function suppressRecipient(env, { email = "", hash = "", reason, source, now = new Date() }) {
  const db = env?.WAITLIST_DB;
  const key = hash || (email ? await recipientHash(email) : "");
  if (!db?.prepare || !key) return false;
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO email_suppressions (recipient_hash, reason, source, created_at) VALUES (?, ?, ?, ?)`
    )
    .bind(key, reason, source, now.toISOString())
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {Env} env @param {unknown} email @returns {Promise<boolean>} */
export async function unsuppressRecipient(env, email) {
  const result = await env.WAITLIST_DB.prepare(`DELETE FROM email_suppressions WHERE recipient_hash = ?`)
    .bind(await recipientHash(email))
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {Partial<Env>} env
 * @param {{ to: string | string[], tag: unknown, ownerHash?: string, now?: Date }} message
 * @returns {Promise<{ to: string | string[], hashes: string[] }>}
 */
export async function screenRecipients(env, { to, tag, ownerHash = "", now = new Date() }) {
  const list = (Array.isArray(to) ? to : [to]).map((item) => String(item || "")).filter(Boolean);
  const entries = await Promise.all(list.map(async (address) => ({ address, hash: await recipientHash(address) })));
  const db = env?.WAITLIST_DB;
  if (!db?.prepare) return { to, hashes: entries.map((entry) => entry.hash) };
  if (isBulkTag(tag) && (await bulkEmailRoom(env, now)) <= 0) {
    await logEmailSend(env, {
      tag,
      hashes: entries.map((entry) => entry.hash),
      status: "deferred",
      error: BULK_QUOTA_RESERVED,
      ownerHash,
      now
    });
    throw guardError(
      BULK_QUOTA_RESERVED,
      "Bulk email is paused for today to keep sending room for sign-in and receipts."
    );
  }
  if (ALWAYS_ATTEMPT_TAGS.has(baseTag(tag))) return { to, hashes: entries.map((entry) => entry.hash) };
  const suppressed = await suppressedHashes(
    db,
    entries.map((entry) => entry.hash)
  ).catch(() => /** @type {Set<string>} */ (new Set()));
  const kept = entries.filter((entry) => !suppressed.has(entry.hash));
  const dropped = entries.filter((entry) => suppressed.has(entry.hash));
  if (dropped.length) {
    await logEmailSend(env, {
      tag,
      hashes: dropped.map((entry) => entry.hash),
      status: "suppressed",
      error: RECIPIENT_SUPPRESSED,
      ownerHash,
      now
    });
  }
  if (!kept.length)
    throw guardError(RECIPIENT_SUPPRESSED, "This address bounced or complained before, so it isn't mailed.");
  return {
    to: Array.isArray(to) ? kept.map((entry) => entry.address) : kept[0].address,
    hashes: kept.map((entry) => entry.hash)
  };
}

/** @param {Partial<Env> | null | undefined} env
 * @param {{ tag: unknown, hashes: string[], error: unknown, ownerHash?: string, now?: Date }} failure
 */
export async function recordSendFailure(env, { tag, hashes, error, ownerHash = "", now = new Date() }) {
  const code = emailErrorCode(error);
  await logEmailSend(env, { tag, hashes, status: "failed", error: code || "error", ownerHash, now });
  if (code === RECIPIENT_SUPPRESSED && hashes.length === 1) {
    await suppressRecipient(env, { hash: hashes[0], reason: "provider_suppressed", source: "send", now }).catch(
      () => false
    );
  }
}

/** @param {unknown} type @returns {string} */
const eventKind = (type) =>
  String(type || "")
    .split(".")
    .slice(-2)
    .join(".");

/** @param {any} payload @returns {string[]} */
function eventRecipients(payload) {
  const value = payload?.recipient ?? payload?.recipients ?? payload?.to ?? [];
  return (Array.isArray(value) ? value : [value])
    .map((/** @type {any} */ item) => String(item?.address || item || ""))
    .filter(Boolean);
}

/** @param {Env} env @param {any} event @param {Date} [now] @returns {Promise<{ suppressed: number }>} */
export async function handleEmailEvent(env, event, now = new Date()) {
  const kind = eventKind(event?.type);
  const payload = event?.payload && typeof event.payload === "object" ? event.payload : event || {};
  const bounceType = String(payload?.bounce?.type || payload?.bounce_type || "").toLowerCase();
  const hard = kind === "message.bounced" && bounceType !== "soft" && bounceType !== "transient";
  const complained = kind === "message.complained";
  const messageId = String(payload?.messageId || payload?.message_id || "");
  const status = /** @type {Record<string, string>} */ ({
    "message.bounced": "bounced",
    "message.complained": "complained",
    "message.delivered": "delivered"
  })[kind];
  if (status && messageId) {
    await env.WAITLIST_DB.prepare(`UPDATE email_sends SET status = ? WHERE message_id = ? AND status = 'sent'`)
      .bind(status, messageId)
      .run();
  }
  if (!hard && !complained) return { suppressed: 0 };
  let suppressed = 0;
  for (const recipient of eventRecipients(payload)) {
    if (
      await suppressRecipient(env, {
        email: recipient,
        reason: complained ? "complaint" : "hard_bounce",
        source: "cloudflare_event",
        now
      })
    )
      suppressed += 1;
  }
  return { suppressed };
}

/** @param {Env} env @param {MessageBatch<unknown>} batch */
export async function handleEmailEvents(env, batch) {
  for (const message of batch.messages) {
    try {
      await handleEmailEvent(env, message.body);
      message.ack();
    } catch (error) {
      console.error(
        "Email event failed",
        /** @type {{ message?: unknown } | null | undefined} */ (error)?.message || error
      );
      message.retry();
    }
  }
}

/** @param {Env} env @param {Date} [now] */
export async function emailHealth(env, now = new Date()) {
  const day = today(now);
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const [byStatus, suppressions, room] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT status, bulk, COUNT(*) AS count FROM email_sends WHERE created_at >= ? GROUP BY status, bulk`
    )
      .bind(since)
      .all(),
    env.WAITLIST_DB.prepare(`SELECT reason, COUNT(*) AS count FROM email_suppressions GROUP BY reason`).all(),
    bulkEmailRoom(env, now)
  ]);
  /** @type {Record<string, number>} */
  const last24h = {};
  for (const row of byStatus.results || []) {
    const key = `${Number(row.bulk) ? "bulk" : "other"}_${row.status}`;
    last24h[key] = Number(row.count || 0);
  }
  const limitHit = await env.WAITLIST_DB.prepare(`SELECT 1 FROM email_sends WHERE day = ? AND error = ? LIMIT 1`)
    .bind(day, DAILY_LIMIT_EXCEEDED)
    .first();
  return {
    last24h,
    suppressions: Object.fromEntries(
      (suppressions.results || []).map((row) => [/** @type {string} */ (row.reason), Number(row.count || 0)])
    ),
    bulkRoomToday: room,
    dailyLimitHitToday: Boolean(limitHit)
  };
}

export const SEND_LOG_KEEP_DAYS = SEND_LOG_DAYS;
