import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { emailErrorCode, sendFailureIsRetryable } from "./email-guard.js";
import { retryDelayMs } from "./email-claims.js";
import { ALERT_TTL_MS, dropQueuedAlerts, queueAlert } from "./alert-outbox.js";
import { sendPush } from "./web-push.js";
import { parseJson } from "./text.js";

const UNSUBSCRIBE_LATER = "https://unsubscribe.seofixkit.invalid/later";
const RETRIES_PER_TICK = 40;
const MAX_ATTEMPTS = 10;
const LEASE_MS = 10 * 60_000;

/** @param {Env} env */
const originOf = (env) => String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");

/** @param {Env} env @param {string} token */
const unsubscribeLink = (env, token) => `${originOf(env)}/email/unsubscribe/${token}`;

/** @param {object} preferences @param {string[]} flags */
const allOn = (preferences, flags) =>
  flags.every((flag) => Boolean(/** @type {Record<string, unknown>} */ (preferences)[flag]));

/** @typedef {"sent" | "queued" | "skipped" | "failed"} AlertOutcome
 * "queued" and "skipped" are settled; only "failed" (the alert could not even be kept) asks the caller to try again. */

/** @param {Env} env @param {{ ownerEmail?: string, to?: string, wants?: string[], topic?: string, ttlMs?: number, build: (unsubscribeUrl: string, preferences: any) => any }} alert
 * @returns {Promise<AlertOutcome>} */
export async function deliverAlertEmail(
  env,
  { ownerEmail = "", to = "", wants = ["auditEmails"], topic = "", ttlMs = ALERT_TTL_MS, build }
) {
  if (!env.EMAIL || !emailSender(env)) return "skipped";
  if (topic) await dropQueuedAlerts(env, topic);
  const required = to ? [] : wants;
  try {
    /** @type {Awaited<ReturnType<typeof emailPreferencesFor>> | undefined} */
    let preferences;
    if (!to) {
      preferences = await emailPreferencesFor(env, ownerEmail);
      if (!preferences || !allOn(preferences, required)) return "skipped";
    }
    const unsubscribeUrl = preferences ? unsubscribeLink(env, preferences.unsubscribeToken) : "";
    const message = await build(unsubscribeUrl, preferences);
    await sendWorkerEmail(env, {
      ...message,
      to: to || String(preferences?.ownerEmail),
      ...(unsubscribeUrl ? { unsubscribeUrl } : {})
    });
    return "sent";
  } catch (error) {
    console.error("Alert email failed", emailErrorCode(error) || (error instanceof Error ? error.message : error));
    if (!sendFailureIsRetryable(error)) return "skipped";
    try {
      const message = await build(to ? "" : UNSUBSCRIBE_LATER, null);
      const queued = await queueAlert(env, {
        channel: "email",
        ownerEmail: ownerEmail || to,
        recipient: to,
        wants: required,
        topic,
        message,
        error,
        ttlMs
      });
      return queued ? "queued" : "failed";
    } catch (failure) {
      console.error("Alert could not be queued", failure instanceof Error ? failure.message : failure);
      return "failed";
    }
  }
}

/** @param {Env} env @param {any} row */
async function sendQueuedEmail(env, row) {
  if (!env.EMAIL || !emailSender(env)) throw new Error("Email is not set up.");
  const message = parseJson(row.message_json, null);
  if (!message) return;
  if (row.recipient) {
    await sendWorkerEmail(env, { ...message, to: row.recipient });
    return;
  }
  const preferences = await emailPreferencesFor(env, row.owner_email);
  if (!preferences || !allOn(preferences, parseJson(row.wants_json, []))) return;
  const unsubscribeUrl = unsubscribeLink(env, preferences.unsubscribeToken);
  const fill = (/** @type {unknown} */ value) =>
    typeof value === "string" ? value.replaceAll(UNSUBSCRIBE_LATER, unsubscribeUrl) : value;
  await sendWorkerEmail(env, {
    ...message,
    html: fill(message.html),
    text: fill(message.text),
    to: preferences.ownerEmail,
    unsubscribeUrl
  });
}

/** @param {Env} env @param {any} row @param {{ fetcher?: any }} options */
async function sendQueuedPush(env, row, options) {
  const subscription = await env.WAITLIST_DB.prepare(`SELECT * FROM push_subscriptions WHERE id = ?`)
    .bind(row.recipient)
    .first();
  if (!subscription) return;
  const { message, ttl, urgency } = parseJson(row.message_json, {});
  const result = await sendPush(env, /** @type {any} */ (subscription), message, {
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(ttl ? { ttl } : {}),
    ...(urgency ? { urgency } : {})
  });
  if (result.gone) {
    await env.WAITLIST_DB.prepare(`DELETE FROM push_subscriptions WHERE id = ?`).bind(row.recipient).run();
    return;
  }
  if (!result.ok) throw Object.assign(new Error(`Push service answered ${result.status}`), { status: result.status });
}

/** @param {Env} env @param {{ now?: number, fetcher?: any }} [options]
 * @returns {Promise<{ processed: number, failed: number }>} */
export async function retryQueuedAlerts(env, { now = Date.now(), fetcher } = {}) {
  const counts = { processed: 0, failed: 0 };
  if (!env?.WAITLIST_DB) return counts;
  const at = new Date(now).toISOString();
  const db = env.WAITLIST_DB;
  await db.prepare(`DELETE FROM alert_outbox WHERE expires_at <= ?`).bind(at).run();
  const due = await db
    .prepare(`SELECT * FROM alert_outbox WHERE next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?`)
    .bind(at, RETRIES_PER_TICK)
    .all();
  const remove = (/** @type {unknown} */ id) => db.prepare(`DELETE FROM alert_outbox WHERE id = ?`).bind(id).run();
  for (const row of /** @type {any[]} */ (due.results || [])) {
    const claimed = await db
      .prepare(`UPDATE alert_outbox SET next_attempt_at = ? WHERE id = ? AND next_attempt_at = ?`)
      .bind(new Date(now + LEASE_MS).toISOString(), row.id, row.next_attempt_at)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    counts.processed += 1;
    try {
      if (row.channel === "push") await sendQueuedPush(env, row, { fetcher });
      else await sendQueuedEmail(env, row);
      await remove(row.id);
    } catch (error) {
      counts.failed += 1;
      const attempts = Number(row.attempts || 0) + 1;
      console.error("Queued alert failed", row.id, emailErrorCode(error) || "error");
      if (!sendFailureIsRetryable(error) || attempts >= MAX_ATTEMPTS) await remove(row.id);
      else
        await db
          .prepare(`UPDATE alert_outbox SET attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?`)
          .bind(
            attempts,
            new Date(now + retryDelayMs(attempts)).toISOString(),
            emailErrorCode(error) || "error",
            row.id
          )
          .run();
    }
  }
  return counts;
}
