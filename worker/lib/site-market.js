import { KEYWORD_MARKETS, marketFor } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";

export const domainMarket = (env, host) => marketFor(host || "", env?.KEYWORD_VOLUME_COUNTRY);

export async function chosenMarket(env, ownerEmail, host) {
  const site = registrableDomain(host || "");
  if (!env?.WAITLIST_DB || !ownerEmail || !site) return "";
  const row = await env.WAITLIST_DB.prepare(
    `SELECT market FROM rank_device_sites WHERE owner_email = ? AND site_domain = ?`
  )
    .bind(ownerEmail, site)
    .first()
    .catch(() => null);
  const market = String(row?.market || "").toUpperCase();
  return KEYWORD_MARKETS[market] ? market : "";
}

export async function siteMarket(env, ownerEmail, host) {
  return (await chosenMarket(env, ownerEmail, host)) || domainMarket(env, host);
}

export async function saveSiteMarket(env, ownerEmail, site, market, now = Date.now()) {
  const clean = KEYWORD_MARKETS[String(market || "").toUpperCase()] ? String(market).toUpperCase() : "";
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_device_sites (owner_email, site_domain, devices, market, updated_at) VALUES (?, ?, 'desktop', ?, ?)
      ON CONFLICT(owner_email, site_domain) DO UPDATE SET market = excluded.market, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, site, clean, new Date(now).toISOString())
    .run();
  await env.WAITLIST_DB.prepare(`UPDATE rank_daily_sites SET market = ? WHERE owner_email = ? AND site_domain = ?`)
    .bind(clean || domainMarket(env, site), ownerEmail, site)
    .run()
    .catch(() => null);
}
