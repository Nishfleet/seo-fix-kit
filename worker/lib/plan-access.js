import { hasFixFileSubscription } from "../../shared/offers.js";
import { json } from "./http.js";
import { offerEntitlementsForOwner } from "./offers.js";
import { hasReportUnlock } from "./paid-features.js";
import { readOnlyGraceCovers } from "./retention.js";

export const PLAN_REQUIRED_MESSAGE =
  "This report's details and fixes come with a paid plan, or unlock just this report with a Fix Pack.";

/** @param {Partial<Env>} env @returns {boolean} */
export function teaserReportsOn(env) {
  return String(env.SEOFIXKIT_TEASER_REPORTS || "").toLowerCase() === "true";
}

/** @param {Env} env
 * @param {{ accessMode?: unknown, ownerEmail?: string } | null | undefined} access
 * @param {string} [reportId]
 * @returns {Promise<boolean>}
 */
export async function hasFullReportAccess(env, access, reportId = "") {
  if (!teaserReportsOn(env)) return true;
  if (access?.accessMode === "founder-override") return true;
  const ownerEmail = access?.ownerEmail || "";
  if (!ownerEmail) return false;
  if (await hasReportUnlock(env, ownerEmail, reportId)) return true;
  if (hasFixFileSubscription(await offerEntitlementsForOwner(env, ownerEmail))) return true;
  return readOnlyGraceCovers(env, ownerEmail, reportId);
}

export function planRequiredResponse() {
  return json({ error: PLAN_REQUIRED_MESSAGE, code: "PLAN_REQUIRED" }, 402);
}
