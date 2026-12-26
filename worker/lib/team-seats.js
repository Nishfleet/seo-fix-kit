import { agencyWorkspaceAccessForOwner, teamSeatLimitForOwner } from "./offers.js";
import { hasAgencyExtras, hasAnyPaidPlan } from "./paid-features.js";
import { teaserReportsOn } from "./plan-access.js";

/** @param {Env} env @param {string} ownerEmail @param {{ accessMode?: unknown } | null} [access] */
export async function teammatesAllowed(env, ownerEmail, access = null) {
  if (!teaserReportsOn(env)) return true;
  if (await hasAnyPaidPlan(env, ownerEmail, access)) return true;
  return hasAgencyExtras(env, ownerEmail, access);
}

/** @param {Env} env @param {string} ownerEmail @param {{ accessMode?: unknown } | null} [access] */
export async function workspaceSeats(env, ownerEmail, access = null) {
  /** @type {D1Result<{ id: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id FROM team_members WHERE owner_email = ? AND status = 'active' AND (revoked_at IS NULL OR revoked_at = '')
      ORDER BY created_at ASC, id ASC LIMIT 200`
  )
    .bind(ownerEmail)
    .all();
  const ids = (rows.results || []).map((row) => String(row.id));
  const agency = await agencyWorkspaceAccessForOwner(env, ownerEmail, { teamSeats: ids.length });
  const allowed = agency.status === "active" || (await teammatesAllowed(env, ownerEmail, access));
  const limit = allowed ? Math.max(0, Number(await teamSeatLimitForOwner(env, ownerEmail, agency)) || 0) : 0;
  return { agency, limit, count: ids.length, seated: new Set(ids.slice(0, limit)), allowed };
}
