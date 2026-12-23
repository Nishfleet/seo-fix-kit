const CLAIM_LEASE_MS = 10 * 60_000;
const MAX_SEND_ATTEMPTS = 5;
const RETRY_BACKOFF_MS = [15 * 60_000, 60 * 60_000, 4 * 3_600_000, 12 * 3_600_000];
const ERROR_TEXT_LIMIT = 300;

/** @description Cloudflare Email Service codes that are about the provider's capacity, so the same message can go through on a retry. */
const RETRYABLE_CODES = new Set([
  "E_RATE_LIMIT_EXCEEDED",
  "E_DAILY_LIMIT_EXCEEDED",
  "E_INTERNAL_SERVER_ERROR",
  "E_DELIVERY_FAILED"
]);

/** @description Cloudflare Email Service codes that are about the message, sender or recipient, so sending it again can't work. */
const PERMANENT_CODES = new Set([
  "E_VALIDATION_ERROR",
  "E_FIELD_MISSING",
  "E_TOO_MANY_RECIPIENTS",
  "E_SENDER_NOT_VERIFIED",
  "E_SENDER_DOMAIN_NOT_AVAILABLE",
  "E_RECIPIENT_NOT_ALLOWED",
  "E_RECIPIENT_SUPPRESSED",
  "E_CONTENT_TOO_LARGE",
  "E_HEADER_NOT_ALLOWED",
  "E_HEADER_USE_API_FIELD",
  "E_HEADER_VALUE_INVALID",
  "E_HEADER_VALUE_TOO_LONG",
  "E_HEADER_NAME_INVALID",
  "E_HEADERS_TOO_LARGE",
  "E_HEADERS_TOO_MANY"
]);

/** @param {unknown} error */
function emailErrorCode(error) {
  const record = /** @type {{ code?: unknown, message?: unknown }} */ (error && typeof error === "object" ? error : {});
  const code = String(record.code || "");
  if (/^E_[A-Z_]+$/.test(code)) return code;
  return String(record.message || error || "").match(/\bE_[A-Z_]+\b/)?.[0] || "";
}

/** @description A failed send is retried when the provider was busy, over a limit or down (429, 5xx and their Cloudflare codes), and when the cause is unknown, such as a network error, because a lost billing notice costs more than a few capped retries. It is permanent when the provider says the message itself can't be sent.
 * @param {unknown} error
 */
function sendFailureIsRetryable(error) {
  const code = emailErrorCode(error);
  if (RETRYABLE_CODES.has(code)) return true;
  if (PERMANENT_CODES.has(code)) return false;
  const record = /** @type {{ status?: unknown, statusCode?: unknown }} */ (
    error && typeof error === "object" ? error : {}
  );
  const status = Number(record.status || record.statusCode || 0);
  if (status >= 400 && status < 500) return status === 408 || status === 429;
  return true;
}

/** @param {unknown} error */
function errorText(error) {
  const code = emailErrorCode(error);
  const message = String(error instanceof Error ? error.message : error || "unknown error");
  return (code && !message.includes(code) ? `${code}: ${message}` : message).slice(0, ERROR_TEXT_LIMIT);
}

/** @param {number} attempts the attempts made so far, counting the one that just failed */
function retryDelayMs(attempts) {
  return RETRY_BACKOFF_MS[Math.min(Math.max(attempts, 1), RETRY_BACKOFF_MS.length) - 1];
}

/** @description Turns claims whose lease ran out (the Worker died between claiming and confirming) back into retries, or into failures once they are out of attempts, so the selectors see them again. The email may already have gone out in that window; reclaiming only after the lease keeps that to a crash, never two live senders.
 * @param {any} db
 * @param {Date} now
 */
async function releaseExpiredEmailClaims(db, now) {
  const at = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE lifecycle_emails SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'retry' END,
        next_attempt_at = ?, lease_until = NULL, updated_at = ?,
        last_error = COALESCE(last_error, 'The claim expired before the send was confirmed.')
      WHERE status = 'sending' AND lease_until IS NOT NULL AND lease_until <= ?`
    )
    .bind(MAX_SEND_ATTEMPTS, at, at, at)
    .run();
  return Number(result?.meta?.changes || 0);
}

/** @description Claims one email for one owner. A new row is claimed outright; an existing one only when it is a retry that is due, or a claim whose lease expired, and it still has attempts left. The primary key makes the claim unique, so two overlapping runs never both send.
 * @param {any} db
 * @param {{ ownerEmail: string, kind: string, now: Date }} email
 * @returns {Promise<string>} the claim id, or "" when someone else holds the email or it is settled
 */
async function claimEmail(db, { ownerEmail, kind, now }) {
  const at = now.toISOString();
  const claimId = crypto.randomUUID();
  const result = await db
    .prepare(
      `INSERT INTO lifecycle_emails (owner_email, kind, sent_at, status, attempts, claim_id, lease_until, updated_at)
        VALUES (?, ?, ?, 'sending', 1, ?, ?, ?)
      ON CONFLICT(owner_email, kind) DO UPDATE SET status = 'sending', attempts = lifecycle_emails.attempts + 1,
        claim_id = excluded.claim_id, lease_until = excluded.lease_until, sent_at = excluded.sent_at,
        updated_at = excluded.updated_at
      WHERE lifecycle_emails.attempts < ? AND ((lifecycle_emails.status = 'retry' AND lifecycle_emails.next_attempt_at <= ?)
        OR (lifecycle_emails.status = 'sending' AND lifecycle_emails.lease_until <= ?))`
    )
    .bind(
      ownerEmail,
      kind,
      at,
      claimId,
      new Date(now.getTime() + CLAIM_LEASE_MS).toISOString(),
      at,
      MAX_SEND_ATTEMPTS,
      at,
      at
    )
    .run();
  return Number(result?.meta?.changes || 0) === 1 ? claimId : "";
}

/** @param {any} db
 * @param {{ ownerEmail: string, kind: string, claimId: string, now: Date }} claim
 * @param {"sent" | "skipped"} status
 * @param {string} [reason]
 */
async function settleEmail(db, { ownerEmail, kind, claimId, now }, status, reason = "") {
  const at = now.toISOString();
  await db
    .prepare(
      `UPDATE lifecycle_emails SET status = ?, sent_at = ?, lease_until = NULL, next_attempt_at = NULL, last_error = ?,
        updated_at = ? WHERE owner_email = ? AND kind = ? AND claim_id = ?`
    )
    .bind(status, at, reason || null, at, ownerEmail, kind, claimId)
    .run();
}

/** @param {any} db
 * @param {{ ownerEmail: string, kind: string, claimId: string, now: Date }} claim
 * @param {unknown} error
 * @returns {Promise<"retry" | "failed">}
 */
async function recordEmailFailure(db, { ownerEmail, kind, claimId, now }, error) {
  const row = await db
    .prepare(`SELECT attempts FROM lifecycle_emails WHERE owner_email = ? AND kind = ? AND claim_id = ?`)
    .bind(ownerEmail, kind, claimId)
    .first();
  const attempts = Number(row?.attempts || 1);
  const status = sendFailureIsRetryable(error) && attempts < MAX_SEND_ATTEMPTS ? "retry" : "failed";
  const at = now.toISOString();
  await db
    .prepare(
      `UPDATE lifecycle_emails SET status = ?, next_attempt_at = ?, lease_until = NULL, last_error = ?, updated_at = ?
        WHERE owner_email = ? AND kind = ? AND claim_id = ?`
    )
    .bind(
      status,
      status === "retry" ? new Date(now.getTime() + retryDelayMs(attempts)).toISOString() : null,
      errorText(error),
      at,
      ownerEmail,
      kind,
      claimId
    )
    .run();
  return status;
}

/** @typedef {"sent" | "skipped" | "retry" | "failed" | "held"} DeliveryStatus */

/** @description Claim, send, then confirm. `send` returns `{ skipped: reason }` when the owner's preferences or address rule the email out, and anything else once the provider has accepted it; a throw is a failed send. Only an accepted send is marked sent. A retryable failure releases the claim with a backoff and a capped attempt count; a permanent one, or the last attempt, marks it failed.
 * @param {any} db
 * @param {{ ownerEmail: string, kind: string, now: Date, send: () => Promise<{ skipped?: string } | void> }} email
 * @returns {Promise<{ status: DeliveryStatus, error?: string }>}
 */
async function deliverOnce(db, { ownerEmail, kind, now, send }) {
  const claimId = await claimEmail(db, { ownerEmail, kind, now });
  if (!claimId) return { status: "held" };
  const claim = { ownerEmail, kind, claimId, now };
  let outcome;
  try {
    outcome = await send();
  } catch (error) {
    const status = await recordEmailFailure(db, claim, error);
    console.error(`Email ${kind} failed (${status === "retry" ? "will retry" : "gave up"})`, errorText(error));
    return { status, error: errorText(error) };
  }
  if (outcome && typeof outcome === "object" && outcome.skipped) {
    await settleEmail(db, claim, "skipped", outcome.skipped);
    return { status: "skipped" };
  }
  await settleEmail(db, claim, "sent");
  return { status: "sent" };
}

/** @description Collects what one scheduled sender did, and throws once at the end when any email failed, so the task's heartbeat records the failure (and the "failing for over 2 hours" alert can fire) instead of a swallowed log line.
 * @param {string} task
 */
function deliveryReport(task) {
  /** @type {string[]} */
  const sent = [];
  /** @type {string[]} */
  const failures = [];
  return {
    sent,
    failures,
    /** @param {string} label
     * @param {{ status: DeliveryStatus, error?: string }} result
     */
    record(label, result) {
      if (result.status === "sent") sent.push(label);
      if (result.status === "retry" || result.status === "failed")
        failures.push(`${label}: ${result.status === "retry" ? "will retry" : "failed"}, ${result.error || ""}`);
    },
    /** @param {string} label
     * @param {unknown} error
     */
    jobFailed(label, error) {
      console.error(`${task}: ${label} failed`, error);
      failures.push(`${label}: ${errorText(error)}`);
    },
    throwIfFailed() {
      if (!failures.length) return;
      throw new Error(
        `${task}: ${failures.length} failed. ${failures.slice(0, 3).join("; ")}`.slice(0, ERROR_TEXT_LIMIT)
      );
    }
  };
}

export {
  CLAIM_LEASE_MS,
  MAX_SEND_ATTEMPTS,
  claimEmail,
  deliverOnce,
  deliveryReport,
  emailErrorCode,
  recordEmailFailure,
  releaseExpiredEmailClaims,
  retryDelayMs,
  sendFailureIsRetryable,
  settleEmail
};
