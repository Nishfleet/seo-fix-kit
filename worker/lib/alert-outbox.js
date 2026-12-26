import { emailErrorCode } from "./email-guard.js";
import { retryDelayMs } from "./email-claims.js";

export const ALERT_TTL_MS = 72 * 3_600_000;

/** @param {Env} env @param {{ channel: "email" | "push", ownerEmail: string, recipient?: string, wants?: string[], topic?: string, message: unknown, error?: unknown, ttlMs?: number, now?: number }} alert */
export async function queueAlert(
  env,
  {
    channel,
    ownerEmail,
    recipient = "",
    wants = [],
    topic = "",
    message,
    error,
    ttlMs = ALERT_TTL_MS,
    now = Date.now()
  }
) {
  try {
    const result = await env.WAITLIST_DB.prepare(
      `INSERT INTO alert_outbox (id, channel, topic, owner_email, recipient, wants_json, message_json, attempts,
        next_attempt_at, expires_at, last_error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        channel,
        topic,
        ownerEmail,
        recipient,
        JSON.stringify(wants),
        JSON.stringify(message),
        new Date(now + retryDelayMs(1)).toISOString(),
        new Date(now + ttlMs).toISOString(),
        emailErrorCode(error) || "error",
        new Date(now).toISOString()
      )
      .run();
    return Number(result?.meta?.changes || 0) === 1;
  } catch (failure) {
    console.error("Alert could not be queued", failure instanceof Error ? failure.message : failure);
    return false;
  }
}

/** @param {Env} env @param {string} topic */
export async function dropQueuedAlerts(env, topic) {
  try {
    await env.WAITLIST_DB.prepare(`DELETE FROM alert_outbox WHERE topic = ?`).bind(topic).run();
  } catch (failure) {
    console.error("Queued alert was not replaced", failure instanceof Error ? failure.message : failure);
  }
}
