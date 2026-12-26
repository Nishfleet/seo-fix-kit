import {
  DODO_DISPUTE_RESOLVED_EVENTS,
  DODO_PAYMENT_FAILURE_EVENTS,
  DODO_SUBSCRIPTION_ACTIVE_EVENTS,
  DODO_SUBSCRIPTION_INACTIVE_EVENTS,
  dodoBrandId,
  dodoProductMatchesAny,
  dodoSubscriptionEventKind
} from "../../../shared/dodo.js";
import { MONITORING_PLAN, subscriptionPlanFor, subscriptionPlanFromProduct } from "./catalog.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { PLAN_ENDED, PLAN_FINAL, PLAN_PAUSED } from "../../../shared/billing-states.js";
import { autoEnableWeeklyCheck } from "../../lib/audit-schedules.js";
import { cancelDodoNow } from "../../lib/retention.js";
import { cleanText, normalizeEmail } from "../../lib/text.js";
import { notifyAdminBillingAlert } from "./fix-request-notifications.js";
import { planProductIds } from "../../../shared/regional-pricing.js";

/** @typedef {import("./catalog.js").OfferEntitlementRecord} OfferEntitlementRecord */
/** @typedef {typeof MONITORING_PLAN} SubscriptionPlan A SUBSCRIPTION_PLANS entry */
/** @typedef {ReturnType<typeof import("../../../shared/dodo.js").extractDodoSubscription>} DodoSubscription */
/** @typedef {{ subscriptionId?: string, currentPeriodStart?: string, currentPeriodEnd?: string, productIds?: string[] }} PlanPeriod The subscription facts an entitlement keeps */
/** @typedef {{ source: string, provider: string, productId: string }} PlanBilling */
/** @typedef {{ entitlementId: string, fromStatus: string, toStatus: string, ignored?: boolean, reason?: string, activeSubscriptionId?: string | null }} PlanChange What an entitlement write did */
/** @typedef {{ subscriptionFirst?: boolean, subscriptionOnly?: boolean, requireSubscriptionMatch?: boolean, offerKey?: string }} FindPlanOptions */

/** @param {Env} env @param {string} eventType @param {{ subscriptionId?: string, paymentId?: string }} payment */
export async function recordFailedUpgrade(env, eventType, payment) {
  if (!DODO_PAYMENT_FAILURE_EVENTS.has(eventType) || !payment.subscriptionId) return null;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  /** @type {{ entitlement_id: string, owner_email: string } | null} */
  const requested = await env.WAITLIST_DB.prepare(
    `SELECT entitlement_id, owner_email FROM offer_entitlement_events WHERE event = 'upgrade_requested' AND
      created_at > ? AND json_extract(detail_json, '$.subscriptionId') = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(since, payment.subscriptionId)
    .first();
  if (!requested) return null;
  await logOfferEntitlementEvent(env, {
    offerKey: OFFER_KEYS.MONITORING,
    ownerEmail: requested.owner_email,
    entitlementId: requested.entitlement_id,
    event: "upgrade_failed",
    fromStatus: "active",
    toStatus: "active",
    detail: { subscriptionId: payment.subscriptionId, paymentId: payment.paymentId }
  });
  return { ok: true, status: "upgrade_failed" };
}

/** @param {Env} env @param {string} ownerEmail */
export async function lastUpgradeFailedAt(env, ownerEmail) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const row = /** @type {{ event: string, created_at: string } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT event, created_at FROM offer_entitlement_events WHERE owner_email = ? AND event IN ('upgrade_requested',
      'upgrade_failed') AND created_at > ? ORDER BY created_at DESC LIMIT 1`
    )
      .bind(ownerEmail, since)
      .first()
      .catch(() => null)
  );
  return row?.event === "upgrade_failed" ? row.created_at : "";
}

/** @param {Env} env */
export async function monitoringEntitlementSchemaStatus(env) {
  try {
    await env.WAITLIST_DB.prepare(
      "SELECT owner_email, offer_key, subscription_id, limits_json, revoked_at FROM offer_entitlements LIMIT 1"
    ).first();
    await env.WAITLIST_DB.prepare("SELECT owner_email, offer_key, event FROM offer_entitlement_events LIMIT 1").first();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: /** @type {Error | undefined} */ (error)?.message || "Offer entitlement table is missing."
    };
  }
}

const PAUSED_PLAN_STATUSES = new Set(PLAN_PAUSED);
const ENDED_SUBSCRIPTION_EVENTS = ["subscription.cancelled", "subscription.canceled", "subscription.expired"];
export const DISPUTE_OPEN_EVENTS = new Set(["dispute.opened", "dispute.challenged"]);
export const DISPUTE_CLOSED_EVENTS = new Set(["dispute.accepted", "dispute.lost", ...DODO_DISPUTE_RESOLVED_EVENTS]);
export const PLAN_REVOKE_EVENTS = new Set(["refund.succeeded", "dispute.accepted", "dispute.lost"]);
export const PLAN_RESTORE_EVENTS = new Set(["dispute.won"]);
const ENDED_PLAN_STATUSES = PLAN_ENDED;
export const REVERSIBLE_PLAN_STATUSES = [...ENDED_PLAN_STATUSES, ...PAUSED_PLAN_STATUSES];
const FINAL_PLAN_STATUSES = PLAN_FINAL;

/** @param {Env} env @param {Partial<DodoSubscription>} [subscription] */
export async function changedSubscriptionPlan(env, subscription = {}) {
  const productPlan = subscriptionPlanFromProduct(/** @type {Partial<Env>} */ (env), subscription);
  const metadataPlan = subscriptionPlanFor(subscription);
  if (!productPlan || !metadataPlan || productPlan === metadataPlan || !subscription.subscriptionId) return null;
  const known = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS known FROM offer_entitlements WHERE provider = 'dodo' AND subscription_id = ? LIMIT 1`
  )
    .bind(subscription.subscriptionId)
    .first();
  return known ? productPlan : null;
}

/** @param {Env} env @param {string} subscriptionId @param {string} offerKey @param {string} now */
export async function endOtherPlansOnSubscription(env, subscriptionId, offerKey, now) {
  /** @type {D1Result<{ id: string, owner_email: string, offer_key: string, status: string }>} */
  const others = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, status FROM offer_entitlements
     WHERE provider = 'dodo' AND subscription_id = ? AND offer_key != ? AND revoked_at IS NULL`
  )
    .bind(subscriptionId, offerKey)
    .all();
  const { results = [] } = others;
  for (const row of results) {
    await env.WAITLIST_DB.prepare(
      `UPDATE offer_entitlements SET status = 'plan_changed', revoked_at = ?, updated_at = ? WHERE id = ?`
    )
      .bind(now, now, row.id)
      .run();
    await logOfferEntitlementEvent(env, {
      offerKey: row.offer_key,
      ownerEmail: row.owner_email,
      entitlementId: row.id,
      event: "subscription_plan_changed",
      fromStatus: row.status || "",
      toStatus: "plan_changed",
      detail: { subscriptionId, toOfferKey: offerKey }
    });
  }
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} agencySubscriptionId
 * @param {string} now
 */
export async function endSupersededProPlans(env, ownerEmail, agencySubscriptionId, now) {
  if (!ownerEmail) return;
  /** @type {D1Result<{ id: string, owner_email: string, offer_key: string, status: string, subscription_id: string }>} */
  const superseded = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, status, subscription_id FROM offer_entitlements
     WHERE provider = 'dodo' AND owner_email = ? AND offer_key = ?
       AND (revoked_at IS NULL OR status IN (${[...PAUSED_PLAN_STATUSES].map((s) => `'${s}'`).join(", ")}))
       AND COALESCE(subscription_id, '') != '' AND subscription_id != ?`
  )
    .bind(ownerEmail, OFFER_KEYS.MONITORING, agencySubscriptionId || "")
    .all();
  const { results = [] } = superseded;
  for (const row of results) {
    try {
      await cancelDodoNow(env, row.subscription_id, { comment: `Upgraded to Agency (${agencySubscriptionId}).` });
    } catch (error) {
      console.error("Dodo cancel of superseded Pro plan failed", /** @type {Error | undefined} */ (error)?.message);
      await notifyAdminBillingAlert(env, {
        reason: "superseded_pro_needs_cancel",
        ownerEmail,
        detail: { subscriptionId: row.subscription_id, agencySubscriptionId },
        eventType: "subscription.active",
        webhookId: ""
      }).catch(() => {});
      continue;
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE offer_entitlements SET status = 'plan_changed', revoked_at = COALESCE(revoked_at, ?), updated_at = ?
        WHERE id = ? AND status = ?`
    )
      .bind(now, now, row.id, row.status)
      .run();
    await logOfferEntitlementEvent(env, {
      offerKey: row.offer_key,
      ownerEmail: row.owner_email,
      entitlementId: row.id,
      event: "subscription_plan_changed",
      fromStatus: row.status || "",
      toStatus: "plan_changed",
      detail: { subscriptionId: row.subscription_id, toOfferKey: OFFER_KEYS.AGENCY_WORKSPACE, agencySubscriptionId }
    });
  }
}

/** @param {Env} env @param {string} ownerEmail @param {string} now */
export async function startMonitoringAfterPurchase(env, ownerEmail, now) {
  try {
    const job = await env.WAITLIST_DB.prepare(
      `SELECT * FROM audit_jobs
       WHERE owner_email = ? AND status = 'completed' AND access_mode != 'api'
       ORDER BY completed_at DESC LIMIT 1`
    )
      .bind(ownerEmail)
      .first();
    if (job) await autoEnableWeeklyCheck(env, { ...job, schedule_id: null }, now);
  } catch (error) {
    console.error("Weekly monitoring was not turned on after purchase", error);
  }
}

/** @param {Env} env @param {string} eventType @param {DodoSubscription} [subscription] the only caller always passes one; the original empty default is kept @param {SubscriptionPlan | null} [changedPlan]
 * @returns {{ ok: false, reason: string, ownerEmail: string } | { ok: true, ownerEmail: string }} */
export function dodoSubscriptionIdentityStatus(
  env,
  eventType,
  subscription = /** @type {DodoSubscription} */ ({}),
  changedPlan = null
) {
  const ownerEmail = normalizeEmail(subscription.metadataOwnerEmail || subscription.customerEmail || "");
  if (!ownerEmail) return { ok: false, reason: "missing_owner_email", ownerEmail: "" };
  const plan = changedPlan || subscriptionPlanFor(subscription);
  if (!plan) {
    return {
      ok: false,
      reason: subscription.metadataProductKey ? "product_key_mismatch" : "missing_product_key",
      ownerEmail
    };
  }
  if (!changedPlan && subscription.metadataOfferKey && subscription.metadataOfferKey !== plan.offerKey) {
    return { ok: false, reason: "offer_key_mismatch", ownerEmail };
  }
  if (!plan.productId(env)) return { ok: false, reason: plan.notConfiguredReason, ownerEmail };
  const planEnv = /** @type {Partial<Env>} */ (env);
  const acceptedProductIds = [...planProductIds(planEnv, plan.envName), ...planProductIds(planEnv, plan.annualEnvName)];
  if (!dodoProductMatchesAny(subscription, acceptedProductIds)) {
    return {
      ok: false,
      reason: subscription.productIds.length ? "product_mismatch" : "missing_product_cart",
      ownerEmail
    };
  }
  if (subscription.productQuantity && subscription.productQuantity !== 1) {
    return { ok: false, reason: "product_quantity_mismatch", ownerEmail };
  }
  const expectedBrandId = dodoBrandId(env);
  if (expectedBrandId && subscription.brandId !== expectedBrandId) {
    return { ok: false, reason: "brand_mismatch", ownerEmail };
  }
  const expectedBusinessId = String(env.DODO_SEOFIXKIT_BUSINESS_ID || "");
  if (expectedBusinessId && subscription.businessId !== expectedBusinessId) {
    return { ok: false, reason: "business_mismatch", ownerEmail };
  }
  const kind = dodoSubscriptionEventKind(eventType);
  if (kind !== "active" && kind !== "inactive") {
    return { ok: false, reason: "unsupported_subscription_event", ownerEmail };
  }
  return { ok: true, ownerEmail };
}

/** @param {string} eventType @param {unknown} [subscriptionStatus] */
export function monitoringSubscriptionNextStatus(eventType, subscriptionStatus = "") {
  const inactiveStatuses = new Set(["cancelled", "canceled", "failed", "expired", "on_hold", "paused"]);
  const status = String(subscriptionStatus || "").toLowerCase();
  if (DODO_SUBSCRIPTION_INACTIVE_EVENTS.has(eventType) || inactiveStatuses.has(status)) {
    return status && inactiveStatuses.has(status) ? status : "inactive";
  }
  if (eventType === "subscription.updated" || eventType === "subscription.plan_changed") {
    return status === "active" ? "active" : "unchanged";
  }
  if (DODO_SUBSCRIPTION_ACTIVE_EVENTS.has(eventType)) return "active";
  return "unchanged";
}

/** @param {PlanPeriod} subscription @param {Pick<OfferEntitlementRecord, "current_period_end">} plan */
function isOlderPeriod(subscription, plan) {
  const incoming = Date.parse(subscription.currentPeriodEnd || "");
  const stored = Date.parse(plan.current_period_end || "");
  return Number.isFinite(incoming) && Number.isFinite(stored) && incoming < stored;
}

/** @param {Pick<OfferEntitlementRecord, "current_period_start" | "current_period_end">} plan @param {PlanPeriod} subscription @returns {[string, string]} */
function newestPeriod(plan, subscription) {
  if (isOlderPeriod(subscription, plan)) return [plan.current_period_start || "", plan.current_period_end || ""];
  return [subscription.currentPeriodStart || "", subscription.currentPeriodEnd || ""];
}

/** @param {Env} env @param {string | undefined} subscriptionId */
async function subscriptionEndedEarlier(env, subscriptionId) {
  if (!subscriptionId) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS ended FROM dodo_webhook_events
     WHERE payment_id = ? AND status = 'processed'
       AND event_type IN (${ENDED_SUBSCRIPTION_EVENTS.map(() => "?").join(", ")})
     LIMIT 1`
  )
    .bind(subscriptionId, ...ENDED_SUBSCRIPTION_EVENTS)
    .first();
  return Boolean(row);
}

/** @param {Env} env @param {PlanPeriod} subscription @param {string} ownerEmail @param {string} now @param {SubscriptionPlan} [plan] @param {PlanBilling | null} [billing]
 * @returns {Promise<PlanChange>} */
export async function upsertPlanEntitlement(
  env,
  subscription,
  ownerEmail,
  now,
  plan = MONITORING_PLAN,
  billing = null
) {
  const { source, provider, productId } = billing || {
    source: "dodo_subscription",
    provider: "dodo",
    productId: subscription.productIds?.[0] || plan.productId(env)
  };
  const existing = await findPlanEntitlement(env, ownerEmail, subscription.subscriptionId, {
    subscriptionFirst: true,
    subscriptionOnly: true,
    offerKey: plan.offerKey
  });
  const limits = plan.limits();
  if (existing?.id) {
    if (
      PAUSED_PLAN_STATUSES.has(String(existing.status || "").toLowerCase()) &&
      isOlderPeriod(subscription, existing)
    ) {
      return {
        entitlementId: existing.id,
        fromStatus: existing.status || "",
        toStatus: existing.status || "",
        ignored: true,
        reason: "subscription_event_older_than_plan"
      };
    }
    if (existing.revoked_at && !["failed", "on_hold", "paused"].includes(String(existing.status || "").toLowerCase())) {
      return {
        entitlementId: existing.id,
        fromStatus: existing.status || "",
        toStatus: existing.status || "inactive",
        ignored: true,
        reason: "subscription_previously_revoked"
      };
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE offer_entitlements
       SET status = 'active',
           source = ?,
           provider = ?,
           product_id = ?,
           subscription_id = ?,
           limits_json = ?,
           current_period_start = ?,
           current_period_end = ?,
           revoked_at = NULL,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(
        source,
        provider,
        productId,
        subscription.subscriptionId || existing.subscription_id || "",
        JSON.stringify(limits),
        ...newestPeriod(existing, subscription),
        now,
        existing.id
      )
      .run();
    return { entitlementId: existing.id, fromStatus: existing.status || "", toStatus: "active" };
  }

  if (await subscriptionEndedEarlier(env, subscription.subscriptionId)) {
    return {
      entitlementId: "",
      fromStatus: "",
      toStatus: "cancelled",
      ignored: true,
      reason: "subscription_previously_ended"
    };
  }
  if (plan.offerKey === OFFER_KEYS.MONITORING) {
    const agency = await findPlanEntitlement(env, ownerEmail, "", { offerKey: OFFER_KEYS.AGENCY_WORKSPACE });
    if (agency?.id && agency.status === "active" && agency.subscription_id !== subscription.subscriptionId) {
      return {
        entitlementId: "",
        fromStatus: "",
        toStatus: "inactive",
        ignored: true,
        reason: "active_entitlement_exists",
        activeSubscriptionId: agency.subscription_id
      };
    }
  }
  const active = await findPlanEntitlement(env, ownerEmail, "", { offerKey: plan.offerKey });
  if (active?.id) {
    if (active.subscription_id && active.subscription_id !== subscription.subscriptionId) {
      return {
        entitlementId: active.id,
        fromStatus: active.status || "",
        toStatus: active.status || "active",
        ignored: true,
        reason: "active_entitlement_exists",
        activeSubscriptionId: active.subscription_id
      };
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE offer_entitlements
       SET status = 'active',
           source = ?,
           provider = ?,
           product_id = ?,
           subscription_id = ?,
           limits_json = ?,
           current_period_start = ?,
           current_period_end = ?,
           revoked_at = NULL,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(
        source,
        provider,
        productId,
        subscription.subscriptionId,
        JSON.stringify(limits),
        ...newestPeriod(active, subscription),
        now,
        active.id
      )
      .run();
    return { entitlementId: active.id, fromStatus: active.status || "", toStatus: "active" };
  }

  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO offer_entitlements
      (id, owner_email, offer_key, status, source, provider, product_id, subscription_id, limits_json,
       current_period_start, current_period_end, created_at, updated_at, revoked_at)
     VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  )
    .bind(
      id,
      ownerEmail,
      plan.offerKey,
      source,
      provider,
      productId,
      subscription.subscriptionId || "",
      JSON.stringify(limits),
      subscription.currentPeriodStart || "",
      subscription.currentPeriodEnd || "",
      now,
      now
    )
    .run();
  return { entitlementId: id, fromStatus: "", toStatus: "active" };
}

/** @param {Env} env @param {PlanPeriod} subscription @param {string} ownerEmail @param {string} nextStatus @param {string} now @param {SubscriptionPlan} [plan]
 * @returns {Promise<PlanChange>} */
export async function revokePlanEntitlement(env, subscription, ownerEmail, nextStatus, now, plan = MONITORING_PLAN) {
  const existing = await findPlanEntitlement(env, ownerEmail, subscription.subscriptionId, {
    subscriptionFirst: true,
    requireSubscriptionMatch: Boolean(subscription.subscriptionId),
    offerKey: plan.offerKey
  });
  if (!existing?.id) {
    return { entitlementId: "", fromStatus: "", toStatus: nextStatus || "inactive" };
  }
  const olderPeriod = isOlderPeriod(subscription, existing);
  if (PAUSED_PLAN_STATUSES.has(nextStatus) && olderPeriod) {
    return {
      entitlementId: existing.id,
      fromStatus: existing.status,
      toStatus: existing.status,
      ignored: true,
      reason: "subscription_event_older_than_plan"
    };
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE offer_entitlements
     SET status = CASE WHEN status IN (${FINAL_PLAN_STATUSES.map((s) => `'${s}'`).join(", ")}) THEN status ELSE ? END,
         revoked_at = COALESCE(revoked_at, ?),
         current_period_end = COALESCE(NULLIF(?, ''), current_period_end),
         updated_at = ?
     WHERE id = ?`
  )
    .bind(nextStatus || "inactive", now, olderPeriod ? "" : subscription.currentPeriodEnd || "", now, existing.id)
    .run();
  return { entitlementId: existing.id, fromStatus: existing.status || "", toStatus: nextStatus || "inactive" };
}

/** @param {Env} env @param {string} ownerEmail @param {string} [subscriptionId] @param {FindPlanOptions} [options] @returns {Promise<OfferEntitlementRecord | null>} */
export async function findPlanEntitlement(env, ownerEmail, subscriptionId = "", options = {}) {
  const offerKey = options.offerKey || OFFER_KEYS.MONITORING;
  if (options.subscriptionFirst && subscriptionId) {
    /** @type {OfferEntitlementRecord | null} */
    const bySubscription = await env.WAITLIST_DB.prepare(
      `SELECT *
       FROM offer_entitlements
       WHERE provider IN ('dodo', 'shopify')
         AND subscription_id = ?
         AND offer_key = ?
       ORDER BY updated_at DESC
       LIMIT 1`
    )
      .bind(subscriptionId, offerKey)
      .first();
    if (bySubscription?.id && bySubscription.owner_email === ownerEmail) return bySubscription;
    if (options.requireSubscriptionMatch || options.subscriptionOnly) return null;
  }
  /** @type {OfferEntitlementRecord | null} */
  const active = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM offer_entitlements
     WHERE owner_email = ?
       AND offer_key = ?
       AND revoked_at IS NULL
     ORDER BY updated_at DESC
     LIMIT 1`
  )
    .bind(ownerEmail, offerKey)
    .first();
  if (active?.id) return active;
  if (subscriptionId) {
    /** @type {OfferEntitlementRecord | null} */
    const bySubscription = await env.WAITLIST_DB.prepare(
      `SELECT *
       FROM offer_entitlements
       WHERE provider IN ('dodo', 'shopify')
         AND subscription_id = ?
         AND offer_key = ?
       ORDER BY updated_at DESC
       LIMIT 1`
    )
      .bind(subscriptionId, offerKey)
      .first();
    if (bySubscription?.id && bySubscription.owner_email === ownerEmail) return bySubscription;
  }
  return null;
}

/** @param {Env} env
 * @param {{ entitlementId?: string, ownerEmail: string, event: string, fromStatus?: string, toStatus?: string, detail?: unknown, offerKey?: string }} entry */
export async function logOfferEntitlementEvent(
  env,
  {
    entitlementId = "",
    ownerEmail,
    event,
    fromStatus = "",
    toStatus = "",
    detail = {},
    offerKey = OFFER_KEYS.MONITORING
  }
) {
  if (!ownerEmail || !event) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO offer_entitlement_events
      (id, entitlement_id, owner_email, offer_key, event, from_status, to_status, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      entitlementId,
      ownerEmail,
      offerKey,
      cleanText(event, 80),
      cleanText(fromStatus, 40),
      cleanText(toStatus, 40),
      JSON.stringify(detail || {}).slice(0, 4000),
      new Date().toISOString()
    )
    .run();
}
