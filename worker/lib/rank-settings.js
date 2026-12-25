import { rankPlan } from "../../shared/rank-plan.js";
import { rankDailyAddonActive } from "./addons.js";
import { routeProviders } from "./provider-router.js";

/** @param {Partial<Env> | null | undefined} env */
export function dataForSeoOn(env) {
  return Boolean(String(env?.DATAFORSEO_LOGIN || "").trim() && String(env?.DATAFORSEO_PASSWORD || "").trim());
}

/** @param {Partial<Env> | null | undefined} env */
export function litescrapeOn(env) {
  return Boolean(String(env?.LITESCRAPE_API_KEY || "").trim()) && String(env?.LITESCRAPE_LIVE || "").trim() === "true";
}

/** @param {Partial<Env> | null | undefined} env */
export const serpReady = (env) => (/** @type {string} */ provider) => {
  if (provider === "dataforseo") return dataForSeoOn(env);
  if (provider === "litescrape") return litescrapeOn(env);
  return provider === "serper" && Boolean(String(env?.SERPER_API_KEY || "").trim());
};

/** @param {Partial<Env> | null | undefined} env */
export function serpProviders(env) {
  return routeProviders(env, "serp", serpReady(env));
}

/** @param {Partial<Env> | null | undefined} env */
export function dataForSeoRouted(env) {
  return serpProviders(env).includes("dataforseo");
}

/** @param {Partial<Env> | null | undefined} env */
export function serpProvider(env) {
  return serpProviders(env)[0] || "";
}

/** @param {Env} env @param {string} ownerEmail @param {any} plan @param {number} [now] */
export async function rankPlanFor(env, ownerEmail, plan, now = Date.now()) {
  const dailyAddon = plan ? await rankDailyAddonActive(env, ownerEmail, now) : false;
  const provider = dataForSeoRouted(env) ? "dataforseo" : serpProvider(env);
  return rankPlan(plan, { provider, dailyAddon });
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain @returns {Promise<string>} */
export async function rankDevicesFor(env, ownerEmail, domain) {
  if (!env?.WAITLIST_DB || !ownerEmail || !domain) return "desktop";
  try {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT devices FROM rank_device_sites WHERE owner_email = ? AND site_domain = ?`
    )
      .bind(ownerEmail, domain)
      .first();
    return /** @type {string} */ (row?.devices || "desktop");
  } catch (error) {
    console.error("Rank device setting could not be read", error);
    return "desktop";
  }
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain */
export async function rankPlaceFor(env, ownerEmail, domain) {
  if (!env?.WAITLIST_DB || !ownerEmail || !domain) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT place_code, place_name FROM rank_device_sites WHERE owner_email = ? AND site_domain = ?`
  )
    .bind(ownerEmail, domain)
    .first()
    .catch((/** @type {unknown} */ error) => {
      console.error("Rank place setting could not be read", error);
      return null;
    });
  const code = Number(row?.place_code) || 0;
  return code && row?.place_name ? { code, name: String(row.place_name) } : null;
}
