import { PLAYBOOK_MAX_PAGES } from "./competitor-playbook.js";
import { buildCrawlInventory } from "./crawl-inventory.js";
import { registrableDomain } from "./link-graph.js";
import { fetchPublicUrl } from "./url-safety.js";

/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {import("./audit/types").PrivateDnsGuard} PrivateDnsGuard */

const COMPETITOR_SITEMAPS = 25;
const COMPETITOR_TIME_MS = 45_000;
const ROBOTS_TIMEOUT_MS = 5000;

/** @param {string} origin @param {AuditFetcher} fetcher @param {PrivateDnsGuard | null | undefined} privateAddressResolver */
async function fetchRobots(origin, fetcher, privateAddressResolver) {
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      new URL("/robots.txt", origin).href,
      {
        headers: { "user-agent": "SEOFixKit/0.9 (+https://seofixkit.com/bot; competitor-playbook)" },
        signal: AbortSignal.timeout(ROBOTS_TIMEOUT_MS)
      },
      { privateAddressResolver }
    );
    return response.ok ? { body: (await response.text()).slice(0, 200_000) } : {};
  } catch {
    return {};
  }
}

/** @param {string} url @param {{ fetcher: (input: string, init?: RequestInit) => Promise<Response>, privateAddressResolver?: ((hostname: string) => boolean | Promise<boolean>) | null, timeMs?: number }} options */
export async function fetchCompetitorSitemapPages(
  url,
  { fetcher, privateAddressResolver, timeMs = COMPETITOR_TIME_MS }
) {
  const deadline = Date.now() + timeMs;
  /** @type {AuditFetcher} */
  const bounded = (input, init) =>
    Date.now() > deadline ? Promise.reject(new Error("Competitor sitemap time limit reached.")) : fetcher(input, init);
  const robots = await fetchRobots(url, bounded, privateAddressResolver);
  const inventory = await buildCrawlInventory(url, {
    robots,
    maxUrls: PLAYBOOK_MAX_PAGES,
    maxSitemaps: COMPETITOR_SITEMAPS,
    fetcher: bounded,
    privateAddressResolver,
    includeUrls: true
  });
  return {
    domain: registrableDomain(url),
    source: "sitemap",
    truncated: Boolean(/** @type {{ truncated?: boolean }} */ (inventory.summary)?.truncated),
    pages: (inventory.urls || []).map((item) => ({ url: item.url, lastmod: item.lastmod }))
  };
}
