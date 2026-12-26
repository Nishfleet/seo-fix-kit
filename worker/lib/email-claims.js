import {
  BULK_QUOTA_RESERVED,
  RECIPIENT_SUPPRESSED,
  emailErrorCode,
  sendFailureIsRetryable,
  sendOutcomeFor
} from "./email-guard.js";

const CLAIM_LEASE_MS = 10 * 60_000;
const MAX_SEND_ATTEMPTS = 5;
const RETRY_BACKOFF_MS = [15 * 60_000, 60 * 60_000, 4 * 3_600_000, 12 * 3_600_000];
const ERROR_TEXT_LIMIT = 300;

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

/** @typedef {{ table: string, keyColumns: string[], keyOf: (claim: any) => unknown[], insertColumns?: string[], insertOf?: (claim: any) => unknown[], atMostOnce?: boolean }} EmailClaimStore
 * insertColumns and insertOf are optional: more columns written when the email's row is first inserted, such as the owner a row is deleted with.
 */

/** @type {EmailClaimStore} */
const LIFECYCLE_EMAIL_STORE = Object.freeze({
  table: "lifecycle_emails",
  atMostOnce: true,
  keyColumns: ["owner_email", "kind"],
  keyOf: (/** @type {{ ownerEmail: string, kind: string }} */ claim) => [claim.ownerEmail, claim.kind]
});

const SQL_NAME = /^[a-z_][a-z0-9_]*$/;

/** @description Checks a store's table and key columns are plain SQL names before they go into a statement; they come from code, never from a request, and this keeps it that way.
 * @param {EmailClaimStore} store
 */
function checkedStore(store) {
  const names = [store.table, ...store.keyColumns, ...(store.insertColumns || [])];
  if (!store.keyColumns.length || names.some((name) => !SQL_NAME.test(name)))
    throw new Error(`Email claim store has an unsafe table or column name: ${names.join(", ")}`);
  if (store.insertColumns?.length && typeof store.insertOf !== "function")
    throw new Error(`Email claim store ${store.table} has insert columns but no insertOf`);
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
      `UPDATE ${table} SET status = CASE WHEN ? = 1 OR attempts >= ? THEN 'failed' ELSE 'retry' END,
        next_attempt_at = ?, lease_until = NULL, updated_at = ?,
        last_error = COALESCE(last_error, 'The claim expired before the send was confirmed.')
      WHERE status = 'sending' AND lease_until IS NOT NULL AND lease_until <= ?`
    )
    .bind(store.atMostOnce ? 1 : 0, MAX_SEND_ATTEMPTS, at, at, at)
    .run();
  return Number(result?.meta?.changes || 0);
}

/** @description Claims one email. A new row is claimed outright; an existing one only when it is a retry that is due, or a claim whose lease expired, and it still has attempts left. The store's key is the table's unique key, so two overlapping runs never both send. The default store is one lifecycle email per owner and kind.
 * A resend asked for by a person passes `resendSentBefore` (an ISO time): it also claims a failed email or a waiting retry straight away, and a sent one last sent at or before that time, with a fresh count of attempts. A claim in flight is never taken, and an email that failed because the address bounced or complained is left alone unless `resendSuppressed` is true.
 * @param {any} db
 * @param {{ now: Date, resendSentBefore?: string, resendSuppressed?: boolean } & Record<string, any>} email
 * @param {EmailClaimStore} [store]
 * @returns {Promise<string>} the claim id, or "" when someone else holds the email or it is settled
 */
async function claimEmail(db, email, store = LIFECYCLE_EMAIL_STORE) {
  const { table, keyColumns } = checkedStore(store);
  const insertColumns = store.insertColumns || [];
  const columns = [...keyColumns, ...insertColumns];
  const { now } = email;
  const resendSentBefore = typeof email.resendSentBefore === "string" ? email.resendSentBefore : "";
  const at = now.toISOString();
  const claimId = crypto.randomUUID();
  const result = await db
    .prepare(
      `INSERT INTO ${table} (${columns.join(", ")}, sent_at, status, attempts, claim_id, lease_until, updated_at)
        VALUES (${columns.map(() => "?").join(", ")}, ?, 'sending', 1, ?, ?, ?)
      ON CONFLICT(${keyColumns.join(", ")}) DO UPDATE SET status = 'sending',
        attempts = CASE WHEN ? = 1 AND ${table}.status <> 'sending' THEN 1 ELSE ${table}.attempts + 1 END,
        claim_id = excluded.claim_id, lease_until = excluded.lease_until, sent_at = excluded.sent_at,
        updated_at = excluded.updated_at
      WHERE (${table}.attempts < ? AND ((${table}.status = 'retry' AND ${table}.next_attempt_at <= ?)
        OR (? = 1 AND ${table}.status = 'sending' AND ${table}.lease_until <= ?)))
        OR (? = 1 AND (${table}.status IN ('retry', 'failed') OR (${table}.status = 'sent' AND ${table}.sent_at <= ?))
          AND (? = 1 OR ${table}.status <> 'failed' OR COALESCE(${table}.last_error, '') NOT LIKE ?))`
    )
    .bind(
      ...store.keyOf(email),
      ...(insertColumns.length && store.insertOf ? store.insertOf(email) : []),
      at,
      claimId,
      new Date(now.getTime() + CLAIM_LEASE_MS).toISOString(),
      at,
      resendSentBefore ? 1 : 0,
      MAX_SEND_ATTEMPTS,
      at,
      store.atMostOnce ? 0 : 1,
      at,
      resendSentBefore ? 1 : 0,
      resendSentBefore,
      email.resendSuppressed === true ? 1 : 0,
      `%${RECIPIENT_SUPPRESSED}%`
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
  const outcome = store.atMostOnce ? sendOutcomeFor(error) : sendFailureIsRetryable(error) ? "retry" : "failed";
  const status = outcome === "retry" && attempts < MAX_SEND_ATTEMPTS ? "retry" : "failed";
  const at = now.toISOString();
  await db
    .prepare(
      `UPDATE ${table} SET status = ?, next_attempt_at = ?, lease_until = NULL, last_error = ?, updated_at = ?
        WHERE ${keyMatch(store)} AND claim_id = ?`
    )
    .bind(
      status,
      status === "retry" ? new Date(now.getTime() + retryDelayMs(attempts)).toISOString() : null,
      outcome === "unknown" ? `Unconfirmed, not resent: ${errorText(error)}` : errorText(error),
      at,
      ...key,
      claimId
    )
    .run();
  return status;
}

/** @typedef {"sent" | "skipped" | "retry" | "failed" | "held"} DeliveryStatus */

/** @description Outcomes we chose ourselves, a suppressed address or bulk email held for the reserved quota, so they are recorded on the email but don't fail the task or page anyone. */
const EXPECTED_HOLDS = new Set([RECIPIENT_SUPPRESSED, BULK_QUOTA_RESERVED]);

/** @description Claim, send, then confirm. `send` returns `{ skipped: reason }` when the owner's preferences or address rule the email out, and anything else once the provider has accepted it; a throw is a failed send. Only an accepted send is marked sent. A retryable failure releases the claim with a backoff and a capped attempt count; a permanent one, or the last attempt, marks it failed.
 * @param {any} db
 * @param {{ now: Date, send: () => Promise<{ skipped?: string } | void> } & Record<string, any>} email the store's key fields (ownerEmail and kind for lifecycle emails), the time, and the send
 * @param {EmailClaimStore} [store]
 * @returns {Promise<{ status: DeliveryStatus, error?: string, code?: string }>}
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
    return { status, error: errorText(error), code: emailErrorCode(error) };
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
     * @param {{ status: DeliveryStatus, error?: string, code?: string }} result
     */
    record(label, result) {
      if (result.status === "sent") sent.push(label);
      if (EXPECTED_HOLDS.has(result.code || "")) return;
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
  recordEmailFailure,
  releaseExpiredEmailClaims,
  retryDelayMs,
  settleEmail
};
