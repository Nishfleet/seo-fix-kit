/** @description Sending audit messages to the queue with retries and backoff, marking when each job was queued. */
import { logServerError } from "../../lib/server-errors.js";

const AUDIT_QUEUE_SEND_RETRY_MS = [200, 800];

const queueSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendWithBackoff(send, { delays = AUDIT_QUEUE_SEND_RETRY_MS, sleep = queueSleep } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (attempt) await sleep(delays[attempt - 1]);
    try {
      await send();
      return { ok: true, attempts: attempt + 1 };
    } catch (error) {
      lastError = error;
    }
  }
  return { ok: false, attempts: delays.length + 1, error: lastError };
}

export async function sendAuditQueueMessage(env, message, sendOptions, options = {}) {
  if (!env.AUDIT_QUEUE) return false;
  const enqueuedAt = new Date().toISOString();
  await env.WAITLIST_DB.prepare(`UPDATE audit_jobs SET enqueued_at = ? WHERE id = ?`)
    .bind(enqueuedAt, message.jobId)
    .run()
    .catch((/** @type {unknown} */ error) => console.error("Audit queue marker was not saved", error));
  const sent = await sendWithBackoff(() => env.AUDIT_QUEUE.send({ ...message, enqueuedAt }, sendOptions), options);
  if (!sent.ok) await logServerError(env, `audit-queue:${message.jobId}`, sent.error, "QUEUE");
  return sent.ok;
}
