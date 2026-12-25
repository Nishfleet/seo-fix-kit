import { dodoApiKey, dodoBaseUrl } from "../../shared/dodo.js";
import { PRICE_TIERS, planProductIds as regionalProductIds, regionalEnvName } from "../../shared/regional-pricing.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { CANCEL_REASON_CATEGORY, CANCEL_REASONS, cancelCategory, UNCLASSIFIED } from "../../shared/cancel-reasons.js";
import { safeFetch } from "../../shared/url-safety.js";

const DAY = 86_400_000;
const PLAN_KEYS = [OFFER_KEYS.AGENCY_WORKSPACE, OFFER_KEYS.MONITORING];
/** @type {Record<string, string>} */
const PLAN_NAMES = { [OFFER_KEYS.MONITORING]: "Pro", [OFFER_KEYS.AGENCY_WORKSPACE]: "Agency Workspace" };

export const READ_ONLY_GRACE_DAYS = 14;
export const PAUSE_MONTHS = [1, 2, 3];
export const DUNNING_FOLLOW_UP_DAYS = [3, 7];
export const RENEWAL_NOTICE_DAYS = { min: 25, max: 35 };

export { CANCEL_REASONS };

/** @type {Record<string, string>} */
const DODO_FEEDBACK = {
  price: "too_expensive",
  missing: "missing_features",
  unused: "unused",
  done: "unused",
  switched: "switched_service",
  effort: "other",
  risk: "other",
  other: "other"
};

/** @param {string} offerKey @returns {string} */
export function planName(offerKey) {
  return PLAN_NAMES[offerKey] || "plan";
}

/** @param {string | null | undefined} text @returns {any} */
function parseDetail(text) {
  try {
    return JSON.parse(text || "{}") || {};
  } catch {
    return {};
  }
}

/** @param {{ event?: unknown, detail_json?: string | null, to_status?: unknown }} [row] @returns {string} */
export function lifecycleEventKind(row = {}) {
  const event = String(row.event || "");
  const detail = parseDetail(row.detail_json);
  const eventType = String(detail.eventType || detail.shopifyStatus || "").toLowerCase();
  if (event === "subscription_active") return "active";
  if (event === "subscription_unchanged") return eventType === "subscription.past_due" ? "past_due" : "";
  if (event !== "subscription_inactive") return "";
  const status = String(row.to_status || "").toLowerCase();
  /** @param {string} text */
  const pick = (text) =>
    /on_hold|frozen/.test(text)
      ? "on_hold"
      : /fail|declined/.test(text)
        ? "failed"
        : /paus/.test(text)
          ? "paused"
          : /expired/.test(text)
            ? "expired"
            : /cancel/.test(text)
              ? "cancelled"
              : "";
  return pick(status) || pick(eventType);
}

/** @typedef {{ id: string, offerKey: string, since: string, provider: string, state?: string }} LifecycleMark */

/** @param {any[]} [events]
 * @returns {{ issue: LifecycleMark | null, paused: LifecycleMark | null, ended: LifecycleMark | null }}
 */
export function lifecycleStateFromEvents(events = []) {
  /** @type {LifecycleMark | null} */
  let issue = null;
  /** @type {LifecycleMark | null} */
  let paused = null;
  /** @type {LifecycleMark | null} */
  let ended = null;
  for (const row of [...events].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    const kind = lifecycleEventKind(row);
    if (!kind) continue;
    const mark = {
      id: row.id || "",
      offerKey: row.offer_key || "",
      since: row.created_at || "",
      provider: parseDetail(row.detail_json).provider === "shopify" ? "shopify" : "dodo"
    };
    if (kind === "active") {
      issue = null;
      paused = null;
      ended = null;
    } else if (kind === "past_due" || kind === "on_hold" || kind === "failed") {
      issue =
        issue && issue.offerKey === mark.offerKey
          ? { .../** @type {LifecycleMark} */ (issue), state: kind, provider: mark.provider }
          : { ...mark, state: kind };
      paused = null;
      ended = null;
    } else if (kind === "paused") {
      issue = null;
      paused = mark;
      ended = null;
    } else {
      issue = null;
      paused = null;
      ended = { ...mark, state: kind };
    }
  }
  return { issue, paused, ended };
}

export function pickSaveOffer({
  reason = "",
  offerKey = "",
  interval = "month",
  yearlyAvailable = false,
  downgradeAvailable = false,
  pauseOn = false,
  discountPercent = 0
} = {}) {
  const pause = pauseOn ? { kind: /** @type {const} */ ("pause") } : null;
  const category = CANCEL_REASON_CATEGORY[reason];
  if (category === "price") {
    if (offerKey === OFFER_KEYS.AGENCY_WORKSPACE && downgradeAvailable) return { kind: "downgrade" };
    if (interval !== "year" && yearlyAvailable) return { kind: "yearly" };
    if (discountPercent > 0) return { kind: "discount", percent: discountPercent };
    return pause;
  }
  if (category === "value") return pause || { kind: "help", topic: "value" };
  if (category === "effort" || category === "risk") return { kind: "help", topic: category };
  return null;
}

/** @param {Partial<Env>} [env] @returns {number} */
export function saveDiscountPercent(env = {}) {
  const value = Number(env.SEOFIXKIT_SAVE_DISCOUNT_PERCENT || 0);
  return Number.isInteger(value) && value > 0 && value <= 50 ? value : 0;
}

/** @param {Partial<Env>} [env] @returns {number} */
export function winBackDiscountPercent(env = {}) {
  const value = Number(env.SEOFIXKIT_WINBACK_DISCOUNT_PERCENT || 0);
  return Number.isInteger(value) && value > 0 && value <= 50 ? value : 0;
}

/** @param {Partial<Env>} [env] @returns {boolean} */
export function pauseOfferOn(env = {}) {
  return String(env.SEOFIXKIT_PAUSE_OFFER || "true").toLowerCase() !== "false";
}

/** @param {Partial<Env>} [env] @returns {boolean} */
export function dodoRetentionReady(env = {}) {
  return Boolean(dodoApiKey(env) && dodoBaseUrl(env));
}

/** @type {Record<string, { month: string, year: string }>} */
const PLAN_ENV = {
  [OFFER_KEYS.MONITORING]: {
    month: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ID",
    year: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID"
  },
  [OFFER_KEYS.AGENCY_WORKSPACE]: {
    month: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ID",
    year: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID"
  }
};

/** @param {Partial<Env> | null | undefined} env @param {string} name @returns {string} */
const envText = (env, name) => String(env?.[/** @type {keyof Env} */ (name)] || "").trim();

/** @param {Partial<Env>} [env] @param {string} [offerKey] @returns {{ month: string[], year: string[] }} */
export function planProductIds(env = {}, offerKey = "") {
  const names = PLAN_ENV[offerKey] || PLAN_ENV[OFFER_KEYS.MONITORING];
  return { month: regionalProductIds(env, names.month), year: regionalProductIds(env, names.year) };
}

/** @param {Partial<Env>} [env] @returns {string[]} */
export function allPlanProductIds(env = {}) {
  return PLAN_KEYS.flatMap((key) => Object.values(planProductIds(env, key)).flat());
}

/** @param {Partial<Env>} env @param {string} productId @returns {string} */
export function planForProduct(env, productId) {
  return PLAN_KEYS.find((key) => Object.values(planProductIds(env, key)).flat().includes(productId)) || "";
}

/** @param {Partial<Env>} env @param {string} offerKey @param {string} productId @returns {"year" | "month"} */
export function intervalForProduct(env, offerKey, productId) {
  return productId && planProductIds(env, offerKey).year.includes(productId) ? "year" : "month";
}

/** @param {Partial<Env>} env @param {string} productId @returns {string | undefined} */
function productTier(env, productId) {
  const names = Object.values(PLAN_ENV).flatMap((plan) => [plan.month, plan.year]);
  return Object.keys(PRICE_TIERS).find(
    (tier) => productId && names.some((name) => envText(env, regionalEnvName(name, tier)) === productId)
  );
}

/** @param {Partial<Env>} env @param {string} offerKey @param {"month" | "year"} interval @param {string} [currentProductId]
 * @returns {string}
 */
export function matchingProductId(env, offerKey, interval, currentProductId = "") {
  const names = PLAN_ENV[offerKey] || PLAN_ENV[OFFER_KEYS.MONITORING];
  const tier = productTier(env, currentProductId);
  const base = envText(env, names[interval]);
  if (!base) return "";
  return (tier && envText(env, regionalEnvName(names[interval], tier))) || base;
}

/** @param {{ interval?: string, periodEnd?: string, createdAt?: string, now?: Date }} [subscription] @returns {string} */
export function renewalNoticeKey({ interval = "month", periodEnd = "", createdAt = "", now = new Date() } = {}) {
  const today = now.getTime();
  if (interval === "year") {
    const end = Date.parse(periodEnd);
    if (!Number.isFinite(end)) return "";
    const days = (end - today) / DAY;
    return days >= RENEWAL_NOTICE_DAYS.min && days <= RENEWAL_NOTICE_DAYS.max
      ? `year:${new Date(end).toISOString().slice(0, 10)}`
      : "";
  }
  const start = Date.parse(createdAt);
  if (!Number.isFinite(start) || start > today) return "";
  const age = (today - start) / DAY;
  const year = Math.ceil(age / 365) || 1;
  const days = year * 365 - age;
  return days >= RENEWAL_NOTICE_DAYS.min && days <= RENEWAL_NOTICE_DAYS.max ? `month:${year}` : "";
}

/** @param {string} since @param {Date} [now] @returns {number} */
export function dunningFollowUpDay(since, now = new Date()) {
  const start = Date.parse(since);
  if (!Number.isFinite(start)) return 0;
  const days = (now.getTime() - start) / DAY;
  return [...DUNNING_FOLLOW_UP_DAYS].reverse().find((day) => days >= day && days < day + 3) || 0;
}

/** @param {string | number | Date} iso @param {number} months @returns {string} */
export function addMonths(iso, months) {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString();
}

/** @typedef {{ fetchImpl?: (input: string, init?: RequestInit) => Promise<Response> }} DodoCallOptions */

/** @param {Partial<Env>} env
 * @param {string} path
 * @param {DodoCallOptions & { method?: string, body?: unknown }} [options]
 * @returns {Promise<any>}
 */
export async function dodoCall(env, path, { method = "GET", body, fetchImpl = safeFetch } = {}) {
  const response = await fetchImpl(`${dodoBaseUrl(env)}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${dodoApiKey(env)}`,
      ...(body ? { "content-type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(
      new Error(payload?.message || `Dodo ${method} ${path.split("/")[1]} failed (${response.status}).`),
      {
        status: response.status
      }
    );
  }
  return payload || {};
}

/** @param {string} id @returns {string} */
const subscriptionPath = (id) => `/subscriptions/${encodeURIComponent(id)}`;

/** @param {Partial<Env>} env @param {string} subscriptionId @param {DodoCallOptions} [options] */
export async function fetchDodoSubscription(env, subscriptionId, options = {}) {
  const payload = await dodoCall(env, subscriptionPath(subscriptionId), options);
  return {
    status: String(payload.status || "").toLowerCase(),
    cancelAtPeriodEnd: Boolean(payload.cancel_at_next_billing_date),
    nextBillingDate: String(payload.next_billing_date || ""),
    amountMinor: Number.isFinite(payload.recurring_pre_tax_amount) ? payload.recurring_pre_tax_amount : null,
    currency: String(payload.currency || ""),
    taxInclusive: Boolean(payload.tax_inclusive),
    productId: String(payload.product_id || ""),
    scheduledChange: payload.scheduled_change?.product_id
      ? {
          productId: String(payload.scheduled_change.product_id),
          effectiveAt: String(payload.scheduled_change.effective_at || "")
        }
      : null,
    interval: String(payload.payment_frequency_interval || "").toLowerCase()
  };
}

/** @param {Partial<Env>} env @param {string} id @param {DodoCallOptions} [options] @returns {Promise<any>} */
export const pauseDodoSubscription = (env, id, options = {}) =>
  dodoCall(env, subscriptionPath(id), { ...options, method: "PATCH", body: { status: "paused" } });

/** @param {Partial<Env>} env @param {string} id @param {DodoCallOptions} [options] @returns {Promise<any>} */
export const resumeDodoSubscription = (env, id, options = {}) =>
  dodoCall(env, subscriptionPath(id), { ...options, method: "PATCH", body: { status: "active" } });

/** @param {Partial<Env>} env @param {string} id @param {{ reason?: string, comment?: string }} [feedback] @param {DodoCallOptions} [options]
 * @returns {Promise<any>}
 */
export const scheduleDodoCancel = (env, id, { reason = "", comment = "" } = {}, options = {}) =>
  dodoCall(env, subscriptionPath(id), {
    ...options,
    method: "PATCH",
    body: {
      cancel_at_next_billing_date: true,
      cancel_reason: "cancelled_by_customer",
      ...(DODO_FEEDBACK[reason] ? { cancellation_feedback: DODO_FEEDBACK[reason] } : {}),
      ...(comment ? { cancellation_comment: comment.slice(0, 500) } : {})
    }
  });

/** @param {Partial<Env>} env @param {string} id @param {{ reason?: string, comment?: string }} [feedback] @param {DodoCallOptions} [options]
 * @returns {Promise<any>}
 */
export const cancelDodoNow = (env, id, { reason = "", comment = "" } = {}, options = {}) =>
  dodoCall(env, subscriptionPath(id), {
    ...options,
    method: "PATCH",
    body: {
      status: "cancelled",
      cancel_reason: "cancelled_by_customer",
      ...(DODO_FEEDBACK[reason] ? { cancellation_feedback: DODO_FEEDBACK[reason] } : {}),
      ...(comment ? { cancellation_comment: comment.slice(0, 500) } : {})
    }
  });

/** @param {Partial<Env>} env @param {string} id @param {DodoCallOptions} [options] @returns {Promise<any>} */
export const undoDodoCancel = (env, id, options = {}) =>
  dodoCall(env, subscriptionPath(id), { ...options, method: "PATCH", body: { cancel_at_next_billing_date: false } });

/** @typedef {{ productId: string, discountCodes?: string[], effectiveAt?: string, proration?: string, onPaymentFailure?: string }} PlanChange */

/** @param {PlanChange} change */
const changePlanBody = ({
  productId,
  discountCodes,
  effectiveAt = "next_billing_date",
  proration,
  onPaymentFailure
}) => ({
  product_id: productId,
  quantity: 1,
  proration_billing_mode: proration || (effectiveAt === "immediately" ? "prorated_immediately" : "do_not_bill"),
  effective_at: effectiveAt,
  ...(discountCodes ? { discount_codes: discountCodes } : {}),
  ...(onPaymentFailure ? { on_payment_failure: onPaymentFailure } : {})
});

/** @param {Partial<Env>} env @param {string} id @param {PlanChange} change @param {DodoCallOptions} [options] @returns {Promise<any>} */
export const changeDodoPlan = (env, id, change, options = {}) =>
  dodoCall(env, `${subscriptionPath(id)}/change-plan`, { ...options, method: "POST", body: changePlanBody(change) });

/** @param {Partial<Env>} env @param {string} id @param {PlanChange} change @param {DodoCallOptions} [options] */
export async function previewDodoPlanChange(env, id, change, options = {}) {
  const payload = await dodoCall(env, `${subscriptionPath(id)}/change-plan/preview`, {
    ...options,
    method: "POST",
    body: changePlanBody(change)
  });
  const summary = payload?.immediate_charge?.summary || {};
  const plan = payload?.new_plan || {};
  return {
    amountMinor: Number.isFinite(summary.total_amount) ? summary.total_amount : null,
    currency: String(summary.currency || plan.currency || ""),
    nextAmountMinor: Number.isFinite(plan.recurring_pre_tax_amount) ? plan.recurring_pre_tax_amount : null,
    nextBillingDate: String(plan.next_billing_date || "")
  };
}

/** @param {number} minor @param {string} currency @returns {string} */
export function moneyLabel(minor, currency) {
  if (!Number.isFinite(minor) || !currency) return "";
  try {
    const format = new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() });
    return format.format(minor / 10 ** /** @type {number} */ (format.resolvedOptions().maximumFractionDigits));
  } catch {
    return "";
  }
}

/** @param {Partial<Env>} env
 * @param {{ percent: number, name: string, productIds: string[], ownerEmail: string, kind: string, cycles?: number }} discount
 * @param {DodoCallOptions} [options]
 * @returns {Promise<string>}
 */
export async function createDodoPercentDiscount(
  env,
  { percent, name, productIds, ownerEmail, kind, cycles = 1 },
  options = {}
) {
  const payload = await dodoCall(env, "/discounts", {
    ...options,
    method: "POST",
    body: {
      amount: percent * 100,
      type: "percentage",
      name,
      usage_limit: 1,
      restricted_to: productIds.filter(Boolean),
      subscription_cycles: cycles,
      expires_at: new Date(Date.now() + 60 * DAY).toISOString(),
      metadata: { owner_email: ownerEmail, retention_kind: kind }
    }
  });
  if (!payload.code) throw new Error("Dodo discount has no code.");
  return String(payload.code);
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<Record<string, any> | null>} */
export async function currentPlanRow(env, ownerEmail) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, offer_key, status, provider, product_id, subscription_id, current_period_end, created_at, revoked_at
       FROM offer_entitlements
      WHERE owner_email = ? AND offer_key IN (?, ?) AND provider IN ('dodo', 'shopify')
        AND subscription_id IS NOT NULL AND subscription_id != ''
      ORDER BY (revoked_at IS NULL) DESC, (status = 'active') DESC, updated_at DESC LIMIT 4`
  )
    .bind(ownerEmail, ...PLAN_KEYS)
    .all();
  if (!results.length) return null;
  return [.../** @type {Array<Record<string, any>>} */ (results)].sort(
    (a, b) =>
      Number(Boolean(a.revoked_at)) - Number(Boolean(b.revoked_at)) ||
      PLAN_KEYS.indexOf(a.offer_key) - PLAN_KEYS.indexOf(b.offer_key)
  )[0];
}

/** @param {Env} env @param {string} ownerEmail @param {string} sinceIso */
export async function ownerLifecycleEvents(env, ownerEmail, sinceIso) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, offer_key, event, from_status, to_status, detail_json, created_at FROM offer_entitlement_events
      WHERE owner_email = ? AND offer_key IN (?, ?) AND created_at >= ?
        AND event IN ('subscription_active', 'subscription_inactive', 'subscription_unchanged')
      ORDER BY created_at LIMIT 200`
  )
    .bind(ownerEmail, ...PLAN_KEYS, sinceIso)
    .all();
  return results;
}

export const SAVE_OFFER_COOLDOWN_DAYS = 365;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {Date} [now]
 * @returns {Promise<Set<string>>}
 */
export async function usedSaveOffers(env, ownerEmail, now = new Date()) {
  const since = new Date(now.getTime() - SAVE_OFFER_COOLDOWN_DAYS * DAY).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT offer FROM retention_actions
      WHERE owner_email = ? AND outcome = 'saved' AND offer != '' AND created_at >= ?`
  )
    .bind(ownerEmail, since)
    .all();
  return new Set(results.map((row) => String(row.offer)));
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} nowIso
 */
export async function resolveOpenPauses(env, ownerEmail, nowIso) {
  await env.WAITLIST_DB.prepare(
    `UPDATE retention_actions SET resolved_at = ?
      WHERE owner_email = ? AND offer = 'pause' AND outcome = 'saved' AND resolved_at IS NULL`
  )
    .bind(nowIso, ownerEmail)
    .run();
}

/** @param {Env} env @param {string} ownerEmail */
export async function openPause(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(
    `SELECT id, offer_key, subscription_id, resume_at FROM retention_actions
      WHERE owner_email = ? AND offer = 'pause' AND outcome = 'saved' AND resolved_at IS NULL
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {string} sinceIso */
export async function latestCancelReason(env, ownerEmail, sinceIso) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT reason FROM (
       SELECT reason, created_at AS at FROM retention_actions
        WHERE owner_email = ? AND outcome = 'cancel_scheduled' AND reason != '' AND created_at >= ?
       UNION ALL
       SELECT reason, answered_at AS at FROM cancel_feedback WHERE owner_email = ? AND answered_at >= ?
     ) ORDER BY at DESC LIMIT 1`
  )
    .bind(ownerEmail, sinceIso, ownerEmail, sinceIso)
    .first();
  return row?.reason || "";
}

/** @param {Env} env
 * @param {{ ownerEmail: string, offerKey: string, subscriptionId: string, reason?: string, comment?: string, offer?: string,
 *   offerShown?: string, outcome: string, resumeAt?: string | null, discountCode?: string | null, now: string }} row
 * @returns {Promise<string>}
 */
export async function recordRetentionAction(env, row) {
  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO retention_actions
       (id, owner_email, offer_key, subscription_id, reason, reason_category, comment, offer, offer_shown, outcome,
        resume_at, discount_code, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      row.ownerEmail,
      row.offerKey,
      row.subscriptionId,
      row.reason || "",
      row.reason || row.comment
        ? cancelCategory(row.reason, row.comment)
        : row.outcome === "cancel_scheduled"
          ? UNCLASSIFIED
          : "",
      (row.comment || "").slice(0, 1000),
      row.offer || "",
      row.offerShown || "",
      row.outcome,
      row.resumeAt || null,
      row.discountCode || null,
      row.now
    )
    .run();
  return id;
}

/** @param {Env} env @param {{ now?: Date } & DodoCallOptions} [options] @returns {Promise<string[]>} */
export async function resumeDuePauses(env, { now = new Date(), fetchImpl } = {}) {
  if (!dodoRetentionReady(env)) return [];
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT r.id, r.owner_email, r.subscription_id,
            EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.subscription_id = r.subscription_id
              AND e.status = 'paused') AS still_paused
       FROM retention_actions r
      WHERE r.offer = 'pause' AND r.outcome = 'saved' AND r.resolved_at IS NULL AND r.resume_at <= ?
      ORDER BY r.resume_at LIMIT 25`
  )
    .bind(now.toISOString())
    .all();
  /** @type {string[]} */
  const resumed = [];
  for (const row of /** @type {Array<{ id: string, owner_email: string, subscription_id: string, still_paused: unknown }>} */ (
    results
  )) {
    if (!Number(row.still_paused)) {
      await env.WAITLIST_DB.prepare("UPDATE retention_actions SET resolved_at = ? WHERE id = ?")
        .bind(now.toISOString(), row.id)
        .run();
      continue;
    }
    try {
      await resumeDodoSubscription(env, row.subscription_id, fetchImpl ? { fetchImpl } : {});
      await env.WAITLIST_DB.prepare("UPDATE retention_actions SET resolved_at = ? WHERE id = ?")
        .bind(now.toISOString(), row.id)
        .run();
      resumed.push(row.owner_email);
    } catch (error) {
      console.error(
        "Paused plan did not resume",
        /** @type {{ message?: unknown } | null | undefined} */ (error)?.message
      );
    }
  }
  return resumed;
}

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {string | null | undefined} reportId @param {Date} [now]
 * @returns {Promise<boolean>}
 */
export async function readOnlyGraceCovers(env, ownerEmail, reportId, now = new Date()) {
  if (!ownerEmail || !reportId) return false;
  const graceStart = new Date(now.getTime() - READ_ONLY_GRACE_DAYS * DAY).toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS ok FROM offer_entitlements e
       JOIN audit_reports r ON r.id = ? AND r.owner_email = e.owner_email
      WHERE e.owner_email = ? AND e.offer_key IN (?, ?) AND e.revoked_at IS NOT NULL
        AND r.created_at >= e.created_at AND r.created_at <= e.revoked_at
        AND (e.status = 'paused' OR (e.status IN ('cancelled', 'canceled', 'expired', 'inactive') AND e.revoked_at >= ?))
      LIMIT 1`
  )
    .bind(reportId, ownerEmail, ...PLAN_KEYS, graceStart)
    .first();
  return Boolean(row);
}

/** @param {Env} env @param {string} ownerEmail @param {string} productId @param {Date} [now] */
export async function winBackCheckoutCode(env, ownerEmail, productId, now = new Date()) {
  const plans = allPlanProductIds(env);
  if (!ownerEmail || !productId || !plans.includes(productId)) return "";
  const row = await env.WAITLIST_DB.prepare(
    `SELECT discount_code FROM retention_actions
      WHERE owner_email = ? AND offer = 'winback_discount' AND discount_code IS NOT NULL AND created_at >= ?
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, new Date(now.getTime() - 60 * DAY).toISOString())
    .first()
    .catch(() => null);
  return row?.discount_code || "";
}
