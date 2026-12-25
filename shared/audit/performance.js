/** @description Collects PageSpeed Insights results for an audit: one request per page through the given fetch implementation, the home page summary with its rendered-browser fallback, and the top pages per site section. Parsing the response lives in pagespeed.js. */
import { VERSION } from "../audit-basics.js";
import { PAGESPEED_REASONS, pageSpeedFailureReason, retryOnceOnTransient } from "../failure-modes.js";
import { pathSection } from "./crawl.js";
import { buildRenderedPerformanceSummary, parsePageSpeedResult, shouldRunPageSpeed } from "./pagespeed.js";

/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").CrawledPage} CrawledPage */
/** @typedef {import("./pagespeed.js").PageSpeedResponse} PageSpeedResponse */
/** @typedef {{ pageSpeedFetcher?: ((url: string) => PageSpeedResponse | Promise<PageSpeedResponse>) | null, pageSpeedApiKey?: string, pageSpeedSleep?: ((ms: number) => Promise<unknown>) | null }} PageSpeedFetchOptions */

export const PAGESPEED_TOP_PAGES = 6;

/** @description Gives a pending PageSpeed Insights answer at most waitMs, then resolves as a timeout so the audit falls back to its own browser's load times. With no waitMs the answer is awaited in full. */
/** @template T @param {Promise<T>} pending @param {number | undefined} waitMs @returns {Promise<T | { error: Error }>} */
export function pageSpeedWithin(pending, waitMs) {
  if (!(Number(waitMs) > 0)) return pending;
  let cancel = () => {};
  const late = new Promise((resolve) => {
    const id = setTimeout(() => resolve({ error: new Error(PAGESPEED_REASONS.timeout) }), Number(waitMs));
    cancel = () => clearTimeout(id);
  });
  return Promise.race([pending.finally(() => cancel()), late]);
}

/** @description The home page's performance block: PageSpeed Insights when it answered, otherwise the rendered-browser measurements with the reason. */
/** @param {AuditPage | null | undefined} homePage @param {Promise<{ raw?: PageSpeedResponse, error?: unknown } | null>} pageSpeedPending */
export async function collectPerformanceInsights(homePage, pageSpeedPending) {
  const fallback = buildRenderedPerformanceSummary(homePage);
  const pageSpeed = await pageSpeedPending;
  if (!pageSpeed) {
    return {
      status: "skipped",
      source: "rendered-lab",
      reason: "PageSpeed Insights skipped for local, private, or disabled runs.",
      ...fallback
    };
  }
  try {
    if (pageSpeed.error) throw pageSpeed.error;
    return {
      ...fallback,
      ...parsePageSpeedResult(pageSpeed.raw),
      status: "success",
      source: "pagespeed-insights-v5",
      strategy: "mobile"
    };
  } catch (error) {
    return {
      status: "unavailable",
      source: "rendered-lab",
      reason:
        /** @type {{ message?: string }} */ (error).message || "PageSpeed Insights did not return performance data.",
      ...fallback
    };
  }
}

/** @description PageSpeed Insights for the best-linked indexable page of each site section, up to PAGESPEED_TOP_PAGES, keyed by page URL. */
/** @param {string} startUrl @param {CrawledPage[]} pages @param {{ pageSpeed?: boolean, disabled?: boolean }} options @param {(url: string) => Promise<PageSpeedResponse> | undefined} pageSpeedFor */
export async function collectTopPagePerformance(startUrl, pages, options, pageSpeedFor) {
  /** @type {Map<string, ReturnType<typeof parsePageSpeedResult> & { status: string }>} */
  const results = new Map();
  if (!shouldRunPageSpeed(startUrl, options)) return results;
  const seenSections = new Set();
  const candidates = pages
    .slice(1)
    .filter((page) => page.indexability?.indexable)
    .sort((a, b) => (b.linkScore || 0) - (a.linkScore || 0))
    .filter((page) => {
      const section = pathSection(page.finalUrl || page.url);
      if (seenSections.has(section)) return false;
      seenSections.add(section);
      return true;
    })
    .slice(0, PAGESPEED_TOP_PAGES);
  const settled = await Promise.allSettled(
    candidates.map(async (page) => parsePageSpeedResult(await pageSpeedFor(page.finalUrl || page.url)))
  );
  settled.forEach((outcome, position) => {
    if (outcome.status === "fulfilled") results.set(candidates[position].url, { ...outcome.value, status: "success" });
  });
  return results;
}

/** @description Asks PageSpeed Insights (mobile) about one URL, with the agentic-browsing category when the API accepts it, retrying once on a transient failure. options.pageSpeedFetcher replaces the request in tests. */
/** @param {(input: string, init?: RequestInit) => Promise<Response>} fetchImpl @param {string} url @param {PageSpeedFetchOptions} [options] @returns {Promise<PageSpeedResponse>} */
export async function fetchPageSpeedInsights(fetchImpl, url, options = {}) {
  if (typeof options.pageSpeedFetcher === "function") {
    return options.pageSpeedFetcher(url);
  }
  /** @param {boolean} agentic */
  const request = (agentic) => {
    const endpoint = new URL("https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed");
    endpoint.searchParams.set("url", url);
    endpoint.searchParams.set("strategy", "mobile");
    endpoint.searchParams.append("category", "performance");
    if (agentic) endpoint.searchParams.append("category", "AGENTIC_BROWSING");
    endpoint.searchParams.set("locale", "en_US");
    if (options.pageSpeedApiKey) {
      endpoint.searchParams.set("key", options.pageSpeedApiKey);
    }
    return fetchImpl(endpoint.href, {
      headers: {
        "user-agent": `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; PageSpeed proof audit)`
      },
      signal: AbortSignal.timeout(45_000)
    });
  };
  /** @param {boolean} agentic */
  const send = (agentic) =>
    retryOnceOnTransient(() => request(agentic), { sleep: options.pageSpeedSleep }).catch((error) => {
      throw error?.name === "TimeoutError" ? new Error(PAGESPEED_REASONS.timeout, { cause: error }) : error;
    });
  let response = await send(true);
  if (response.status === 400) response = await send(false);
  if (!response.ok) {
    throw new Error(pageSpeedFailureReason(response.status));
  }
  return response.json();
}
