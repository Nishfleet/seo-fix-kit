import { PAID_STATUSES, dodoApiKey, dodoBaseUrl, extractDodoPayment } from "../../shared/dodo.js";
import { betaAccessResponse, betaAccessStatus } from "./auth.js";
import { countRows } from "./db.js";
import { REJECTED_WEBHOOK_ALERT_PER_HOUR, rejectedDodoWebhooks } from "./dodo-webhook-rejections.js";
import { jsonNoStore } from "./http.js";
import { dodoCall } from "./retention.js";
import { sha256Hex } from "./security.js";
import { body, parseJsonBody, text } from "./validation.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const RECONCILE_AFTER_MINUTES = 10;
export const RECONCILE_WITHIN_HOURS = 48;
export const RECONCILE_FRESH_MINUTES = 90;
const RECONCILE_BATCH = 20;
const UNPAID_RECHECK_MINUTES = 30;
const REFUSED_RECHECK_MINUTES = 6 * 60;
const FAILURE_RETRY_MINUTES = 15;
const FAILURE_RETRY_MAX_MINUTES = 2 * 60;
const FAILING_ALERT_AFTER = 3;
const ON_DEMAND_GAP_MS = 10_000;
const RECONCILE_EVENT = "payment.succeeded";
const UNPAID_STATUSES = ["checkout_created", "payment_failed"];
const UNPAID_STATUS_SQL = UNPAID_STATUSES.map((status) => `'${status}'`).join(", ");

const CheckPaymentBody = body({ reportId: text(140) });

const loadDodoWebhooks = () => import("../routes/billing/dodo-webhooks.js");

/** @typedef {"unpaid" | "unlocked" | "applied" | "already_paid" | "refused" | "failed"} ReconcileOutcome
 */

/** @typedef {{ id: string, status: string, paid_at: string | null, checkout_session_id: string | null, payment_id: string | null }} ReconcileRow
 */

/** @param {any} env
 * @returns {boolean}
 */
export const dodoApiReady = (env) => Boolean(dodoApiKey(env) && dodoBaseUrl(env));

/** @param {number} ms
 * @returns {string}
 */
const isoAt = (ms) => new Date(ms).toISOString();

/** @param {string} alias
 * @param {number} [now]
 * @returns {{ sql: string, values: string[] }} a condition that is true when an order may get the "finish your checkout" email: it has no Dodo checkout to ask about, or reconciliation asked Dodo recently and the order was unpaid
 */
export function reconciledUnpaidCondition(alias, now = Date.now()) {
  return {
    sql: `(COALESCE(${alias}.checkout_session_id, '') = '' OR EXISTS (SELECT 1 FROM payment_reconcile_checks rc
      WHERE rc.fix_request_id = ${alias}.id AND rc.outcome = 'unpaid' AND rc.checked_at >= ?))`,
    values: [isoAt(now - RECONCILE_FRESH_MINUTES * MINUTE_MS)]
  };
}

/** @param {any} env
 * @param {number} now
 * @returns {Promise<ReconcileRow[]>}
 */
async function dueOrders(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT f.id, f.status, f.paid_at, f.checkout_session_id, f.payment_id
       FROM fix_requests f LEFT JOIN payment_reconcile_checks c ON c.fix_request_id = f.id
      WHERE f.paid_at IS NULL AND f.status IN (${UNPAID_STATUS_SQL})
        AND COALESCE(f.checkout_session_id, '') != ''
        AND f.checkout_created_at <= ? AND f.checkout_created_at >= ?
        AND (c.next_check_at IS NULL OR c.next_check_at <= ?)
      ORDER BY COALESCE(c.next_check_at, ''), f.checkout_created_at
      LIMIT ${RECONCILE_BATCH}`
  )
    .bind(isoAt(now - RECONCILE_AFTER_MINUTES * MINUTE_MS), isoAt(now - RECONCILE_WITHIN_HOURS * HOUR_MS), isoAt(now))
    .all();
  return results;
}

/** @param {any} env
 * @param {number} now
 * @returns {Promise<number>}
 */
const waitingOrders = (env, now) =>
  countRows(
    env,
    "fix_requests",
    `paid_at IS NULL AND status IN (${UNPAID_STATUS_SQL}) AND COALESCE(checkout_session_id, '') != ''
      AND checkout_created_at <= ? AND checkout_created_at >= ?`,
    [isoAt(now - RECONCILE_AFTER_MINUTES * MINUTE_MS), isoAt(now - RECONCILE_WITHIN_HOURS * HOUR_MS)]
  );

/** @param {any} env
 * @param {string} fixRequestId
 * @param {{ outcome: ReconcileOutcome, paymentId?: string, error?: string, nextCheckMinutes: number }} check
 * @param {number} now
 */
async function recordCheck(env, fixRequestId, { outcome, paymentId = "", error = "", nextCheckMinutes }, now) {
  const failed = outcome === "failed";
  const previous = await env.WAITLIST_DB.prepare(
    `SELECT failures FROM payment_reconcile_checks WHERE fix_request_id = ?`
  )
    .bind(fixRequestId)
    .first();
  const failures = failed ? Number(previous?.failures || 0) + 1 : 0;
  const retryMinutes = failed
    ? Math.min(FAILURE_RETRY_MINUTES * 2 ** (failures - 1), FAILURE_RETRY_MAX_MINUTES)
    : nextCheckMinutes;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO payment_reconcile_checks
       (fix_request_id, outcome, payment_id, checks, failures, last_error, checked_at, next_check_at, unlocked_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)
     ON CONFLICT(fix_request_id) DO UPDATE SET outcome = excluded.outcome,
       payment_id = COALESCE(NULLIF(excluded.payment_id, ''), payment_reconcile_checks.payment_id),
       checks = payment_reconcile_checks.checks + 1, failures = excluded.failures, last_error = excluded.last_error,
       checked_at = excluded.checked_at, next_check_at = excluded.next_check_at,
       unlocked_at = COALESCE(payment_reconcile_checks.unlocked_at, excluded.unlocked_at)`
  )
    .bind(
      fixRequestId,
      outcome,
      paymentId,
      failures,
      String(error || "").slice(0, 300),
      isoAt(now),
      isoAt(now + retryMinutes * MINUTE_MS),
      outcome === "unlocked" ? isoAt(now) : null
    )
    .run();
}

/** @param {any} env
 * @param {string} id
 * @returns {Promise<ReconcileRow | null>}
 */
const orderById = (env, id) =>
  id
    ? env.WAITLIST_DB.prepare(
        `SELECT id, status, paid_at, checkout_session_id, payment_id FROM fix_requests WHERE id = ?`
      )
        .bind(id)
        .first()
    : Promise.resolve(null);

/** @param {any} env
 * @param {ReconcileRow} row
 * @returns {Promise<{ paid: false, paymentId: string } | { paid: true, paymentId: string, payload: Record<string, unknown> }>}
 */
async function askDodo(env, row) {
  const sessionId = String(row.checkout_session_id || "");
  const session = await dodoCall(env, `/checkouts/${encodeURIComponent(sessionId)}`);
  const paymentId = String(session.payment_id || "");
  if (!paymentId) return { paid: false, paymentId: "" };
  const payload = await dodoCall(env, `/payments/${encodeURIComponent(paymentId)}`);
  const status = String(payload.status || "").toLowerCase();
  return PAID_STATUSES.has(status) ? { paid: true, paymentId, payload } : { paid: false, paymentId };
}

/** @param {any} env
 * @param {any} ctx
 * @param {ReconcileRow} row
 * @param {number} [now]
 * @returns {Promise<ReconcileOutcome>}
 */
export async function reconcileOrder(env, ctx, row, now = Date.now()) {
  /** @param {ReconcileOutcome} outcome @param {{ paymentId?: string, error?: string, nextCheckMinutes?: number }} [extra] */
  const finish = async (outcome, extra = {}) => {
    await recordCheck(env, row.id, { nextCheckMinutes: UNPAID_RECHECK_MINUTES, ...extra, outcome }, now);
    return outcome;
  };
  let answer;
  try {
    answer = await askDodo(env, row);
  } catch (error) {
    console.error("Payment reconcile: Dodo lookup failed", {
      fixRequestId: row.id,
      error: /** @type {Error | undefined} */ (error)?.message
    });
    return finish("failed", { error: `dodo_lookup: ${/** @type {Error | undefined} */ (error)?.message || "failed"}` });
  }
  if (!answer.paid) return finish("unpaid", { paymentId: answer.paymentId });

  const current = await env.WAITLIST_DB.prepare(`SELECT paid_at FROM fix_requests WHERE id = ?`).bind(row.id).first();
  if (current?.paid_at) return finish("already_paid", { paymentId: answer.paymentId });

  const payment = extractDodoPayment(answer.payload);
  if (!payment.checkoutSessionId) payment.checkoutSessionId = String(row.checkout_session_id || "");
  const webhookId = `reconcile:${payment.paymentId || answer.paymentId}`;
  const payloadHash = await sha256Hex(
    JSON.stringify([RECONCILE_EVENT, payment.paymentId, payment.checkoutSessionId, payment.amount, payment.currency])
  );
  const { applyDodoEvent } = await loadDodoWebhooks();
  const applied = await applyDodoEvent(env, ctx, {
    webhookId,
    eventType: RECONCILE_EVENT,
    payment,
    subscription: null,
    payloadHash,
    payloadText: JSON.stringify({ type: RECONCILE_EVENT, source: "reconcile", data: answer.payload })
  });
  const paymentId = payment.paymentId || answer.paymentId;
  if (applied.reserved.duplicate) {
    const after = await env.WAITLIST_DB.prepare(`SELECT paid_at FROM fix_requests WHERE id = ?`).bind(row.id).first();
    return after?.paid_at
      ? finish("already_paid", { paymentId })
      : finish("refused", { paymentId, error: "ledger_already_settled", nextCheckMinutes: REFUSED_RECHECK_MINUTES });
  }
  if (applied.reserved.conflict || applied.reserved.inFlight || applied.failed) {
    const reason = applied.failed ? "fulfilment_failed" : applied.reserved.conflict ? "ledger_conflict" : "in_flight";
    return finish("failed", { paymentId, error: reason });
  }
  const result = applied.result || {};
  if (result.paid) {
    console.warn("Payment reconcile unlocked an order whose Dodo webhook had not arrived", {
      fixRequestId: row.id,
      paymentId
    });
    return finish("unlocked", { paymentId });
  }
  if (result.ok) return finish("applied", { paymentId, error: String(result.reason || "") });
  return finish("refused", {
    paymentId,
    error: String(result.reason || "not_applied"),
    nextCheckMinutes: REFUSED_RECHECK_MINUTES
  });
}

/** @param {any} env
 * @param {{ ctx?: any, now?: number }} [options]
 * @returns {Promise<{ checked: number, outcomes: Record<string, number>, blocked?: string, waiting?: number }>}
 */
export async function runPaymentReconcile(env, { ctx = null, now = Date.now() } = {}) {
  if (!dodoApiReady(env)) {
    const waiting = await waitingOrders(env, now);
    if (waiting) {
      console.error("Payment reconcile cannot run: the Dodo API key or environment is not set", { waiting });
    }
    return { checked: 0, outcomes: {}, blocked: "dodo_api_not_configured", waiting };
  }
  /** @type {Record<string, number>} */
  const outcomes = {};
  const rows = await dueOrders(env, now);
  for (const row of rows) {
    const outcome = await reconcileOrder(env, ctx, row, now);
    outcomes[outcome] = (outcomes[outcome] || 0) + 1;
  }
  if (rows.length) console.log("Payment reconcile", { checked: rows.length, outcomes });
  return { checked: rows.length, outcomes };
}

/** @param {Request} request
 * @param {any} env
 * @param {any} ctx
 * @returns {Promise<Response>}
 */
export async function checkFixPackPayment(request, env, ctx) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, CheckPaymentBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const reportId = parsed.data.reportId;
  const latest = await env.WAITLIST_DB.prepare(
    `SELECT id FROM fix_requests WHERE report_id = ? AND owner_email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(reportId, access.ownerEmail)
    .first();
  /** @returns {Promise<ReconcileRow | null>} */
  const load = () => orderById(env, String(latest?.id || ""));
  const row = await load();
  if (!row?.id) return jsonNoStore({ error: "Order not found." }, 404);
  /** @param {ReconcileRow} order @param {Record<string, unknown>} [extra] */
  const reply = (order, extra = {}) => jsonNoStore({ paid: Boolean(order.paid_at), status: order.status, ...extra });
  if (row.paid_at || !UNPAID_STATUSES.includes(row.status) || !row.checkout_session_id) {
    return reply(row, { checked: false });
  }
  if (!dodoApiReady(env)) {
    console.error("Payment reconcile cannot run: the Dodo API key or environment is not set", { fixRequestId: row.id });
    return reply(row, { checked: false });
  }
  const now = Date.now();
  const last = await env.WAITLIST_DB.prepare(`SELECT checked_at FROM payment_reconcile_checks WHERE fix_request_id = ?`)
    .bind(row.id)
    .first();
  if (last?.checked_at && Date.parse(last.checked_at) > now - ON_DEMAND_GAP_MS) {
    return reply(row, { checked: false });
  }
  const outcome = await reconcileOrder(env, ctx, row, now);
  return reply((await load()) || row, { checked: true, outcome });
}

/** @param {any} env
 * @param {number} [now]
 * @returns {Promise<{ apiReady: boolean, waiting: number, unlocked24h: number, failing: number, rejectedWebhooksHour: number, rejectedByReasonHour: Record<string, number>, rejectedWebhooks24h: number, rejectedByReason24h: Record<string, number> }>}
 */
export async function paymentReconcileSnapshot(env, now = Date.now()) {
  const [waiting, unlocked24h, failing, hour, day] = await Promise.all([
    waitingOrders(env, now),
    countRows(env, "payment_reconcile_checks", "unlocked_at >= ?", [isoAt(now - 24 * HOUR_MS)]),
    countRows(env, "payment_reconcile_checks", "outcome = 'failed' AND failures >= ?", [FAILING_ALERT_AFTER]),
    rejectedDodoWebhooks(env, 1, now),
    rejectedDodoWebhooks(env, 24, now)
  ]);
  return {
    apiReady: dodoApiReady(env),
    waiting,
    unlocked24h,
    failing,
    rejectedWebhooksHour: hour.total,
    rejectedByReasonHour: hour.byReason,
    rejectedWebhooks24h: day.total,
    rejectedByReason24h: day.byReason
  };
}

/** @param {Record<string, number>} byReason
 * @returns {string}
 */
const reasonList = (byReason) =>
  Object.entries(byReason)
    .map(([reason, count]) => `${reason.replace(/_/g, " ")} ${count}`)
    .join(", ");

/** @param {any} env
 * @param {number} [now]
 * @returns {Promise<{ key: string, line: string }[]>}
 */
export async function paymentReconcileAlerts(env, now = Date.now()) {
  const snapshot = await paymentReconcileSnapshot(env, now);
  const conditions = [];
  if (snapshot.rejectedWebhooksHour >= REJECTED_WEBHOOK_ALERT_PER_HOUR) {
    conditions.push({
      key: "webhook-rejected",
      line: `${snapshot.rejectedWebhooksHour} Dodo webhook(s) were rejected in the last hour (${reasonList(snapshot.rejectedByReasonHour)}). Check that DODO_SEOFIXKIT_WEBHOOK_SECRET matches the Dodo dashboard. Paid orders are unlocked by reconciliation until it is fixed.`
    });
  }
  if (snapshot.unlocked24h > 0) {
    conditions.push({
      key: "payment-reconciled",
      line: `${snapshot.unlocked24h} paid order(s) were unlocked by reconciliation in the last 24 hours because their Dodo webhook did not arrive. Check the webhook endpoint and its delivery log in the Dodo dashboard.`
    });
  }
  if (!snapshot.apiReady && snapshot.waiting > 0) {
    conditions.push({
      key: "payment-reconcile-blocked",
      line: `${snapshot.waiting} open checkout(s) cannot be checked with Dodo because the Dodo API key or environment is not set. Their checkout reminder emails are held until they are checked.`
    });
  }
  if (snapshot.failing > 0) {
    conditions.push({
      key: "payment-reconcile-failing",
      line: `${snapshot.failing} open checkout(s) failed their Dodo payment check ${FAILING_ALERT_AFTER} or more times in a row. Reconciliation keeps retrying them.`
    });
  }
  return conditions;
}
