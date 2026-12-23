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

/** @typedef {{ table: string, keyColumns: string[], keyOf: (claim: any) => unknown[] }} EmailClaimStore */

/** @type {EmailClaimStore} */
const LIFECYCLE_EMAIL_STORE = Object.freeze({
  table: "lifecycle_emails",
  keyColumns: ["owner_email", "kind"],
  keyOf: (/** @type {{ ownerEmail: string, kind: string }} */ claim) => [claim.ownerEmail, claim.kind]
});

const SQL_NAME = /^[a-z_][a-z0-9_]*$/;

/** @description Checks a store's table and key columns are plain SQL names before they go into a statement; they come from code, never from a request, and this keeps it that way.
 * @param {EmailClaimStore} store
 */
function checkedStore(store) {
  const names = [store.table, ...store.keyColumns];
  if (!store.keyColumns.length || names.some((name) => !SQL_NAME.test(name)))
    throw new Error(`Email claim store has an unsafe table or column name: ${names.join(", ")}`);
  return store;
}

/** @param {EmailClaimStore} store */
function keyMatch(store) {
  return store.keyColumns.map((column) => `${column} = ?`).join(" AND ");
}

/** @description Turns claims whose lease ran out (the Worker died between claiming and confirming) back into retries, or into failures once they are out of attempts, so the selectors see them again. The email may already have gone out in that window; reclaiming only after the lease keeps that to a crash, never two live senders.
 * @param {any} db
 * @param {Date} now
 * @param {EmailClaimStore} [store]
 */
async function releaseExpiredEmailClaims(db, now, store = LIFECYCLE_EMAIL_STORE) {
  const { table } = checkedStore(store);
  const at = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE ${table} SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'retry' END,
        next_attempt_at = ?, lease_until = NULL, updated_at = ?,
        last_error = COALESCE(last_error, 'The claim expired before the send was confirmed.')
      WHERE status = 'sending' AND lease_until IS NOT NULL AND lease_until <= ?`
    )
    .bind(MAX_SEND_ATTEMPTS, at, at, at)
    .run();
  return Number(result?.meta?.changes || 0);
}

/** @description Claims one email. A new row is claimed outright; an existing one only when it is a retry that is due, or a claim whose lease expired, and it still has attempts left. The store's key is the table's unique key, so two overlapping runs never both send. The default store is one lifecycle email per owner and kind.
 * @param {any} db
 * @param {{ now: Date } & Record<string, any>} email
 * @param {EmailClaimStore} [store]
 * @returns {Promise<string>} the claim id, or "" when someone else holds the email or it is settled
 */
async function claimEmail(db, email, store = LIFECYCLE_EMAIL_STORE) {
  const { table, keyColumns } = checkedStore(store);
  const { now } = email;
  const at = now.toISOString();
  const claimId = crypto.randomUUID();
  const result = await db
    .prepare(
      `INSERT INTO ${table} (${keyColumns.join(", ")}, sent_at, status, attempts, claim_id, lease_until, updated_at)
        VALUES (${keyColumns.map(() => "?").join(", ")}, ?, 'sending', 1, ?, ?, ?)
      ON CONFLICT(${keyColumns.join(", ")}) DO UPDATE SET status = 'sending', attempts = ${table}.attempts + 1,
        claim_id = excluded.claim_id, lease_until = excluded.lease_until, sent_at = excluded.sent_at,
        updated_at = excluded.updated_at
      WHERE ${table}.attempts < ? AND ((${table}.status = 'retry' AND ${table}.next_attempt_at <= ?)
        OR (${table}.status = 'sending' AND ${table}.lease_until <= ?))`
    )
    .bind(
      ...store.keyOf(email),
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
 * @param {{ claimId: string, now: Date } & Record<string, any>} claim
 * @param {"sent" | "skipped"} status
 * @param {string} [reason]
 * @param {EmailClaimStore} [store]
 */
async function settleEmail(db, claim, status, reason = "", store = LIFECYCLE_EMAIL_STORE) {
  const { table } = checkedStore(store);
  const at = claim.now.toISOString();
  await db
    .prepare(
      `UPDATE ${table} SET status = ?, sent_at = ?, lease_until = NULL, next_attempt_at = NULL, last_error = ?,
        updated_at = ? WHERE ${keyMatch(store)} AND claim_id = ?`
    )
    .bind(status, at, reason || null, at, ...store.keyOf(claim), claim.claimId)
    .run();
}

/** @param {any} db
 * @param {{ claimId: string, now: Date } & Record<string, any>} claim
 * @param {unknown} error
 * @param {EmailClaimStore} [store]
 * @returns {Promise<"retry" | "failed">}
 */
async function recordEmailFailure(db, claim, error, store = LIFECYCLE_EMAIL_STORE) {
  const { table } = checkedStore(store);
  const { claimId, now } = claim;
  const key = store.keyOf(claim);
  const row = await db
    .prepare(`SELECT attempts FROM ${table} WHERE ${keyMatch(store)} AND claim_id = ?`)
    .bind(...key, claimId)
    .first();
  const attempts = Number(row?.attempts || 1);
  const status = sendFailureIsRetryable(error) && attempts < MAX_SEND_ATTEMPTS ? "retry" : "failed";
  const at = now.toISOString();
  await db
    .prepare(
      `UPDATE ${table} SET status = ?, next_attempt_at = ?, lease_until = NULL, last_error = ?, updated_at = ?
        WHERE ${keyMatch(store)} AND claim_id = ?`
    )
    .bind(
      status,
      status === "retry" ? new Date(now.getTime() + retryDelayMs(attempts)).toISOString() : null,
      errorText(error),
      at,
      ...key,
      claimId
    )
    .run();
  return status;
}

/** @typedef {"sent" | "skipped" | "retry" | "failed" | "held"} DeliveryStatus */

/** @description Claim, send, then confirm. `send` returns `{ skipped: reason }` when the owner's preferences or address rule the email out, and anything else once the provider has accepted it; a throw is a failed send. Only an accepted send is marked sent. A retryable failure releases the claim with a backoff and a capped attempt count; a permanent one, or the last attempt, marks it failed.
 * @param {any} db
 * @param {{ now: Date, send: () => Promise<{ skipped?: string } | void> } & Record<string, any>} email the store's key fields (ownerEmail and kind for lifecycle emails), the time, and the send
 * @param {EmailClaimStore} [store]
 * @returns {Promise<{ status: DeliveryStatus, error?: string }>}
 */
async function deliverOnce(db, { send, ...email }, store = LIFECYCLE_EMAIL_STORE) {
  const claimId = await claimEmail(db, email, store);
  if (!claimId) return { status: "held" };
  const claim = { ...email, claimId };
  const kind = email.kind || store.table;
  let outcome;
  try {
    outcome = await send();
  } catch (error) {
    const status = await recordEmailFailure(db, claim, error, store);
    console.error(`Email ${kind} failed (${status === "retry" ? "will retry" : "gave up"})`, errorText(error));
    return { status, error: errorText(error) };
  }
  if (outcome && typeof outcome === "object" && outcome.skipped) {
    await settleEmail(db, claim, "skipped", outcome.skipped, store);
    return { status: "skipped" };
  }
  await settleEmail(db, claim, "sent", "", store);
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
  LIFECYCLE_EMAIL_STORE,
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
