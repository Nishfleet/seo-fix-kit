/** @description Report sections auditUrl builds from the crawled pages: the base report object, the warnings about pages the crawl could not audit, and the page-quality sections (content policy, quality, buying psychology, carbon). Each takes what it reads by name. */
import { crawlDepthSummary } from "../crawl-depth.js";
import { CRAWL_USER_AGENTS, crawlSettingsSummary } from "../crawl-settings.js";
import { buildCustomExtraction } from "../custom-extraction.js";
import { contentPolicyFindings } from "../content-policy.js";
import { buildQualityAudit } from "../quality-audit.js";
import { robotsAccess } from "../robots-access.js";
import { robotsUnreachable } from "../site-audit-rules.js";
import { renderCoverage } from "../render-sampling.js";
import { buildBuyingPsychology } from "../buying-psychology.js";
import { carbonSummary } from "../site-signal-rules.js";
import { DOCS } from "./limits.js";
import { landedAddress, pathLabel, sitemapLooksHtml } from "./page-helpers.js";
import { byteLength, robotsBodyForFixes, robotsStatusText } from "./crawl.js";

/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").FetchedText} FetchedText */
/** @typedef {{ title: string, body: string, detail: string }} ReportWarning */
/** @typedef {{ count?: number, reason?: string, browserLost?: boolean, errorPages?: number }} FailedPages */

/** @description Builds the report's first shape from the crawl: identity, timing, pages, performance, discovery files and the fix pack.
 * @param {{ clock: import("./types").AuditClock, findings: import("./types").AuditFinding[], fixPack: import("./types").FixPackItem[], llmsTxt?: Partial<import("./types").TextFetchResult>, maxPages: number, origin: string, pagePerformance: Awaited<ReturnType<typeof import("./performance.js").collectTopPagePerformance>>, pages: AuditPage[], performance: Awaited<ReturnType<typeof import("./performance.js").collectPerformanceInsights>>, robots: FetchedText | null, sideHome?: AuditPage | null, siteHome?: AuditPage | null, sitemap?: FetchedText | null, startUrl: string, startedAt: number }} context
 */
export function buildBaseReport({
  clock,
  findings,
  fixPack,
  llmsTxt,
  maxPages,
  origin,
  pagePerformance,
  pages,
  performance,
  robots,
  sideHome,
  siteHome,
  sitemap,
  startUrl,
  startedAt
}) {
  return {
    id: `${new URL(startUrl).hostname.replace(/[^a-z0-9]+/gi, "-")}-${startedAt.toString(36)}`,
    url: startUrl,
    origin,
    scannedAt: new Date(startedAt).toISOString(),
    durationMs: clock.now() - startedAt,
    score: 0,
    summary: /** @type {ReturnType<typeof import("./finalize-report.js").summarize> | null} */ (null),
    crawlDepth: crawlDepthSummary(maxPages),
    renderCoverage: renderCoverage(pages),
    warnings: /** @type {ReportWarning[]} */ ([]),
    docs: DOCS,
    performance,
    pagePerformance: [...pagePerformance].map(([url, result]) => ({
      url,
      performanceScore: result.performanceScore,
      category: result.category,
      labMetrics: result.labMetrics,
      fieldData: result.fieldData
    })),
    pages,
    pageSummaries: /** @type {ReturnType<typeof import("./finalize-report.js").buildPageSummaries>} */ ([]),
    findings,
    llmsTxt: discoveryFileSummary(llmsTxt),
    crawlerAccess: robotsAccess(robots, landedAddress(pages[0]) || startUrl),
    robotsTxt: robotsBodyForFixes(robots),
    sitemapUrl: sitemap?.ok && !sitemapLooksHtml(sitemap) ? sitemap.url || "" : "",
    ...(sideHome && siteHome === sideHome
      ? { siteHome: { url: landedAddress(sideHome), agentHead: sideHome.static?.agent?.head || null } }
      : {}),
    repairPlan: /** @type {import("./types").RepairPlanItem[]} */ ([]),
    repairBrief: "",
    fixPack
  };
}

/** @description Warns about pages the crawl left out (robots.txt, redirects, busy browsers, error pages, failures), records custom extraction and crawl settings, and notes a custom user agent on blocked-page fixes.
 * @param {{ warnings: ReportWarning[], partial?: { reason: string, pagesNotAudited: number }, customExtraction?: NonNullable<ReturnType<typeof buildCustomExtraction>>, crawlSettings?: import("../crawl-settings.js").CrawlSettings & { summary: string[] } }} report
 * @param {{ crawlSettings: import("../crawl-settings.js").CrawlSettings, extractionRules: import("../custom-extraction.js").ExtractionRule[], failedPages?: FailedPages | null, findings: import("./types").AuditFinding[], options: { crawlAuthUsed?: unknown }, pages: AuditPage[], robots: FetchedText | null, robotsAgent: string, robotsRedirects: { from: string, to: string }[], robotsSkipped: Set<string>, startUrl: string, tabs: { rawOnly?: boolean } }} context
 */
export function addCrawlWarnings(
  report,
  {
    crawlSettings,
    extractionRules,
    failedPages,
    findings,
    options,
    pages,
    robots,
    robotsAgent,
    robotsRedirects,
    robotsSkipped,
    startUrl,
    tabs
  }
) {
  if (robotsSkipped.size && robotsUnreachable(robots)) {
    report.warnings.push({
      title: "robots.txt could not be read, so this audit stopped at the start page",
      body: `${robotsStatusText(robots)}, and a crawler must then treat the whole site as off-limits (RFC 9309, and Google for a 429), so we audited only the page you entered and left ${robotsSkipped.size} linked ${robotsSkipped.size === 1 ? "page" : "pages"} out. Google does the same and stops crawling the site.`,
      detail: "Make /robots.txt answer 200 with your rules, or 404 if you have none, then run the audit again."
    });
  } else if (robotsSkipped.size) {
    report.warnings.push({
      title: "robots.txt kept some pages out of this audit",
      body: `${robotsSkipped.size} linked ${robotsSkipped.size === 1 ? "page is" : "pages are"} disallowed for our crawler by robots.txt, so ${robotsSkipped.size === 1 ? "it was" : "they were"} not audited.`,
      detail: `To include them, add "User-agent: ${robotsAgent}" followed by "Allow: /" to robots.txt.`
    });
  }
  if (robotsRedirects.length) {
    const hops = robotsRedirects
      .slice(0, 5)
      .map(({ from, to }) => `${pathLabel(from, startUrl)} → ${pathLabel(to, startUrl)}`);
    report.warnings.push({
      title: "Some links redirect to pages robots.txt blocks",
      body: `${robotsRedirects.length} crawled ${robotsRedirects.length === 1 ? "link redirects" : "links redirect"} to a page robots.txt disallows, so the target was left out of this audit, and search engines won't crawl it either: ${hops.join(", ")}.`,
      detail:
        "Point these links at the final, crawlable URL, or allow the redirect target in robots.txt if it should be indexed."
    });
  }
  if (tabs.rawOnly)
    report.warnings.push({
      title: "Our audit browsers were busy, so this audit read the raw HTML",
      body: "Rather than keep you waiting, we checked each page's HTML as served, without running its JavaScript. Content added by scripts, load times and accessibility checks in a browser are not in this report.",
      detail: "Run the audit again later for the full browser checks."
    });
  if (failedPages?.errorPages)
    report.warnings.push({
      title: `${failedPages.errorPages} ${failedPages.errorPages === 1 ? "page showed" : "pages showed"} an error page`,
      body: `${failedPages.errorPages} linked ${failedPages.errorPages === 1 ? "page" : "pages"} answered with a bot check, a CDN or server error, or a parked or default page instead of content, so ${failedPages.errorPages === 1 ? "it was" : "they were"} left out and not graded.`,
      detail:
        "Open those links in a normal browser. If they fail there too, fix them or remove the links; if only crawlers are blocked, allow verified bots in your firewall."
    });
  if (failedPages?.count) {
    report.warnings.push(failedPagesWarning(failedPages));
    if (failedPages.browserLost) report.partial = { reason: "browser-lost", pagesNotAudited: failedPages.count };
  }
  const customExtraction = buildCustomExtraction(extractionRules, pages);
  if (customExtraction) report.customExtraction = customExtraction;
  const crawlSettingsUsed = crawlSettingsSummary(crawlSettings, Boolean(options.crawlAuthUsed));
  if (crawlSettingsUsed.length) report.crawlSettings = { ...crawlSettings, summary: crawlSettingsUsed };
  const sentAs = CRAWL_USER_AGENTS[crawlSettings.userAgent]?.value
    ? CRAWL_USER_AGENTS[crawlSettings.userAgent].label
    : "";
  if (sentAs)
    for (const finding of findings)
      if (/^Plain requests can't read this page/.test(finding.title || ""))
        finding.fix = `${finding.fix} This site's crawl settings send audits as ${sentAs}, so a rule that allows SEOFixKit doesn't cover them: switch User agent back to SEO Fix Kit in crawl settings, or allow that agent too.`;
  for (const page of pages) delete page.extraction;
}

/** @description Adds the content-policy, quality, buying-psychology and carbon sections, clears the per-page facts they used, and returns the ones whose findings join the site list.
 * @param {{ contentPolicy?: ReturnType<typeof contentPolicyFindings>["summary"], qualityAudit?: Partial<ReturnType<typeof buildQualityAudit>>, buyingPsychology?: NonNullable<ReturnType<typeof buildBuyingPsychology>["summary"]>, carbon?: Omit<NonNullable<ReturnType<typeof carbonSummary>>, "heaviest"> & { heaviestPath: string } }} report
 * @param {{ imageProbes?: (import("../quality-audit.js").ImageProbe | null)[], options: { searchQualityPages?: import("../quality-audit.js").QualitySearch | null, rankTracking?: import("../content-signals.js").RankTracking | null, searchPerformance?: { totals?: { sessions?: number } } }, origin: string, pages: AuditPage[], policyRules: import("../content-policy.js").PolicyRule[] }} context
 */
export function addPageQualitySections(report, { imageProbes, options, origin, pages, policyRules }) {
  const contentPolicy = policyRules.length ? contentPolicyFindings(policyRules, pages) : null;
  for (const page of pages) delete page.policyHits;
  if (contentPolicy) report.contentPolicy = contentPolicy.summary;
  const qualityAudit = buildQualityAudit({
    pages,
    search: options.searchQualityPages || null,
    origin,
    imageProbes,
    rankTracking: options.rankTracking || null
  });
  for (const page of pages) delete page.static?.qualityFacts;
  if (qualityAudit.status === "ready") {
    report.qualityAudit = { ...qualityAudit };
    delete report.qualityAudit.findings;
  }
  const buyingPsychology = buildBuyingPsychology({
    pages,
    skipTitles: (qualityAudit.findings || []).some((finding) =>
      /testimonials or customer logos/i.test(String(finding.title))
    )
      ? ["No customer proof on home"]
      : []
  });
  for (const page of pages) delete page.buying;
  if (buyingPsychology.summary) report.buyingPsychology = buyingPsychology.summary;
  const carbon = carbonSummary(pages, { sessions28: options.searchPerformance?.totals?.sessions || 0 });
  if (carbon) {
    const { heaviest, ...stored } = carbon;
    report.carbon = {
      ...stored,
      heaviestPath: heaviest ? new URL(String(heaviest.page.finalUrl || heaviest.page.url)).pathname : ""
    };
  }
  return { contentPolicy, qualityAudit, buyingPsychology };
}

/** @param {Partial<import("./types").TextFetchResult>} [file] */
export function discoveryFileSummary(file = {}) {
  const body = String(file.body || "");
  const lead = body.replace(/^\s*(?:<!--[\s\S]*?-->\s*|<\?xml[^>]*>\s*)*/, "");
  const markdownTitle = /^#\s+\S/m.test(body);
  const servedAsHtml = /html/i.test(file.contentType || "");
  const html =
    Boolean(file.ok) &&
    (/^<(?:!doctype|html)\b/i.test(lead) ||
      (!markdownTitle && /^<[a-z]/i.test(lead) && (servedAsHtml || /<body[\s>]/i.test(body))));
  return {
    ok: Boolean(file.ok) && !html,
    ...(html ? { html: true } : {}),
    status: file.status ?? null,
    url: file.url || "",
    contentType: file.contentType || "",
    contentLength: Number(file.contentLength || byteLength(body)),
    bodySample: body.slice(0, 500),
    responseTimeMs: file.responseTimeMs || null,
    error: file.error || ""
  };
}

/** @param {FailedPages} failedPages */
function failedPagesWarning({ count, reason, browserLost }) {
  return {
    title: `${count} ${count === 1 ? "page" : "pages"} could not be loaded`,
    body: `${count} ${count === 1 ? "page was" : "pages were"} left out of this audit because ${reason || "the pages did not load"}. The score and findings only cover the pages we could load.`,
    detail: browserLost
      ? "This report is partial. Run the audit again to cover the rest of the site."
      : "Run the audit again later. If the same pages keep failing, check that they load in a normal browser."
  };
}
