import { EMAIL_PROVIDER, sendWorkerEmail } from "./email.js";
import { EMAIL_FAILURE_CLASS, canRetryNow, emailErrorCode } from "./email-guard.js";
import { retryDelayMs } from "./email-claims.js";
import { parseJson } from "./text.js";

const NOW_DELAYS_MS = [400, 1600];
const RETRIES_PER_TICK = 40;
const MAX_ATTEMPTS = 10;
const RETRY_WINDOW_MS = 72 * 3_600_000;
const SENDING_LEASE_MS = 10 * 60_000;
const KEPT_MS = 90 * 86_400_000;

/** @typedef {{ fixRequestId: string, event: string, recipientType: string }} OrderLog */
/** @typedef {{ status: "sent" | "queued" | "failed" | "unknown" | "duplicate", messageId: string, error: string }} OnceOutcome */

/** @param {string} text */
export async function contentKey(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {unknown} error
 * @returns {"retry" | "failed" | "unknown"} "unknown" when the provider may have accepted the message, so it must not be sent again */
export function sendOutcomeFor(error) {
  const code = emailErrorCode(error);
  if (code !== "E_INTERNAL_SERVER_ERROR" && Object.hasOwn(EMAIL_FAILURE_CLASS, code))
    return EMAIL_FAILURE_CLASS[code] === "permanent" ? "failed" : "retry";
  const record = /** @type {{ status?: unknown, statusCode?: unknown }} */ (
    error && typeof error === "object" ? error : {}
  );
  const status = Number(record.status || record.statusCode || 0);
  if (status === 429) return "retry";
  if (status >= 400 && status < 500 && status !== 408) return "failed";
  return "unknown";
}

/** @param {unknown} error */
const describe = (error) =>
  String(emailErrorCode(error) || (error instanceof Error ? error.message : error) || "error").slice(0, 300);

/** @param {number} ms */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {Env} env @param {any} message @param {{ delays: number[], wait: (ms: number) => Promise<unknown> }} options */
async function attempt(env, message, { delays, wait }) {
  for (let tried = 0; ; tried += 1) {
    try {
      const { messageId } = await sendWorkerEmail(env, message);
      return { status: /** @type {const} */ ("sent"), messageId, error: "" };
    } catch (error) {
      const status = sendOutcomeFor(error);
      if (status === "retry" && tried < delays.length && canRetryNow(error)) {
        await wait(delays[tried]);
        continue;
      }
      console.error("Email not sent", status, message.tag || "", describe(error));
      return { status, messageId: "", error: describe(error) };
    }
  }
}

/** @param {Env} env @param {string} key @param {Awaited<ReturnType<typeof attempt>>} outcome @param {number} attempts @param {number} now */
async function settle(env, key, outcome, attempts, now) {
  const next = outcome.status === "retry" ? new Date(now + retryDelayMs(attempts)).toISOString() : null;
  try {
    await env.WAITLIST_DB.prepare(
      `UPDATE once_emails SET status = ?, attempts = ?, next_attempt_at = ?, last_error = ?,
        message_json = CASE WHEN ? = 'sent' THEN '' ELSE message_json END, updated_at = ? WHERE key = ?`
    )
      .bind(outcome.status, attempts, next, outcome.error, outcome.status, new Date(now).toISOString(), key)
      .run();
  } catch (error) {
    console.error("Email outcome not saved", describe(error));
  }
}

/** @description Sends an order, payment or admin email at most once per key. A clear refusal is kept and retried;
 * an unclear one is never resent.
 * @param {Env} env @param {{ key: string, ownerEmail?: string, message: any, log?: OrderLog | null }} email
 * @param {{ delays?: number[], wait?: (ms: number) => Promise<unknown>, now?: number }} [options]
 * @returns {Promise<OnceOutcome>} */
export async function sendOnce(
  env,
  { key, ownerEmail = "", message, log = null },
  { delays = NOW_DELAYS_MS, wait = pause, now = Date.now() } = {}
) {
  const at = new Date(now).toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `INSERT INTO once_emails (key, owner_email, recipient, message_json, log_json, status, attempts, created_at,
      updated_at) VALUES (?, ?, ?, ?, ?, 'sending', 1, ?, ?)
     ON CONFLICT(key) DO UPDATE SET status = 'sending', recipient = excluded.recipient,
      message_json = excluded.message_json, updated_at = excluded.updated_at
     WHERE once_emails.status IN ('retry', 'failed')`
  )
    .bind(key, ownerEmail, String(message.to), JSON.stringify(message), log ? JSON.stringify(log) : "", at, at)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return { status: "duplicate", messageId: "", error: "" };
  const outcome = await attempt(env, message, { delays, wait });
  await settle(env, key, outcome, 1, now);
  return { ...outcome, status: outcome.status === "retry" ? "queued" : outcome.status };
}

/** @param {Env} env @param {OrderLog} log @param {string} recipient @param {string} messageId @param {string} at */
async function recordOrderSend(env, log, recipient, messageId, at) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_request_notifications
      (id, fix_request_id, event, recipient_type, recipient_email, status, provider, provider_message_id, error,
        created_at) VALUES (?, ?, ?, ?, ?, 'sent', ?, ?, '', ?)`
  )
    .bind(crypto.randomUUID(), log.fixRequestId, log.event, log.recipientType, recipient, EMAIL_PROVIDER, messageId, at)
    .run();
  if (log.event === "delivery_ready" && log.recipientType === "owner")
    await env.WAITLIST_DB.prepare(`UPDATE fix_requests SET delivery_notification_error = '' WHERE id = ?`)
      .bind(log.fixRequestId)
      .run();
}

/** @param {Env} env @param {{ now?: number }} [options]
 * @returns {Promise<{ processed: number, failed: number }>} */
export async function retryOnceEmails(env, { now = Date.now() } = {}) {
  const counts = { processed: 0, failed: 0 };
  if (!env?.WAITLIST_DB || !env.EMAIL) return counts;
  const db = env.WAITLIST_DB;
  const at = new Date(now).toISOString();
  await db
    .prepare(
      `UPDATE once_emails SET status = 'unknown', last_error = 'interrupted while sending', updated_at = ?
       WHERE status = 'sending' AND updated_at <= ?`
    )
    .bind(at, new Date(now - SENDING_LEASE_MS).toISOString())
    .run();
  await db
    .prepare(
      `UPDATE once_emails SET status = 'failed', next_attempt_at = NULL, updated_at = ?
       WHERE status = 'retry' AND created_at <= ?`
    )
    .bind(at, new Date(now - RETRY_WINDOW_MS).toISOString())
    .run();
  await db
    .prepare(`DELETE FROM once_emails WHERE updated_at <= ?`)
    .bind(new Date(now - KEPT_MS).toISOString())
    .run();
  const due = await db
    .prepare(
      `SELECT * FROM once_emails WHERE status = 'retry' AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?`
    )
    .bind(at, RETRIES_PER_TICK)
    .all();
  for (const row of /** @type {any[]} */ (due.results || [])) {
    const claimed = await db
      .prepare(`UPDATE once_emails SET status = 'sending', updated_at = ? WHERE key = ? AND status = 'retry'`)
      .bind(at, row.key)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    counts.processed += 1;
    const attempts = Number(row.attempts || 0) + 1;
    const message = parseJson(row.message_json, null);
    const outcome = message
      ? await attempt(env, message, { delays: [], wait: pause })
      : { status: /** @type {const} */ ("failed"), messageId: "", error: "unreadable message" };
    if (outcome.status === "retry" && attempts >= MAX_ATTEMPTS) outcome.status = /** @type {any} */ ("failed");
    await settle(env, row.key, outcome, attempts, now);
    if (outcome.status !== "sent") {
      counts.failed += 1;
      continue;
    }
    const log = parseJson(row.log_json, null);
    if (log)
      await recordOrderSend(env, log, row.recipient, outcome.messageId, at).catch((error) =>
        console.error("Order email log not saved", describe(error))
      );
  }
  return counts;
}

/** @param {Env} env @param {number} [now] */
export async function stuckEmailAlerts(env, now = Date.now()) {
  const row = /** @type {{ n: number } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS n FROM once_emails WHERE status IN ('failed', 'unknown') AND updated_at > ?`
    )
      .bind(new Date(now - 24 * 3_600_000).toISOString())
      .first()
  );
  const n = Number(row?.n || 0);
  if (!n) return [];
  return [
    {
      key: "order-email-stuck",
      line: `${n} order, payment or admin email(s) in the last 24 hours were refused or could not be confirmed as sent, and will not be resent automatically. Check the once_emails table and the email provider log.`
    }
  ];
}
