import {
  agencyWorkspaceAccessFromEntitlements,
  monitoringAccessFromEntitlements,
  offerCatalog
} from "../../shared/offers.js";
import {
  dodoAgencyCheckoutConfigStatus,
  dodoMonitoringCheckoutConfigStatus,
  dodoRepairSprintCheckoutConfigStatus
} from "../../shared/dodo.js";
import { agencyAddonLimits } from "./addons.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { proSeats } from "../../shared/pricing-flags.js";
import { reportDomainsOn } from "./report-domain-claims.js";

/** @typedef {import("../../shared/offers.js").OfferEntitlementRow} OfferEntitlementRow */

/** @param {Env} env
 * @param {string} ownerEmail
 * @returns {Promise<OfferEntitlementRow[]>}
 */
async function offerEntitlementsForOwner(env, ownerEmail) {
  if (!ownerEmail) return [];
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT * FROM offer_entitlements WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 20`
    )
      .bind(ownerEmail)
      .all();
    return /** @type {OfferEntitlementRow[]} */ (rows.results);
  } catch {
    return [];
  }
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {Record<string, unknown>} [options]
 * @returns {Promise<ReturnType<typeof offerCatalog>>}
 */
async function offerCatalogForOwner(env, ownerEmail, options = {}) {
  const entitlements = await offerEntitlementsForOwner(env, ownerEmail);
  return offerCatalog({
    monitoringCheckoutReady: await monitoringCheckoutReady(env),
    repairSprintCheckoutReady: dodoRepairSprintCheckoutConfigStatus(env).checkoutReady,
    agencyCheckoutReady: await agencyCheckoutReady(env),
    ...options,
    entitlements
  });
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {number} [activeCount]
 * @returns {Promise<ReturnType<typeof monitoringAccessFromEntitlements>>}
 */
async function monitoringAccessForOwner(env, ownerEmail, activeCount = 0) {
  const [entitlements, addonLimits] = await Promise.all([
    offerEntitlementsForOwner(env, ownerEmail),
    agencyAddonLimits(env, ownerEmail)
  ]);
  return monitoringAccessFromEntitlements(entitlements, activeCount, {
    agencyExtraSites: addonLimits.clientSites || 0,
    checkoutLive: await monitoringCheckoutReady(env),
    paidOnly: String(env?.SEOFIXKIT_TEASER_REPORTS || "").toLowerCase() === "true"
  });
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {Record<string, unknown>} [usage]
 * @returns {Promise<ReturnType<typeof agencyWorkspaceAccessFromEntitlements>>}
 */
async function agencyWorkspaceAccessForOwner(env, ownerEmail, usage = {}) {
  const [entitlements, addonLimits] = await Promise.all([
    offerEntitlementsForOwner(env, ownerEmail),
    agencyAddonLimits(env, ownerEmail)
  ]);
  return agencyWorkspaceAccessFromEntitlements(entitlements, usage, {
    checkoutLive: await agencyCheckoutReady(env),
    reportDomains: reportDomainsOn(env),
    addonLimits
  });
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ status: string, limits: Record<string, number> }} agency
 * @returns {Promise<number>}
 */
async function teamSeatLimitForOwner(env, ownerEmail, agency) {
  const base = Number(agency.limits.teamSeats || 0);
  const seats = proSeats(env);
  if (agency.status === "active" || !seats) return base;
  const entitlements = await offerEntitlementsForOwner(env, ownerEmail);
  const pro = entitlements.some(
    (row) => (row.offer_key || row.offerKey) === OFFER_KEYS.MONITORING && row.status === "active"
  );
  return pro ? Math.max(base, seats) : base;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @returns {Promise<"Agency" | "Pro" | "">}
 */
async function paidPlanName(env, ownerEmail) {
  const live = new Set(
    (await offerEntitlementsForOwner(env, ownerEmail))
      .filter((row) => row.status === "active")
      .map((row) => row.offer_key || row.offerKey)
  );
  if (live.has(OFFER_KEYS.AGENCY_WORKSPACE)) return "Agency";
  if (live.has(OFFER_KEYS.MONITORING)) return "Pro";
  return "";
}

/** @param {Env} env
 * @returns {Promise<boolean>}
 */
async function monitoringCheckoutReady(env) {
  if (!dodoMonitoringCheckoutConfigStatus(env).checkoutReady) return false;
  return monitoringEntitlementSchemaReady(env);
}

/** @param {Env} env
 * @returns {Promise<boolean>}
 */
async function agencyCheckoutReady(env) {
  if (!dodoAgencyCheckoutConfigStatus(env).checkoutReady) return false;
  return monitoringEntitlementSchemaReady(env);
}

/** @param {Env} env
 * @returns {Promise<boolean>}
 */
async function monitoringEntitlementSchemaReady(env) {
  const db = env.WAITLIST_DB;
  if (db && SCHEMA_READY.has(db)) return true;
  try {
    await Promise.all([
      db
        .prepare(
          "SELECT owner_email, offer_key, subscription_id, limits_json, revoked_at FROM offer_entitlements LIMIT 1"
        )
        .first(),
      db.prepare("SELECT owner_email, offer_key, event FROM offer_entitlement_events LIMIT 1").first()
    ]);
    SCHEMA_READY.add(db);
    return true;
  } catch {
    return false;
  }
}

const SCHEMA_READY = new WeakSet();

export {
  agencyCheckoutReady,
  agencyWorkspaceAccessForOwner,
  offerCatalogForOwner,
  offerEntitlementsForOwner,
  monitoringAccessForOwner,
  monitoringCheckoutReady,
  paidPlanName,
  teamSeatLimitForOwner
};
