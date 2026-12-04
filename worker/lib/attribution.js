import { dodoAgencyAnnualProductId, dodoMonitoringAnnualProductId } from "../../shared/dodo.js";
import { OFFER_CATALOG, OFFER_KEYS } from "../../shared/offers.js";

const MAX_SOURCES = 8;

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

export async function salesBySource(env, sinceIso) {
  const db = env.WAITLIST_DB;
  const [leads, fixPacks, plans] = await Promise.all([
    db.prepare(`SELECT email, utm_source, referrer FROM waitlist_leads WHERE created_at >= ?`).bind(sinceIso).all(),
    db
      .prepare(
        "SELECT owner_email, payment_amount, payment_currency FROM fix_requests " +
          "WHERE is_test = 0 AND payment_amount > 0 AND paid_at >= ? AND refunded_at IS NULL"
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
  const bucket = (channel) => {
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

const monthlyPrice = (offerKey) => {
  const offer = OFFER_CATALOG.find((entry) => entry.key === offerKey);
  const match = String(offer?.priceRange || "").match(/^\$(\d+)\/mo$/);
  return match ? Number(match[1]) : 0;
};

export async function subscriptionSummary(env, sinceIso) {
  const [active, ended] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT offer_key, COUNT(*) AS n,
              SUM(CASE WHEN product_id IN (?, ?) THEN 1 ELSE 0 END) AS yearly
         FROM offer_entitlements
       WHERE status = 'active' AND revoked_at IS NULL AND provider IN ('dodo', 'shopify') AND offer_key IN (?, ?)
       GROUP BY offer_key`
    )
      .bind(
        dodoMonitoringAnnualProductId(env) || "-",
        dodoAgencyAnnualProductId(env) || "-",
        OFFER_KEYS.MONITORING,
        OFFER_KEYS.AGENCY_WORKSPACE
      )
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS n FROM offer_entitlement_events
       WHERE event = 'subscription_inactive' AND from_status = 'active' AND created_at >= ?`
    )
      .bind(sinceIso)
      .first()
  ]);
  const row = (key) => (active.results || []).find((entry) => entry.offer_key === key) || {};
  const pro = Number(row(OFFER_KEYS.MONITORING).n || 0);
  const agency = Number(row(OFFER_KEYS.AGENCY_WORKSPACE).n || 0);
  const proYearly = Number(row(OFFER_KEYS.MONITORING).yearly || 0);
  const agencyYearly = Number(row(OFFER_KEYS.AGENCY_WORKSPACE).yearly || 0);
  return {
    pro,
    agency,
    yearly: proYearly + agencyYearly,
    mrrUsd:
      (pro - proYearly) * monthlyPrice(OFFER_KEYS.MONITORING) +
      (agency - agencyYearly) * monthlyPrice(OFFER_KEYS.AGENCY_WORKSPACE),
    endedLast7Days: Number(ended?.n || 0)
  };
}
