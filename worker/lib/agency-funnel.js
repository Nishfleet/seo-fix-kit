import { KEPT_FIX_PACK_SQL } from "./paid-features.js";

export const AGENCY_FUNNEL_ORDER = [
  "requested",
  "unlocked",
  "wordpressConnected",
  "fixApplied",
  "rerunConfirmed",
  "paid"
];

export const AGENCY_FUNNEL_DEFINITIONS = {
  contacted: "Agency sites we sent a message to in the window, by any channel, as logged on the admin page.",
  contactedAsked:
    "Of those, agencies that then sent a free fix request naming their site, or from an address on their domain.",
  requested: 'Accounts that sent a support message starting "Free fix request" in the window.',
  unlocked: "Of those, accounts with a free report unlock that hasn't been undone.",
  wordpressConnected: "Of those who asked, accounts with a WordPress connection.",
  fixApplied: "Of those who asked, accounts with at least one fix applied through a CMS connection.",
  rerunConfirmed: "Of those who asked, accounts where Check it worked ran on an applied fix and its rerun finished.",
  paid: "Of those who asked, accounts with a Fix Pack kept (not refunded or lost to a dispute) or an active paid plan."
};

/** @param {string} table */
const owns = (table, column = "owner_email") => `lower(${table}.${column}) = req.owner`;

const AGENCY_FUNNEL_SQL = `WITH req AS (
    SELECT lower(COALESCE(NULLIF(owner_email, ''), email)) AS owner
      FROM support_messages
     WHERE created_at >= ?1 AND ltrim(message) LIKE 'Free fix request%'
     GROUP BY 1)
  SELECT
    COUNT(*) AS requested,
    COALESCE(SUM(EXISTS (SELECT 1 FROM report_grants g WHERE ${owns("g")} AND g.revoked_at IS NULL)), 0) AS unlocked,
    COALESCE(SUM(EXISTS (SELECT 1 FROM fix_connections c WHERE ${owns("c")} AND c.provider = 'wordpress')), 0)
      AS wordpressConnected,
    COALESCE(SUM(EXISTS (SELECT 1 FROM fix_applications a WHERE ${owns("a")} AND a.applied_at IS NOT NULL)), 0)
      AS fixApplied,
    COALESCE(SUM(EXISTS (
      SELECT 1 FROM fix_applications a JOIN audit_jobs j ON j.id = a.rerun_job_id
       WHERE ${owns("a")} AND a.verified_at IS NOT NULL AND j.status = 'completed')), 0) AS rerunConfirmed,
    COALESCE(SUM(
      EXISTS (SELECT 1 FROM fix_requests f WHERE ${owns("f")} AND ${KEPT_FIX_PACK_SQL})
      OR EXISTS (SELECT 1 FROM offer_entitlements e WHERE ${owns("e")} AND e.provider IN ('dodo', 'shopify')
                   AND e.status = 'active' AND e.revoked_at IS NULL)), 0) AS paid
  FROM req`;

const CONTACTED_SQL = `SELECT COUNT(*) AS contacted,
    COALESCE(SUM(EXISTS (
      SELECT 1 FROM support_messages m
       WHERE m.created_at >= o.first_sent AND ltrim(m.message) LIKE 'Free fix request%'
         AND (instr(lower(m.message), o.agency_site) > 0
              OR lower(COALESCE(NULLIF(m.owner_email, ''), m.email)) LIKE '%@' || o.agency_site
              OR lower(COALESCE(NULLIF(m.owner_email, ''), m.email)) LIKE '%.' || o.agency_site))), 0) AS contactedAsked
  FROM (SELECT agency_site, MIN(sent_at) AS first_sent FROM agency_outreach WHERE sent_at >= ?1 GROUP BY agency_site) o`;

/** @param {Env} env
 * @param {string} sinceIso */
export async function agencyFunnel(env, sinceIso) {
  const [row = {}, sent = {}] = await Promise.all([
    env.WAITLIST_DB.prepare(AGENCY_FUNNEL_SQL).bind(sinceIso).first(),
    env.WAITLIST_DB.prepare(CONTACTED_SQL).bind(sinceIso).first()
  ]).then((rows) => rows.map((value) => value || {}));
  const steps = Object.fromEntries(AGENCY_FUNNEL_ORDER.map((key) => [key, Number(row[key]) || 0]));
  const ofRequested = Object.fromEntries(
    AGENCY_FUNNEL_ORDER.map((key) => [
      key,
      steps.requested ? Math.round((steps[key] / steps.requested) * 1000) / 10 : null
    ])
  );
  const contacted = Number(sent.contacted) || 0;
  const contactedAsked = Number(sent.contactedAsked) || 0;
  return {
    order: AGENCY_FUNNEL_ORDER,
    contacted,
    contactedAsked,
    askedOfContacted: contacted ? Math.round((contactedAsked / contacted) * 1000) / 10 : null,
    steps,
    ofRequested,
    definitions: AGENCY_FUNNEL_DEFINITIONS
  };
}

const PASSES_SQL = `SELECT agency_site, pass_reason, uses_instead FROM agency_outreach o
  WHERE outcome = 'passed' AND sent_at >= ?1
    AND outcome_at = (SELECT MAX(outcome_at) FROM agency_outreach p WHERE p.agency_site = o.agency_site
                       AND p.outcome = 'passed' AND p.sent_at >= ?1)
  GROUP BY agency_site`;

/** @param {string[]} values */
const tally = (values) =>
  [
    ...values.reduce(
      (/** @type {Map<string, number>} */ counts, /** @type {string} */ value) =>
        counts.set(value, (counts.get(value) || 0) + 1),
      new Map()
    )
  ]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

/** @description Agencies that passed in the window, counted once each by their latest answer, with why and what they use instead, most common first. @param {Record<string, string>} reasons
 * @param {Env} env
 * @param {string} sinceIso */
export async function agencyPasses(env, sinceIso, reasons) {
  const rows =
    /** @type {D1Result<{ uses_instead: string | null, pass_reason: string }>} */ (
      await env.WAITLIST_DB.prepare(PASSES_SQL).bind(sinceIso).all()
    ).results || [];
  const named = new Map();
  for (const row of rows) {
    const tool = String(row.uses_instead || "").trim();
    if (tool && !named.has(tool.toLowerCase())) named.set(tool.toLowerCase(), tool);
  }
  return {
    passed: rows.length,
    passReasons: tally(rows.map((row) => reasons[row.pass_reason] || "Other")),
    usesInstead: tally(
      rows
        .map((row) =>
          named.get(
            String(row.uses_instead || "")
              .trim()
              .toLowerCase()
          )
        )
        .filter(Boolean)
    ).slice(0, 8)
  };
}
