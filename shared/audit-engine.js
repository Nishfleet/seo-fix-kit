/** @description Public entry point of the audit engine. The work lives in shared/audit/; this file only re-exports the names other code imports from here. */
export {
  clampPageLimit,
  competitorUrlsKey,
  createAuditEngine,
  normalizeCompetitorUrlsList,
  pageIssueCounts,
  parseAuditCompetitorUrls
} from "./audit/engine.js";
export { brokenPageAssets, rawHtmlUnavailable } from "./audit/crawl-site.js";
export { agenticBrowsingOf, pageSpeedOpportunityIds } from "./audit/pagespeed.js";
export { buildRepairBrief } from "./audit/repair-brief.js";
export { SITEMAP_PROBE_PATHS, readBytesLimited, readTextLimited, sectionSpread } from "./audit/crawl.js";
export { GOOGLEBOT_HTML_BYTES, ROBOTS_MAX_BYTES } from "./audit/limits.js";
export { isSameOriginInfraFailure, isThrottledResource } from "./audit/page-helpers.js";
export { siteHeadingContext } from "./audit/rules/index.js";
export { isTransientCanonicalProbeFailure } from "./audit/rules/page-signals.js";
export { isSessionPath, redirectsToHomepage } from "./audit/rules/page-resources.js";
export { brokenAssetGroups, isSlowResource, sitewideBrokenLinks } from "./audit/rules/site-links.js";
export { decodeHtmlBytes, extractStaticFacts, tagAttributes } from "./audit/static-facts.js";
export { issuePatternKey } from "./fix-patterns.js";
export { projectedScore, withScoreGains } from "./score-gains.js";
export { escapeHtml } from "./html.js";
export { hreflangSlip } from "./iso-codes.js";
export { isBotWall, isChallenged } from "./bot-walls.js";
export { VERSION, normalizeUrl, publicAuditUrlStatus } from "./audit-basics.js";
export { ROOT_PUBLIC_LASTMODS, ROOT_PUBLIC_PATHS, ROOT_UNDATED_PATHS, rootSitemap } from "./root-sitemap.js";
