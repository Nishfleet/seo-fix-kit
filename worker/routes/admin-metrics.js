import { channelFor, revenueTimeline } from "../lib/attribution.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import {
  cohortTable,
  featureAdoption,
  lastMonths,
  monthStartMs,
  mrrMovements,
  rate,
  saveOutcomes,
  subscriptionRevenueMinor,
  weekStarts
} from "../../shared/revenue-metrics.js";

const DAY_MS = 86_400_000;
const MONTHS = 12;
const WEEKS = 8;
const MAX_CHANNELS = 10;

const iso = (ms) => new Date(ms).toISOString();
const rows = async (statement) => (await statement.all()).results || [];
const parse = (text) => {
  try {
    return JSON.parse(text || "{}") || {};
  } catch {
    return {};
  }
};

export async function refundDisputeRates(env, now = Date.now()) {
  const since = iso(now - 30 * DAY_MS);
  const [fixPacks, dodo] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS paid,
              SUM(CASE WHEN refunded_at IS NOT NULL THEN 1 ELSE 0 END) AS refunded,
              SUM(CASE WHEN dispute_event IS NOT NULL AND dispute_event != '' THEN 1 ELSE 0 END) AS disputed
         FROM fix_requests WHERE is_test = 0 AND payment_amount > 0 AND paid_at >= ?`
    )
      .bind(since)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN event_type = 'payment.succeeded' THEN payment_id END) AS paid,
              COUNT(DISTINCT CASE WHEN event_type = 'refund.succeeded' THEN payment_id END) AS refunded,
              COUNT(DISTINCT CASE WHEN event_type LIKE 'dispute.%' THEN payment_id END) AS disputed
         FROM dodo_webhook_events WHERE first_received_at >= ? AND payment_id != ''`
    )
      .bind(since)
      .first()
  ]);
  const shape = (row) => {
    const paid = Number(row?.paid || 0);
    const refunded = Number(row?.refunded || 0);
    const disputed = Number(row?.disputed || 0);
    return { paid, refunded, disputed, refundPct: rate(refunded, paid), disputePct: rate(disputed, paid) };
  };
  return { fixPacks: shape(fixPacks), allPayments: shape(dodo) };
}

async function cancellations(env, now) {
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

async function featureUses(env, now) {
  const since = iso(weekStarts(now, WEEKS)[0]);
  const list = await rows(
    env.WAITLIST_DB.prepare(
      `SELECT 'fix_pr' AS feature, lower(owner_email) AS owner, substr(created_at, 1, 10) AS day
         FROM github_fix_pull_requests WHERE created_at >= ?1
       UNION SELECT 'cms_apply', lower(owner_email), substr(applied_at, 1, 10) FROM fix_applications WHERE applied_at >= ?1
       UNION SELECT 'report_shared', lower(owner_email), substr(created_at, 1, 10) FROM report_share_links WHERE created_at >= ?1
       UNION SELECT 'widget_lead', lower(owner_email), substr(created_at, 1, 10) FROM widget_leads WHERE created_at >= ?1
       UNION SELECT 'ai_visibility_run', lower(owner_email), substr(started_at, 1, 10) FROM ai_visibility_runs WHERE started_at >= ?1
       UNION SELECT event, lower(owner_email), day FROM product_events WHERE day >= substr(?1, 1, 10)`
    ).bind(since)
  );
  return list.map((row) => ({ feature: row.feature, owner: row.owner, at: Date.parse(`${row.day}T00:00:00.000Z`) }));
}

async function cohortInputs(env, now) {
  const since = iso(monthStartMs(lastMonths(now, MONTHS)[0]));
  const [signups, audits] = await Promise.all([
    rows(
      env.WAITLIST_DB.prepare(
        `SELECT lower(email) AS owner, created_at FROM waitlist_leads WHERE created_at >= ?`
      ).bind(since)
    ),
    rows(
      env.WAITLIST_DB.prepare(
        `SELECT DISTINCT lower(owner_email) AS owner, substr(created_at, 1, 7) AS month FROM audit_jobs WHERE created_at >= ?`
      ).bind(since)
    )
  ]);
  return { signups: signups.map((row) => ({ owner: row.owner, at: Date.parse(row.created_at) })), audits };
}

async function ltvByChannel(env, timeline, now) {
  const [leads, fixPacks] = await Promise.all([
    rows(env.WAITLIST_DB.prepare(`SELECT lower(email) AS owner, utm_source, referrer FROM waitlist_leads`)),
    rows(
      env.WAITLIST_DB.prepare(
        `SELECT lower(owner_email) AS owner, SUM(payment_amount) AS minor FROM fix_requests
          WHERE is_test = 0 AND payment_amount > 0 AND refunded_at IS NULL AND upper(COALESCE(payment_currency, 'USD')) = 'USD'
          GROUP BY lower(owner_email)`
      )
    )
  ]);
  const channelOf = new Map(leads.map((row) => [row.owner, channelFor(row)]));
  const revenue = new Map(fixPacks.map((row) => [row.owner, { fixPack: Number(row.minor || 0), subscription: 0 }]));
  for (const [owner, entry] of timeline) {
    const value = revenue.get(owner) || { fixPack: 0, subscription: 0 };
    value.subscription = subscriptionRevenueMinor(entry, now);
    revenue.set(owner, value);
  }
  const table = new Map();
  const bucket = (channel) => {
    if (!table.has(channel))
      table.set(channel, { channel, signIns: 0, payers: 0, fixPackMinor: 0, subscriptionMinor: 0 });
    return table.get(channel);
  };
  for (const channel of channelOf.values()) bucket(channel).signIns += 1;
  for (const [owner, value] of revenue) {
    if (value.fixPack + value.subscription <= 0) continue;
    const entry = bucket(channelOf.get(owner) || "unknown");
    entry.payers += 1;
    entry.fixPackMinor += value.fixPack;
    entry.subscriptionMinor += value.subscription;
  }
  return [...table.values()]
    .map((entry) => {
      const revenueMinor = entry.fixPackMinor + entry.subscriptionMinor;
      return { ...entry, revenueMinor, ltvMinor: entry.payers ? Math.round(revenueMinor / entry.payers) : 0 };
    })
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.signIns - a.signIns || a.channel.localeCompare(b.channel))
    .slice(0, MAX_CHANNELS);
}

export async function revenueDigest(env, now = Date.now()) {
  const { timeline } = await revenueTimeline(env);
  const movements = mrrMovements(timeline, { now, months: 2 });
  return {
    month: movements.months[movements.months.length - 1],
    lastMonth: movements.months[0],
    rates: await refundDisputeRates(env, now)
  };
}

export async function revenueAndProductMetrics(env, now = Date.now()) {
  const { timeline, priced, estimated } = await revenueTimeline(env);
  const [cohortData, uses, cancels, rates, channels] = await Promise.all([
    cohortInputs(env, now),
    featureUses(env, now),
    cancellations(env, now),
    refundDisputeRates(env, now),
    ltvByChannel(env, timeline, now)
  ]);
  return {
    generatedAt: iso(now),
    pricing: { priced, estimated },
    mrr: mrrMovements(timeline, { now, months: MONTHS }),
    cohorts: cohortTable({ ...cohortData, timeline, now, cohorts: MONTHS }),
    adoption: featureAdoption({ uses, timeline, now, weeks: WEEKS }),
    channels,
    saveOutcomes: saveOutcomes(cancels, timeline),
    rates
  };
}

export async function getRevenueMetrics(request, env) {
  const admin = await adminAccessStatus(request, env, "view-summary");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-revenue-metrics", true, admin.actorEmail);
  return jsonNoStore({ ok: true, ...(await revenueAndProductMetrics(env)) });
}
