/** @description Requests auditUrl starts around the crawl: the site files and probes it fetches as soon as the origin is known, and the side tasks that wait on the crawl (the site home, consent probe, URL inventory, competitor sitemaps and the browser release). Each takes what it reads by name and returns the pending results. */
import { ownRobotsTxt } from "../ai-access-policy.js";
import { normalizeUrl, publicAuditUrlStatus } from "../audit-basics.js";
import { rootSitemap } from "../root-sitemap.js";
import { buildCrawlInventory } from "../crawl-inventory.js";
import { fetchCompetitorSitemapPages } from "../competitor-sitemaps.js";
import { hostVariantProbes } from "../site-audit-rules.js";
import { isPrivateHost } from "../url-safety.js";
import { isSiteHomePage, isSiteHomeUrl } from "./page-helpers.js";
import { discoverSitemap } from "./crawl.js";

/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").FetchedText} FetchedText */
/** @typedef {import("./types").UrlGuard} UrlGuard */
/** @typedef {import("./types").PrivateDnsGuard} PrivateDnsGuard */
/** @typedef {import("./crawl-site.js").RenderTabs} RenderTabs */
/** @typedef {ReturnType<typeof import("./crawl.js").createCrawlPolicy>} CrawlPolicy */
/** @typedef {{ competitorUrls?: unknown, competitor_urls?: unknown, competitors?: unknown, [field: string]: unknown }} CompetitorUrlInput */
/** @typedef {{ appOrigin?: string, fetchText: (url: string) => Promise<FetchedText>, options: { appOrigin?: string, skipSiteProbes?: boolean }, origin: string, startUrl: string, startedAt: number }} SiteFetchInput */
/** @typedef {{ allowLocalAudits?: boolean, browserPending?: unknown, competitorsPending?: Promise<unknown> | null, crawlPending: Promise<{ checkpoint?: unknown, pages: AuditPage[] }>, crawlPolicy: CrawlPolicy, fetchImpl: (input: string, init?: RequestInit) => Promise<Response>, inspectPage: (url: string, tabs: RenderTabs, extraction: never[], options: { polite?: CrawlPolicy["polite"] }) => Promise<import("./types").AddressedPage | null>, maxPages: number, options: CompetitorUrlInput & { crawlInventoryMaxUrls?: number, crawlInventoryMaxSitemaps?: number, skipCompetitors?: boolean }, origin: string, privateDnsGuard?: PrivateDnsGuard | null, robotsPending: Promise<FetchedText | null>, sitemapPending: Promise<{ url?: string, ok?: boolean } | null>, startConsentProbe: () => Promise<unknown>, startUrl: string, stopAt?: number | null, tabs: RenderTabs & { close(): unknown }, urlGuard?: UrlGuard }} SideTaskInput */

/** @description Starts fetching robots.txt, the sitemap, llms.txt, a missing-page probe and the host variants. Our own app origin is answered from what we serve instead. */
/** @template {FetchedText} T @param {Omit<SiteFetchInput, "fetchText"> & { fetchText: (url: string) => Promise<T> }} input */
export function startSiteFetches({ appOrigin, fetchText, options, origin, startUrl, startedAt }) {
  const isAppOrigin = origin === (options.appOrigin || appOrigin);
  const robotsPending = isAppOrigin
    ? Promise.resolve({
        ok: true,
        status: 200,
        url: `${origin}/robots.txt`,
        body: ownRobotsTxt(origin)
      })
    : fetchText(`${origin}/robots.txt`);
  const sitemapPending = isAppOrigin
    ? Promise.resolve({ ok: true, status: 200, url: `${origin}/sitemap.xml`, body: rootSitemap(origin) })
    : discoverSitemap(origin, robotsPending, fetchText);
  const llmsPending = fetchText(`${origin}/llms.txt`);
  const notFoundProbeUrl = `${origin}/seo-fix-kit-missing-page-${startedAt.toString(36)}`;
  const notFoundProbePending = isAppOrigin ? Promise.resolve(null) : fetchText(notFoundProbeUrl);

  const skipSiteProbes = options.skipSiteProbes || isAppOrigin;
  const variantProbesPending = skipSiteProbes
    ? null
    : Promise.all(hostVariantProbes(startUrl).map((variant) => fetchText(variant.url)));
  return {
    isAppOrigin,
    robotsPending,
    sitemapPending,
    llmsPending,
    notFoundProbeUrl,
    notFoundProbePending,
    skipSiteProbes,
    variantProbesPending
  };
}

/** @description Starts the tasks that run beside the crawl or wait for it to finish without a checkpoint, and returns their pending results with the promise that the browser has been released. */
/** @template C @param {Omit<SideTaskInput, "startConsentProbe"> & { startConsentProbe: () => Promise<C> | null }} input */
export function startSideTasks({
  allowLocalAudits,
  browserPending,
  competitorsPending,
  crawlPending,
  crawlPolicy,
  fetchImpl,
  inspectPage,
  maxPages,
  options,
  origin,
  privateDnsGuard,
  robotsPending,
  sitemapPending,
  startConsentProbe,
  startUrl,
  stopAt,
  tabs,
  urlGuard
}) {
  const loadSiteHome = async () => {
    const homeUrl = `${new URL(origin).origin}/`;
    await crawlPolicy.ready;
    if (!crawlPolicy.allows(homeUrl)) return null;
    const home = await inspectPage(homeUrl, tabs, [], { polite: crawlPolicy.polite });
    return isSiteHomePage(home) ? home : null;
  };
  const siteHomePending = isSiteHomeUrl(startUrl)
    ? Promise.resolve(null)
    : maxPages === 1 && !stopAt
      ? loadSiteHome().catch(() => null)
      : crawlPending
          .then((crawl) => (crawl.checkpoint || crawl.pages.some(isSiteHomePage) ? null : loadSiteHome()))
          .catch(() => null);
  const consentPending = stopAt
    ? crawlPending.then(
        (crawl) => (crawl.checkpoint ? null : startConsentProbe()),
        () => null
      )
    : startConsentProbe();
  const crawledPagesPending = crawlPending.then((crawl) => crawl.pages);
  crawledPagesPending.catch(() => {});
  const startInventory = () =>
    Promise.all([robotsPending, sitemapPending]).then(([robots, sitemap]) =>
      buildCrawlInventory(startUrl, {
        robots,
        sitemap,
        pages: crawledPagesPending,
        maxUrls: options.crawlInventoryMaxUrls,
        maxSitemaps: options.crawlInventoryMaxSitemaps,
        allowPrivate: allowLocalAudits && isPrivateHost(startUrl),
        fetcher: fetchImpl,
        privateAddressResolver: privateDnsGuard,
        includeUrls: true
      })
    );
  const inventoryPending = stopAt
    ? crawlPending.then((crawl) => (crawl.checkpoint ? null : startInventory()))
    : startInventory();
  inventoryPending.catch(() => {});
  const fetchCompetitorSitemaps = () =>
    Promise.all(
      options.skipCompetitors
        ? []
        : normalizeCompetitorUrlsList(options.competitorUrls || options.competitors || [], startUrl, urlGuard).map(
            (competitorUrl) =>
              fetchCompetitorSitemapPages(competitorUrl, {
                fetcher: fetchImpl,
                privateAddressResolver: privateDnsGuard
              }).catch(() => null)
          )
    );
  const competitorSitemapsPending = stopAt
    ? crawlPending.then((crawl) => (crawl.checkpoint ? [] : fetchCompetitorSitemaps()))
    : fetchCompetitorSitemaps();
  competitorSitemapsPending.catch(() => {});
  const browserReleased = Promise.allSettled([crawlPending, competitorsPending, consentPending, siteHomePending]).then(
    () => (browserPending ? tabs.close() : null)
  );
  return { siteHomePending, consentPending, inventoryPending, competitorSitemapsPending, browserReleased };
}

/** @param {CompetitorUrlInput} [body] @param {string} [targetUrl] @param {UrlGuard} [urlGuard] @returns {{ ok: true, urls: string[] } | { ok: false, error: string }} */
export function parseAuditCompetitorUrls(body = {}, targetUrl = "", urlGuard = publicAuditUrlStatus) {
  const input = body.competitorUrls ?? body.competitor_urls ?? body.competitors ?? "";
  const raw = Array.isArray(input)
    ? input
    : String(input || "")
        .split(/[\n,]+/)
        .map((value) => value.trim());
  const urls = [];
  const seen = new Set();
  const targetHost = normalizedHostname(targetUrl);

  for (const value of raw) {
    if (!value) continue;
    if (urls.length >= 5) break;
    let normalized;
    try {
      normalized = normalizeUrl(value);
    } catch {
      return { ok: false, error: "Enter valid competitor URLs, one per line." };
    }
    const check = urlGuard(normalized);
    if (!check.ok) {
      return { ok: false, error: `Competitor ${value}: ${check.error}` };
    }
    const host = normalizedHostname(normalized);
    if (!host || host === targetHost || seen.has(host)) continue;
    seen.add(host);
    urls.push(normalized);
  }

  return { ok: true, urls };
}

/** @param {unknown} [values] @param {string} [targetUrl] @param {UrlGuard} [urlGuard] */
export function normalizeCompetitorUrlsList(values = [], targetUrl = "", urlGuard = publicAuditUrlStatus) {
  const result = parseAuditCompetitorUrls({ competitorUrls: values }, targetUrl, urlGuard);
  return result.ok ? result.urls : [];
}

/** @param {unknown} [values] */
export function competitorUrlsKey(values = []) {
  return normalizeCompetitorUrlsList(values).map(normalizedHostname).sort().join(",");
}

/** @param {string} [value] */
function normalizedHostname(value = "") {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}
