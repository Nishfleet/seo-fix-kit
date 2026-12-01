import { hasFixFileSubscription } from "../../shared/offers.js";
import { json } from "./http.js";
import { offerEntitlementsForOwner } from "./offers.js";
import { hasPaidFixPackForReport } from "./paid-features.js";

export const PLAN_REQUIRED_MESSAGE =
  "This report's details and fixes come with a paid plan, or unlock just this report with a Fix Pack.";

/** @param {Partial<Env>} env
 * @returns {boolean}
 */
export function teaserReportsOn(env) {
  return String(env?.SEOFIXKIT_TEASER_REPORTS || "").toLowerCase() === "true";
}

/** @param {Env} env
 * @param {{ ownerEmail?: string, accessMode?: unknown } | null} access
 * @param {string} [reportId]
 * @returns {Promise<boolean>}
 */
export async function hasFullReportAccess(env, access, reportId = "") {
  if (!teaserReportsOn(env)) return true;
  if (access?.accessMode === "founder-override") return true;
  const ownerEmail = access?.ownerEmail || "";
  if (!env.WAITLIST_DB || !ownerEmail) return false;
  if (await hasPaidFixPackForReport(env, ownerEmail, reportId)) return true;
  return hasFixFileSubscription(await offerEntitlementsForOwner(env, ownerEmail));
}

export function planRequiredResponse() {
  return json({ error: PLAN_REQUIRED_MESSAGE, code: "PLAN_REQUIRED" }, 402);
}
