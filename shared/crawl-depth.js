import { forCount } from "./for-count.js";

export const CRAWL_DEPTH_TIERS = [
  { id: "lite", label: "Lite check", pages: 1, description: "Your homepage only. No site verification needed." },
  { id: "quick", label: "Quick check", pages: 10, description: "Your homepage and up to 9 more pages." },
  { id: "site", label: "Site crawl", pages: 100, description: "Up to 100 pages. Fits most small sites." },
  {
    id: "deep",
    label: "Deep crawl",
    pages: 1000,
    description: "Up to 1,000 pages for larger sites. Runs in the background and emails you when it is done."
  }
];

export const DEFAULT_CRAWL_PAGES = 10;
export const SELF_SERVE_MAX_CRAWL_PAGES = 1000;
export const CRAWLRAVEN_PUBLIC_CRAWL_PAGES = 50000;
export const CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES = 100000;

/** @typedef {{ status?: string, revoked_at?: unknown, revokedAt?: unknown, offer_key?: string, offerKey?: string }} EntitlementRow */

/** @param {unknown} value the requested page count
 * @param {{ defaultPages?: number, maxPages?: number }} [options] */
export function normalizeCrawlLimit(value, options = {}) {
  const defaultPages = Number(options.defaultPages || DEFAULT_CRAWL_PAGES);
  const maxPages = Number(options.maxPages || SELF_SERVE_MAX_CRAWL_PAGES);
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return defaultPages;
  return Math.min(Math.max(Math.round(parsed), 1), maxPages);
}

/** @param {unknown} value */
export function crawlDepthTierFor(value) {
  const pages = normalizeCrawlLimit(value);
  return (
    CRAWL_DEPTH_TIERS.find((tier) => tier.pages === pages) || {
      id: "custom",
      label: `${pages} ${forCount(pages, "page", "pages")}`,
      pages,
      description: "Custom crawl depth."
    }
  );
}

/** @param {unknown} value */
export function crawlDepthSummary(value) {
  const pages = normalizeCrawlLimit(value);
  const tier = crawlDepthTierFor(pages);
  return {
    pages,
    tierId: tier.id,
    tierLabel: tier.label,
    selfServeMaxPages: SELF_SERVE_MAX_CRAWL_PAGES,
    crawlRavenPublicPages: CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
    crawlRavenEnterprisePages: CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES,
    parityGapPages: Math.max(CRAWLRAVEN_PUBLIC_CRAWL_PAGES - pages, 0)
  };
}

export const LARGE_CRAWL_PLANS = {
  pro: { id: "pro", label: "Pro", offerKey: "proof_monitoring", pagesPerCrawl: 10000, crawlsPerMonth: 4 },
  agency: { id: "agency", label: "Agency", offerKey: "agency_workspace", pagesPerCrawl: 50000, crawlsPerMonth: 20 }
};

/** @param {(EntitlementRow | null | undefined)[] | null} [entitlements] */
export function largeCrawlPlanFor(entitlements = []) {
  const active = new Set(
    (entitlements || [])
      .filter((row) => row?.status === "active" && !row.revoked_at && !row.revokedAt)
      .map((row) => row?.offer_key || row?.offerKey)
  );
  if (active.has(LARGE_CRAWL_PLANS.agency.offerKey)) return LARGE_CRAWL_PLANS.agency;
  if (active.has(LARGE_CRAWL_PLANS.pro.offerKey)) return LARGE_CRAWL_PLANS.pro;
  return null;
}
