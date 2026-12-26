import { channelFor, revenueTimeline } from "../lib/attribution.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { FUNNEL_WEEKS, funnelCohorts, loadFunnelRows } from "../lib/funnel-metrics.js";
import { jsonNoStore } from "../lib/http.js";
import { heardAboutByPlan } from "../../shared/heard-about.js";
import { cancelCategoryBreakdown } from "../../shared/cancel-reasons.js";
import { experimentReport } from "../lib/paywall-experiments.js";
import { DISPUTE_KEPT_EVENTS, KEPT_FIX_PACK_SQL } from "../lib/paid-features.js";
import {
  cohortTable,
  featureAdoption,
  firstTouchChannels,
  lastMonths,
  lifetimeRevenueByChannel,
  monthStartMs,
  mrrMovements,
  rate,
  saveOutcomes,
  weekStarts
} from "../../shared/revenue-metrics.js";

const DAY_MS = 86_400_000;
const MONTHS = 12;
const WEEKS = 8;
const MAX_CHANNELS = 10;

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
/** @template T @param {D1PreparedStatement} statement @returns {Promise<T[]>} */
const rows = async (statement) => /** @type {T[]} */ ((await statement.all()).results || []);
/** @typedef {{ paid?: number | null, refunded?: number | null, disputed?: number | null }} PaymentCounts */
/** @typedef {{ owner: string, created_at: string }} OwnerCreatedRow */
/** @typedef {{ feature: string, owner: string, day: string }} FeatureUseRow */

/** @param {string | null | undefined} text @returns {{ saveOffer?: unknown, saveOfferAccepted?: unknown }} */
const parse = (text) => {
  try {
    return JSON.parse(text || "{}") || {};
  } catch {
    return {};
  }
};

/** @param {Env} env @param {number} [now] */
export async function refundDisputeRates(env, now = Date.now()) {
  const since = iso(now - 30 * DAY_MS);
  const [fixPacks, dodo, shopify] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS paid,
              SUM(CASE WHEN refunded_at IS NOT NULL THEN 1 ELSE 0 END) AS refunded,
              SUM(CASE WHEN dispute_event IS NOT NULL AND dispute_event != '' THEN 1 ELSE 0 END) AS disputed
         FROM fix_requests WHERE is_test = 0 AND payment_amount > 0 AND paid_at >= ?`
    )
      .bind(since)
      .first(),
    env.WAITLIST_DB.prepare(
      `WITH paid AS (
         SELECT DISTINCT payment_id FROM dodo_webhook_events
          WHERE event_type = 'payment.succeeded' AND payment_id != '' AND first_received_at >= ?)
       SELECT (SELECT COUNT(*) FROM paid) AS paid,
              (SELECT COUNT(DISTINCT payment_id) FROM dodo_webhook_events
                WHERE event_type = 'refund.succeeded' AND payment_id IN (SELECT payment_id FROM paid)) AS refunded,
              (SELECT COUNT(DISTINCT payment_id) FROM dodo_webhook_events
                WHERE event_type LIKE 'dispute.%' AND payment_id IN (SELECT payment_id FROM paid)) AS disputed`
    )
      .bind(since)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS paid, SUM(CASE WHEN refunded_at IS NOT NULL THEN 1 ELSE 0 END) AS refunded, 0 AS disputed
         FROM (SELECT refunded_at FROM fix_requests WHERE payment_id LIKE 'gid://shopify/%' AND is_test = 0 AND paid_at >= ?
               UNION ALL
               SELECT refunded_at FROM addon_purchases WHERE payment_id LIKE 'gid://shopify/%' AND created_at >= ?
               UNION ALL
               SELECT CASE WHEN status = 'refunded' THEN revoked_at END FROM offer_entitlements
                WHERE provider = 'shopify' AND created_at >= ?)`
    )
      .bind(since, since, since)
      .first()
      .catch(() => null)
  ]);
  const shape = (/** @type {PaymentCounts | null} */ row) => {
    const paid = Number(row?.paid || 0);
    const refunded = Number(row?.refunded || 0);
    const disputed = Number(row?.disputed || 0);
    return { paid, refunded, disputed, refundPct: rate(refunded, paid), disputePct: rate(disputed, paid) };
  };
  const both = {
    paid: Number(dodo?.paid || 0) + Number(shopify?.paid || 0),
    refunded: Number(dodo?.refunded || 0) + Number(shopify?.refunded || 0),
    disputed: Number(dodo?.disputed || 0)
  };
  return { fixPacks: shape(fixPacks), allPayments: shape(both), shopifyPayments: shape(shopify) };
}

/** @param {Env} env @param {number} now */
async function cancellations(env, now) {
  /** @type {{ owner: string, created_at: string, detail_json: string | null, reason: string | null }[]} */
  const list = await rows(
    env.WAITLIST_DB.prepare(
      `SELECT lower(e.owner_email) AS owner, e.created_at, e.detail_json, f.reason
         FROM offer_entitlement_events e LEFT JOIN cancel_feedback f ON f.event_id = e.id
        WHERE e.event = 'subscription_inactive' AND e.from_status = 'active' AND e.created_at >= ?
        ORDER BY e.created_at`
    ).bind(iso(monthStartMs(lastMonths(now, MONTHS)[0])))
  );
  return list.map((row) => {
    const detail = parse(row.detail_json);
    return {
      owner: row.owner,
      at: Date.parse(row.created_at),
      reason: row.reason || "",
      offer: String(detail.saveOffer || ""),
      accepted: detail.saveOfferAccepted === true
    };
  });
}

/** @param {Env} env @param {number} [now] */
export async function cancelCategories(env, now = Date.now()) {
  const since = iso(now - 90 * DAY_MS);
  /** @type {{ reason: string | null, comment: string | null, category: string | null, outcome: string, at: string }[]} */
  const list = await rows(
    env.WAITLIST_DB.prepare(
      `SELECT reason, comment, reason_category AS category, outcome, created_at AS at FROM retention_actions
        WHERE created_at >= ?1 AND outcome IN ('cancel_scheduled', 'saved')
       UNION ALL
       SELECT f.reason, f.detail, f.reason_category, 'cancel_scheduled', f.answered_at FROM cancel_feedback f
        WHERE f.answered_at >= ?1 AND NOT EXISTS (
          SELECT 1 FROM retention_actions r WHERE r.owner_email = f.owner_email AND r.outcome = 'cancel_scheduled'
            AND r.created_at >= ?1)`
    ).bind(since)
  );
  const within = (/** @type {number} */ days) => list.filter((row) => Date.parse(row.at) >= now - days * DAY_MS);
  return { d30: cancelCategoryBreakdown(within(30)), d90: cancelCategoryBreakdown(list) };
}

/** @param {Env} env @param {number} now */
async function featureUses(env, now) {
  const since = iso(weekStarts(now, WEEKS)[0]);
  /** @type {FeatureUseRow[][]} */
  const lists = await Promise.all(
    [
      `SELECT 'fix_pr' AS feature, lower(owner_email) AS owner, substr(created_at, 1, 10) AS day
         FROM github_fix_pull_requests WHERE created_at >= ?1
       UNION SELECT 'cms_apply', lower(owner_email), substr(applied_at, 1, 10) FROM fix_applications WHERE applied_at >= ?1
       UNION SELECT 'report_shared', lower(owner_email), substr(created_at, 1, 10) FROM report_share_links WHERE created_at >= ?1`,
      `SELECT 'widget_lead' AS feature, lower(owner_email) AS owner, substr(created_at, 1, 10) AS day
         FROM widget_leads WHERE created_at >= ?1
       UNION SELECT 'ai_visibility_run', lower(owner_email), substr(started_at, 1, 10) FROM ai_visibility_runs WHERE started_at >= ?1
       UNION SELECT event, lower(owner_email), day FROM product_events WHERE day >= substr(?1, 1, 10)`
    ].map((sql) => rows(env.WAITLIST_DB.prepare(sql).bind(since)))
  );
  const seen = new Set();
  return lists
    .flat()
    .filter((row) => {
      const key = `${row.feature}\u0000${row.owner}\u0000${row.day}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((row) => ({ feature: row.feature, owner: row.owner, at: Date.parse(`${row.day}T00:00:00.000Z`) }));
}

/** @param {Env} env @param {number} now */
async function cohortInputs(env, now) {
  const since = iso(monthStartMs(lastMonths(now, MONTHS)[0]));
  const [signups, audits] = await Promise.all([
    /** @type {Promise<OwnerCreatedRow[]>} */ (
      rows(
        env.WAITLIST_DB.prepare(
          `SELECT lower(email) AS owner, created_at FROM waitlist_leads WHERE created_at >= ?`
        ).bind(since)
      )
    ),
    /** @type {Promise<{ owner: string, month: string }[]>} */ (
      rows(
        env.WAITLIST_DB.prepare(
          `SELECT DISTINCT lower(owner_email) AS owner, substr(created_at, 1, 7) AS month FROM audit_jobs WHERE created_at >= ?`
        ).bind(since)
      )
    )
  ]);
  return { signups: signups.map((row) => ({ owner: row.owner, at: Date.parse(row.created_at) })), audits };
}

/** @param {Env} env @param {Awaited<ReturnType<typeof revenueTimeline>>["timeline"]} timeline @param {number} now */
async function ltvByChannel(env, timeline, now) {
  const [leads, fixPacks, payments] = await Promise.all([
    rows(env.WAITLIST_DB.prepare(`SELECT lower(email) AS owner, utm_source, referrer, created_at FROM waitlist_leads`)),
    rows(
      env.WAITLIST_DB.prepare(
        `SELECT lower(owner_email) AS owner, SUM(payment_amount) AS minor FROM fix_requests
          WHERE ${KEPT_FIX_PACK_SQL}
            AND upper(COALESCE(payment_currency, 'USD')) = 'USD'
          GROUP BY lower(owner_email)`
      )
    ),
    rows(
      env.WAITLIST_DB.prepare(
        `SELECT owner, SUM(minor) AS minor FROM (
           SELECT lower(json_extract(payload_json, '$.data.customer.email')) AS owner,
                  MAX(COALESCE(json_extract(payload_json, '$.data.total_amount'), 0) - COALESCE(json_extract(payload_json, '$.data.tax'), 0)) AS minor
             FROM dodo_webhook_events
            WHERE event_type = 'payment.succeeded' AND payment_id != '' AND json_valid(payload_json)
              AND COALESCE(json_extract(payload_json, '$.data.subscription_id'), '') != ''
              AND upper(COALESCE(json_extract(payload_json, '$.data.currency'), '')) = 'USD'
              AND payment_id NOT IN (
                SELECT payment_id FROM dodo_webhook_events WHERE event_type = 'refund.succeeded' AND payment_id != '')
              AND payment_id NOT IN (
                SELECT payment_id FROM (
                  SELECT payment_id, event_type, MAX(first_received_at) AS at FROM dodo_webhook_events
                   WHERE event_type LIKE 'dispute.%' AND payment_id != '' GROUP BY payment_id)
                 WHERE event_type NOT IN (${DISPUTE_KEPT_EVENTS.map((event) => `'${event}'`).join(", ")}))
            GROUP BY payment_id)
          WHERE owner IS NOT NULL AND owner != ''
          GROUP BY owner`
      )
    )
  ]);
  return lifetimeRevenueByChannel({
    channels: firstTouchChannels(leads, channelFor),
    fixPacks,
    payments,
    timeline,
    now
  }).slice(0, MAX_CHANNELS);
}

/** @param {Env} env */
async function heardAboutAnswers(env) {
  /** @type {{ owner: string, source: string, other: string | null, utm_source: string | null, utm_campaign: string | null }[]} */
  const list = await rows(
    env.WAITLIST_DB.prepare(
      `SELECT lower(h.owner_email) AS owner, h.source, h.other_text AS other, l.utm_source, l.utm_campaign
         FROM heard_about h
         LEFT JOIN waitlist_leads l ON l.email = h.owner_email`
    )
  );
  return list.map((row) => ({
    owner: row.owner,
    source: row.source,
    other: row.other || "",
    utmSource: row.utm_source || "",
    utmCampaign: row.utm_campaign || ""
  }));
}

/** @param {Env} env @param {number} [now] */
export async function revenueDigest(env, now = Date.now()) {
  const { timeline } = await revenueTimeline(env);
  const movements = mrrMovements(timeline, { now, months: 2 });
  return {
    month: movements.months[movements.months.length - 1],
    lastMonth: movements.months[0],
    rates: await refundDisputeRates(env, now),
    channels: (await ltvByChannel(env, timeline, now)).filter((row) => row.payers > 0).slice(0, 3)
  };
}

/** @param {Env} env @param {number} [now] */
export async function revenueAndProductMetrics(env, now = Date.now()) {
  const { timeline, priced, estimated } = await revenueTimeline(env);
  const [cohortData, uses, cancels, rates, channels, funnelRows, experiments, categories, heard] = await Promise.all([
    cohortInputs(env, now),
    featureUses(env, now),
    cancellations(env, now),
    refundDisputeRates(env, now),
    ltvByChannel(env, timeline, now),
    loadFunnelRows(env, iso(weekStarts(now, FUNNEL_WEEKS)[0])),
    experimentReport(env, { now }),
    cancelCategories(env, now),
    heardAboutAnswers(env)
  ]);
  return {
    generatedAt: iso(now),
    pricing: { priced, estimated },
    mrr: mrrMovements(timeline, { now, months: MONTHS }),
    cohorts: cohortTable({ ...cohortData, timeline, now, cohorts: MONTHS }),
    adoption: featureAdoption({ uses, timeline, now, weeks: WEEKS }),
    channels,
    funnel: funnelCohorts(funnelRows, { now, weeks: FUNNEL_WEEKS }),
    experiments,
    saveOutcomes: saveOutcomes(cancels, timeline),
    cancelCategories: categories,
    heardAbout: heardAboutByPlan({ answers: heard, timeline, now }),
    rates
  };
}

/** @param {Request} request @param {Env} env */
export async function getRevenueMetrics(request, env) {
  const admin = await adminAccessStatus(request, env, "view-summary");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-revenue-metrics", true, admin.actorEmail);
  return jsonNoStore({ ok: true, ...(await revenueAndProductMetrics(env)) });
}
