/** @description Collects PageSpeed Insights results for an audit: one request per page through the given fetch implementation, the home page summary with its rendered-browser fallback, and the top pages per site section. Parsing the response lives in pagespeed.js. */
import { VERSION } from "../audit-basics.js";
import { PAGESPEED_REASONS, pageSpeedFailureReason, retryOnceOnTransient } from "../failure-modes.js";
import { pathSection } from "./crawl.js";
import { buildRenderedPerformanceSummary, parsePageSpeedResult, shouldRunPageSpeed } from "./pagespeed.js";

export const PAGESPEED_TOP_PAGES = 6;

/** @description The home page's performance block: PageSpeed Insights when it answered, otherwise the rendered-browser measurements with the reason. */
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
      reason: error.message || "PageSpeed Insights did not return performance data.",
      ...fallback
    };
  }
}

/** @description PageSpeed Insights for the best-linked indexable page of each site section, up to PAGESPEED_TOP_PAGES, keyed by page URL. */
export async function collectTopPagePerformance(startUrl, pages, options, pageSpeedFor) {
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
export async function fetchPageSpeedInsights(fetchImpl, url, options = {}) {
  if (typeof options.pageSpeedFetcher === "function") {
    return options.pageSpeedFetcher(url);
  }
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
