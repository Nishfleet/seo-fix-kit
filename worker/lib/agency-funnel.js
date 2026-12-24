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
  requested: 'Accounts that sent a support message starting "Free fix request" in the window.',
  unlocked: "Of those, accounts with a free report unlock that hasn't been undone.",
  wordpressConnected: "Of those who asked, accounts with a WordPress connection.",
  fixApplied: "Of those who asked, accounts with at least one fix applied through a CMS connection.",
  rerunConfirmed: "Of those who asked, accounts where Check it worked ran on an applied fix and its rerun finished.",
  paid: "Of those who asked, accounts with a Fix Pack kept (not refunded or lost to a dispute) or an active paid plan."
};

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

export async function agencyFunnel(env, sinceIso) {
  const row = (await env.WAITLIST_DB.prepare(AGENCY_FUNNEL_SQL).bind(sinceIso).first()) || {};
  const steps = Object.fromEntries(AGENCY_FUNNEL_ORDER.map((key) => [key, Number(row[key]) || 0]));
  const ofRequested = Object.fromEntries(
    AGENCY_FUNNEL_ORDER.map((key) => [
      key,
      steps.requested ? Math.round((steps[key] / steps.requested) * 1000) / 10 : null
    ])
  );
  return { order: AGENCY_FUNNEL_ORDER, steps, ofRequested, definitions: AGENCY_FUNNEL_DEFINITIONS };
}
