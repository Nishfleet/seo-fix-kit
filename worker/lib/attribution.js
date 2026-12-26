import { MONEY_KEPT_SQL } from "./paid-features.js";
import { PRICE_TIERS, planProductIds, regionalEnvName } from "../../shared/regional-pricing.js";
import { buildTimeline, monthlyMinor, mrrAt } from "../../shared/revenue-metrics.js";
import { OFFER_KEYS, PLAN_LIST_PRICES } from "../../shared/offers.js";

const MAX_SOURCES = 8;

/** @param {{ utm_source?: unknown, referrer?: string | null, owner?: unknown }} [row] `owner` lets lead rows that carry neither field pass */
export function channelFor(row = {}) {
  const tag = String(row.utm_source || "")
    .trim()
    .toLowerCase();
  if (tag) return tag.slice(0, 60);
  try {
    const host = new URL(row.referrer || "").hostname.replace(/^www\./, "");
    if (host) return host;
  } catch {
    return "direct";
  }
  return "direct";
}

export async function salesBySource(/** @type {Env} */ env, /** @type {string} */ sinceIso) {
  const db = env.WAITLIST_DB;
  const [leads, fixPacks, plans] = await Promise.all([
    db.prepare(`SELECT email, utm_source, referrer FROM waitlist_leads WHERE created_at >= ?`).bind(sinceIso).all(),
    db
      .prepare(
        "SELECT owner_email, payment_amount, payment_currency FROM fix_requests " +
          `WHERE is_test = 0 AND payment_amount > 0 AND paid_at >= ? AND ${MONEY_KEPT_SQL}`
      )
      .bind(sinceIso)
      .all(),
    db
      .prepare(
        `SELECT owner_email, offer_key FROM offer_entitlements
          WHERE provider IN ('dodo', 'shopify') AND created_at >= ? AND revoked_at IS NULL`
      )
      .bind(sinceIso)
      .all()
  ]);

  const buyers = [...(fixPacks.results || []), ...(plans.results || [])].map((row) =>
    String(row.owner_email || "").toLowerCase()
  );
  const known = new Map((leads.results || []).map((row) => [String(row.email).toLowerCase(), row]));
  const missing = [...new Set(buyers.filter((email) => email && !known.has(email)))];
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    const rows = await db
      .prepare(
        `SELECT email, utm_source, referrer FROM waitlist_leads WHERE lower(email) IN (${chunk.map(() => "?").join(",")})`
      )
      .bind(...chunk)
      .all();
    for (const row of rows.results || []) known.set(String(row.email).toLowerCase(), { ...row, outsideWindow: true });
  }

  const table = new Map();
  const bucket = (/** @type {string} */ channel) => {
    if (!table.has(channel)) table.set(channel, { source: channel, signIns: 0, buyers: new Set(), revenue: {} });
    return table.get(channel);
  };
  for (const [, row] of known) if (!row.outsideWindow) bucket(channelFor(row)).signIns += 1;
  for (const row of fixPacks.results || []) {
    const email = String(row.owner_email || "").toLowerCase();
    const entry = bucket(channelFor(known.get(email)));
    entry.buyers.add(email);
    const currency = String(row.payment_currency || "USD").toUpperCase();
    entry.revenue[currency] = (entry.revenue[currency] || 0) + Number(row.payment_amount || 0);
  }
  for (const row of plans.results || []) {
    const email = String(row.owner_email || "").toLowerCase();
    bucket(channelFor(known.get(email))).buyers.add(email);
  }

  return [...table.values()]
    .map((entry) => ({
      source: entry.source,
      signIns: entry.signIns,
      buyers: entry.buyers.size,
      fixPackRevenueMinor: entry.revenue
    }))
    .sort((a, b) => b.buyers - a.buyers || b.signIns - a.signIns || a.source.localeCompare(b.source))
    .slice(0, MAX_SOURCES);
}

const monthlyPriceMinor = (/** @type {string} */ offerKey) => PLAN_LIST_PRICES[offerKey]?.amountMinor || 0;

const PLAN_ENV = {
  [OFFER_KEYS.MONITORING]: ["DODO_SEOFIXKIT_PRODUCT_MONITORING_ID", "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID"],
  [OFFER_KEYS.AGENCY_WORKSPACE]: ["DODO_SEOFIXKIT_PRODUCT_AGENCY_ID", "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID"]
};
const PLAN_OFFERS = [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE];
const ENDING_EVENTS = new Set(["subscription_inactive", "subscription_product_identity_rejected"]);

export function listPriceMinor(/** @type {Env} */ env, /** @type {string} */ offerKey, productId = "") {
  const tier = Object.entries(PRICE_TIERS).find(([name]) =>
    (PLAN_ENV[offerKey] || []).some(
      (base) =>
        productId &&
        String(
          /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (env))?.[regionalEnvName(base, name)] || ""
        ) === productId
    )
  );
  const discount = tier ? tier[1].discountPercent : 0;
  return Math.round(monthlyPriceMinor(offerKey) * (1 - discount / 100));
}

const parse = (/** @type {string | null | undefined} */ text) => {
  try {
    return JSON.parse(text || "{}") || {};
  } catch {
    return {};
  }
};

/** @typedef {{ owner: string, offer_key: string, event: string, to_status: string, created_at: string, detail_json: string | null, amount: number, currency: string | null, cadence: string | null, cadence_count: number | null }} RevenueEventRow */
/** @typedef {{ owner: string, offer_key: string, product_id: string, created_at: string }} ActivePlanRow */

export async function revenueTimeline(/** @type {Env} */ env) {
  const db = env.WAITLIST_DB;
  const [events, entitlements] = await Promise.all([
    db
      .prepare(
        `SELECT lower(e.owner_email) AS owner, e.offer_key, e.event, e.to_status, e.created_at, e.detail_json,
                CASE WHEN json_valid(w.payload_json) THEN json_extract(w.payload_json, '$.data.recurring_pre_tax_amount') END AS amount,
                CASE WHEN json_valid(w.payload_json) THEN json_extract(w.payload_json, '$.data.currency') END AS currency,
                CASE WHEN json_valid(w.payload_json) THEN json_extract(w.payload_json, '$.data.payment_frequency_interval') END AS cadence,
                CASE WHEN json_valid(w.payload_json) THEN json_extract(w.payload_json, '$.data.payment_frequency_count') END AS cadence_count
           FROM offer_entitlement_events e
           LEFT JOIN dodo_webhook_events w
             ON w.webhook_id = CASE WHEN json_valid(e.detail_json) THEN json_extract(e.detail_json, '$.webhookId') END
          WHERE e.offer_key IN (?, ?)
            AND e.event IN ('subscription_active', 'subscription_inactive', 'subscription_product_identity_rejected')
          ORDER BY e.created_at`
      )
      .bind(...PLAN_OFFERS)
      .all(),
    db
      .prepare(
        `SELECT lower(owner_email) AS owner, offer_key, product_id, created_at FROM offer_entitlements
          WHERE status = 'active' AND revoked_at IS NULL AND provider IN ('dodo', 'shopify') AND offer_key IN (?, ?)`
      )
      .bind(...PLAN_OFFERS)
      .all()
  ]);
  /** @type {Parameters<typeof buildTimeline>[0]} */
  const changes = [];
  const started = new Set();
  let estimated = 0;
  let priced = 0;
  for (const row of /** @type {RevenueEventRow[]} */ (events.results || [])) {
    const detail = parse(row.detail_json);
    if (detail.test === true) continue;
    const at = Date.parse(row.created_at);
    if (row.event === "subscription_active" && row.to_status === "active") {
      const real =
        String(row.currency || "").toUpperCase() === "USD"
          ? monthlyMinor(row.amount, row.cadence || "month", row.cadence_count || 1)
          : 0;
      if (real) priced += 1;
      else estimated += 1;
      started.add(`${row.owner}|${row.offer_key}`);
      changes.push({
        owner: row.owner,
        offer: row.offer_key,
        at,
        mrrMinor: real || listPriceMinor(env, row.offer_key, detail.productId)
      });
    } else if (ENDING_EVENTS.has(row.event) && row.to_status !== "active") {
      changes.push({ owner: row.owner, offer: row.offer_key, at, mrrMinor: 0 });
    }
  }
  for (const row of /** @type {ActivePlanRow[]} */ (entitlements.results || [])) {
    if (started.has(`${row.owner}|${row.offer_key}`)) continue;
    estimated += 1;
    changes.push({
      owner: row.owner,
      offer: row.offer_key,
      at: Date.parse(row.created_at),
      mrrMinor: listPriceMinor(env, row.offer_key, row.product_id)
    });
  }
  return { timeline: buildTimeline(changes), priced, estimated };
}

export function currentMrrMinor(
  /** @type {import("../../shared/revenue-metrics.js").Timeline} */ timeline,
  now = Date.now()
) {
  let total = 0;
  for (const entry of timeline.values()) total += mrrAt(entry, now + 1);
  return total;
}

export async function subscriptionSummary(/** @type {Env} */ env, /** @type {string} */ sinceIso) {
  const annualIds = [
    ...planProductIds(
      /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (env)),
      "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID"
    ),
    ...planProductIds(
      /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (env)),
      "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID"
    )
  ];
  const yearlyIds = annualIds.length ? annualIds : ["-"];
  const [active, ended, { timeline }] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT offer_key, COUNT(*) AS n,
              SUM(CASE WHEN product_id IN (${yearlyIds.map(() => "?").join(", ")}) THEN 1 ELSE 0 END) AS yearly
         FROM offer_entitlements
       WHERE status = 'active' AND revoked_at IS NULL AND provider IN ('dodo', 'shopify') AND offer_key IN (?, ?)
       GROUP BY offer_key`
    )
      .bind(...yearlyIds, OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS n FROM offer_entitlement_events
       WHERE event = 'subscription_inactive' AND from_status = 'active' AND created_at >= ?`
    )
      .bind(sinceIso)
      .first(),
    revenueTimeline(env)
  ]);
  const row = (/** @type {string} */ key) => (active.results || []).find((entry) => entry.offer_key === key) || {};
  const pro = Number(row(OFFER_KEYS.MONITORING).n || 0);
  const agency = Number(row(OFFER_KEYS.AGENCY_WORKSPACE).n || 0);
  const proYearly = Number(row(OFFER_KEYS.MONITORING).yearly || 0);
  const agencyYearly = Number(row(OFFER_KEYS.AGENCY_WORKSPACE).yearly || 0);
  return {
    pro,
    agency,
    yearly: proYearly + agencyYearly,
    mrrUsd: Math.round(currentMrrMinor(timeline) / 100),
    endedLast7Days: Number(ended?.n || 0)
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const pct = (/** @type {number} */ part, /** @type {number} */ whole) => (whole ? Math.round((part / whole) * 100) : 0);

export async function accountHealth(/** @type {Env} */ env, now = Date.now()) {
  const db = env.WAITLIST_DB;
  const iso = (/** @type {number} */ days) => new Date(now - days * DAY_MS).toISOString();
  const [activation, retention, heavy] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS cohort,
                SUM(CASE WHEN EXISTS (SELECT 1 FROM audit_jobs j WHERE lower(j.owner_email) = lower(l.email)) THEN 1 ELSE 0 END) AS activated
           FROM waitlist_leads l WHERE l.created_at >= ? AND l.created_at < ?`
      )
      .bind(iso(30), iso(1))
      .first(),
    db
      .prepare(
        `SELECT COUNT(DISTINCT lower(e.owner_email)) AS subscribers,
                COUNT(DISTINCT CASE WHEN EXISTS (
                  SELECT 1 FROM audit_jobs j WHERE lower(j.owner_email) = lower(e.owner_email) AND j.created_at >= ?
                ) THEN lower(e.owner_email) END) AS retained
           FROM offer_entitlements e
          WHERE e.status = 'active' AND e.revoked_at IS NULL AND e.provider IN ('dodo', 'shopify')
            AND e.offer_key IN (?, ?) AND e.created_at < ?`
      )
      .bind(iso(28), OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, iso(28))
      .first(),
    db
      .prepare(
        `SELECT owner, SUM(audits) AS audits, SUM(pages) AS pages, SUM(answers) AS answers FROM (
           SELECT lower(owner_email) AS owner, COUNT(*) AS audits, SUM(MAX(progress_pages, 0)) AS pages, 0 AS answers
             FROM audit_jobs WHERE created_at >= ? GROUP BY lower(owner_email)
           UNION ALL
           SELECT lower(owner_email), 0, 0, SUM(cursor) FROM ai_visibility_runs WHERE started_at >= ? GROUP BY lower(owner_email)
         ) GROUP BY owner ORDER BY pages DESC, answers DESC, audits DESC LIMIT 5`
      )
      .bind(iso(30), iso(30))
      .all()
  ]);
  const cohort = Number(activation?.cohort || 0);
  const activated = Number(activation?.activated || 0);
  const subscribers = Number(retention?.subscribers || 0);
  const retained = Number(retention?.retained || 0);
  return {
    activation: { cohort, activated, pct: pct(activated, cohort) },
    retention: { subscribers, retained, pct: pct(retained, subscribers) },
    heaviest: (heavy.results || []).map((row) => ({
      owner: row.owner,
      audits: Number(row.audits || 0),
      pages: Number(row.pages || 0),
      aiAnswers: Number(row.answers || 0)
    }))
  };
}

export async function aiEngineHealth(/** @type {Env} */ env, /** @type {string} */ sinceIso) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT provider, model,
            SUM(CASE WHEN error IS NULL OR error = '' THEN 1 ELSE 0 END) AS answered,
            SUM(CASE WHEN error IS NULL OR error = '' THEN 0 ELSE 1 END) AS failed,
            MAX(CASE WHEN error IS NULL OR error = '' THEN '' ELSE error END) AS last_error
       FROM ai_visibility_samples WHERE created_at >= ?
      GROUP BY provider, model ORDER BY provider, model`
  )
    .bind(sinceIso)
    .all();
  return results.map((row) => {
    const answered = Number(row.answered || 0);
    const failed = Number(row.failed || 0);
    return {
      provider: row.provider,
      model: row.model,
      answered,
      failed,
      failing: failed > 0 && answered === 0,
      lastError: String(row.last_error || "").slice(0, 160)
    };
  });
}
