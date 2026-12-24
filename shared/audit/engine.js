/** @description The audit engine itself: createAuditEngine crawls, renders and inspects a site, then hands the facts to the rule families and finalizeReport. shared/audit-engine.js is its public entry point. */
import { ownRobotsTxt } from "../ai-access-policy.js";
import { presenceFindings } from "../presence-rules.js";
import { skillpackFindings } from "../skillpack-rules.js";
import { carouselFindings } from "../carousel-rules.js";
import { regionFindings } from "../region-rules.js";
import { cacheFindings, scrollPaginationFindings, shopifyThinPageFindings } from "../cache-scroll-rules.js";
import { emailObfuscationFindings } from "../cloudflare-rules.js";
import { buildPageSerpInsights } from "../serp-insights.js";
import { SCORING_METHOD } from "../fix-patterns.js";
import { normalizeUrl, publicAuditUrlStatus } from "../audit-basics.js";
import { RULES_VERSION, stampRuleIds } from "../rule-ids.js";
import { rootSitemap } from "../root-sitemap.js";
import { buildAiAnswerReadiness } from "../ai-answer-readiness.js";
import { buildBacklinkAudit } from "../backlink-audit.js";
import { buildCompetitorBenchmark } from "../competitor-benchmark.js";
import { crawlDepthSummary, normalizeCrawlLimit } from "../crawl-depth.js";
import {
  CRAWL_USER_AGENTS,
  EMPTY_CRAWL_SETTINGS,
  crawlScope,
  crawlSettingsSummary,
  profiledBrowser,
  profiledFetch,
  requestProfile
} from "../crawl-settings.js";
import { buildCustomExtraction, parseExtractionRules } from "../custom-extraction.js";
import { buildCrawlIntelligence } from "../crawl-intelligence.js";
import { buildCrawlInventory } from "../crawl-inventory.js";
import { buildCompetitorPlaybook } from "../competitor-playbook.js";
import { fetchCompetitorSitemapPages } from "../competitor-sitemaps.js";
import { buildGrowthOpportunities } from "../growth-opportunities.js";
import { buildKeywordRankAudit } from "../keyword-rank-audit.js";
import { buildContentRefresh, contentRefreshRepairs } from "../content-refresh.js";
import { gateGoldenPages } from "../golden-pages.js";
import { searchOpportunityRepairs, unseenCrawledPages } from "../search-opportunities.js";
import { buildGeoReadinessAudit } from "../geo-readiness.js";
import { googleListingFindings, localSeoFromListing, pickListing } from "../google-listing-rules.js";
import { multiLocationAudit, storeLocatorFindings, uncrawledLocationUrls, urlKey } from "../multi-location.js";
import { buildLocalDepth, reviewGatingFindings, serviceAreaFindings } from "../local-depth.js";
import { reviewRequestKit } from "../review-requests.js";
import { GOOGLE_UPDATES, updateImpact } from "../google-updates.js";
import { categoryFindings, offerFindings, serviceCityAudit } from "../local-offers.js";
import { authorityTarget, authorityTargetFindings } from "../authority-target.js";
import { buildConsentGap, consentCrawlSignals } from "../consent-gap.js";
import { buildPaidAds, paidAdsFindings } from "../paid-ads.js";
import { buildLocalSeoAudit } from "../local-seo-audit.js";
import { buildLocalSeoPack } from "../local-seo-pack.js";
import { cruxHistoryFindings } from "../crux-history.js";
import { buildPlatformSeoAudit } from "../platform-seo-audit.js";
import { finalizeReport, mergeRepairPlans, scoreReport } from "./finalize-report.js";
import { buildRenderedCrawlScalePlan } from "../rendered-crawl-scale.js";
import { contentPolicyFindings, parseContentPolicy } from "../content-policy.js";
import { authorImageTargets, buildQualityAudit } from "../quality-audit.js";
import { robotsAccess, rslLicenseOf } from "../robots-access.js";
import {
  hostVariantProbes,
  indexabilityOf,
  indexabilitySummary,
  internalLinkScores,
  robotsRules,
  robotsUnreachable,
  siteRuleFindings
} from "../site-audit-rules.js";
import { platformFindings } from "../platform-rules.js";
import { mediaAppFindings } from "../media-app-rules.js";
import { AXE_MAX_PAGES, axeFindings } from "../axe-rules.js";
import { navFindings } from "../nav-rules.js";
import { securityFindings } from "../security-audit.js";
import { personalDataFindings } from "../personal-data.js";
import { seoSpamFindings } from "../seo-spam-rules.js";
import { pinterestClaimFindings } from "../pinterest.js";
import { jsSecretFindings } from "../js-secrets.js";
import { consentFindings, gpcFileStatus, probeConsent } from "../consent-audit.js";
import { speedFindings } from "../speed-rules.js";
import { coverageFindings } from "../coverage-rules.js";
import { searchForecast } from "../proof-forecast.js";
import { buildStoreMarkupAudit, storeMarkupFindings } from "../store-markup.js";
import {
  buildVerticalAudit,
  discoverNewsFindings,
  imageProbeTargets,
  summarizeDiscoverNews,
  verticalFindings
} from "../vertical-rules.js";
import { buildVisualSearch } from "../visual-search.js";
import { lookupBrandAuthority, siteKind } from "../brand-authority.js";
import { entityFindings, webRiskFindings } from "../entity-rules.js";
import { renderCoverage } from "../render-sampling.js";
import { hygieneFindings } from "../hygiene-rules.js";
import { servedErrorPage } from "../error-pages.js";
import { servedPageFailure } from "../check-failures.js";
import { logoProbeTargets, siteNameFindings } from "../site-name-rules.js";
import { buildSchemaSnippet, canonicalSnippet } from "../snippet-builders.js";
import { schemaVocabFindings } from "../schema-vocab-rules.js";
import { complianceFindings } from "../compliance-rules.js";
import { buildBuyingPsychology } from "../buying-psychology.js";
import { aiActFindings } from "../ai-act-rules.js";
import { compactTechnicalFacts, technicalFindings } from "../technical-rules.js";
import { createLinkPool, decodeCheckpoint, encodeCheckpoint } from "../crawl-checkpoint.js";
import { carbonSummary, experienceFindings, siteSignalFindings } from "../site-signal-rules.js";
import { sitemapFindings } from "../sitemap-rules.js";
import { writingFindings } from "../writing-rules.js";
import { parityFindings } from "../parity-rules.js";
import { isPrivateHost, safeFetch } from "../url-safety.js";
import { backgroundImageFindings } from "../background-image-rules.js";
import { severityRank } from "../text.js";
import { safeOrigin, withoutHash } from "../url.js";
import { DOCS, RENDER_TABS } from "./limits.js";
import {
  buildSocialSnippet,
  isLikelyHtmlUrl,
  isLocalhost,
  landedAddress,
  memoized,
  pathLabel,
  sitemapLooksHtml
} from "./page-helpers.js";
import { buildFindings } from "./rules/index.js";
import { shouldRunPageSpeed } from "./pagespeed.js";
import { buildRepairBrief } from "./repair-brief.js";
import {
  CRAWLER_AGENT,
  byteLength,
  cachedHostCheck,
  createCrawlPolicy,
  createTabPool,
  discoverSitemap,
  pathSection,
  robotsBodyForFixes,
  robotsStatusText
} from "./crawl.js";
import { SYSTEM_CLOCK, installRenderRequestGuard } from "./render-page.js";
import { createFetchers } from "./fetchers.js";
import { createSiteProbes } from "./probes.js";
import { createSiteCrawler } from "./crawl-site.js";
import {
  PAGESPEED_TOP_PAGES,
  collectPerformanceInsights,
  collectTopPagePerformance,
  fetchPageSpeedInsights
} from "./performance.js";
import { checkDeclaredImages, isHttpResourceUrl } from "./resources.js";

const FINDINGS_PREVIEW_MS = 2000;

export function createAuditEngine({
  launchBrowser,
  fetchImpl = safeFetch,
  pagespeedApiKey = "",
  pagespeedDisabled = false,
  youtubeApiKey = "",
  appOrigin = "",
  allowLocalAudits = false,
  privateAddressResolver = null,
  renderEveryPageUpTo = 0,
  axeSource = "",
  clock = SYSTEM_CLOCK
} = {}) {
  const axeRuns = new Map();
  const originOrEmpty = (value) => {
    try {
      return new URL(normalizeUrl(value)).origin;
    } catch {
      return "";
    }
  };
  const axeFor = (target) => {
    if (!axeSource) return null;
    const origin = originOrEmpty(target);
    const used = axeRuns.get(origin) || 0;
    if (used >= AXE_MAX_PAGES) return null;
    axeRuns.set(origin, used + 1);
    return axeSource;
  };
  const engineArgs = {
    launchBrowser,
    fetchImpl,
    pagespeedApiKey,
    pagespeedDisabled,
    youtubeApiKey,
    appOrigin,
    allowLocalAudits,
    privateAddressResolver,
    renderEveryPageUpTo,
    axeSource,
    clock
  };
  if (typeof launchBrowser !== "function") {
    throw new Error("createAuditEngine requires a launchBrowser() adapter.");
  }
  const urlGuard = allowLocalAudits ? localAuditUrlStatus : publicAuditUrlStatus;
  const freshDnsGuard =
    allowLocalAudits || typeof privateAddressResolver !== "function" ? null : privateAddressResolver;
  const privateDnsGuard = freshDnsGuard ? cachedHostCheck(freshDnsGuard, 10_000) : null;
  const { canonicalNoindex, fetchText, fetchResourceResult, fetchBytes, probeImageMetadata, siteOriginFor } =
    createFetchers({
      fetchImpl,
      urlGuard,
      allowLocalAudits,
      privateDnsGuard,
      clock
    });
  const { probeSite } = createSiteProbes({ fetchText, fetchBytes, fetchImpl, youtubeApiKey, allowLocalAudits });
  const { crawlSite, inspectPage, launchAuditBrowser, openRenderSession } = createSiteCrawler({
    launchBrowser,
    fetchText,
    canonicalNoindex,
    urlGuard,
    privateDnsGuard,
    freshDnsGuard,
    clock,
    axeFor,
    axeRuns
  });

  async function auditUrl(inputUrl, options = {}, shared = {}) {
    if (!options.crawlResume) axeRuns.delete(originOrEmpty(inputUrl));
    for (const [origin, used] of Object.entries(options.crawlResume?.axeUsed || {})) {
      axeRuns.set(origin, Math.max(axeRuns.get(origin) || 0, Number(used) || 0));
    }
    const profile = shared.profiled ? null : requestProfile(options.crawlSettings, options.crawlAuth || null);
    if (profile) {
      const profiled = createAuditEngine({
        ...engineArgs,
        launchBrowser: profiledBrowser(launchBrowser, profile),
        fetchImpl: profiledFetch(fetchImpl, profile)
      });
      return profiled.auditUrl(
        inputUrl,
        { ...options, crawlAuth: null, crawlAuthUsed: Boolean(profile.auth) },
        {
          ...shared,
          profiled: true
        }
      );
    }
    const startedAt = Number(options.crawlResume?.startedAt || 0) || clock.now();
    const startUrl = normalizeUrl(inputUrl);
    let tabs = shared.tabs || (options.rawHtmlOnly === true ? RAW_HTML_TABS : null);
    let browserPending = null;
    if (!tabs) {
      browserPending = launchAuditBrowser();
      browserPending.catch(() => {});
      tabs = createTabPool(browserPending, RENDER_TABS, { relaunch: launchAuditBrowser });
    }
    const origin = options.crawlResume?.siteOrigin
      ? String(options.crawlResume.siteOrigin)
      : await siteOriginFor(startUrl).catch(() => new URL(startUrl).origin);
    const maxPages = clampPageLimit(options.maxPages || 10);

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

    const pageSpeedOptions = {
      pageSpeed: options.pageSpeed,
      pageSpeedApiKey: pagespeedApiKey,
      pageSpeedFetcher: options.pageSpeedFetcher,
      pageSpeedSleep: options.pageSpeedSleep,
      disabled: pagespeedDisabled
    };
    const pageSpeedPending = Promise.resolve(browserPending).then(
      () =>
        shouldRunPageSpeed(startUrl, pageSpeedOptions)
          ? fetchPageSpeedInsights(fetchImpl, startUrl, pageSpeedOptions).then(
              (raw) => ({ raw }),
              (error) => ({ error })
            )
          : null,
      () => null
    );
    const linkPool = createLinkPool();
    const resume = decodeCheckpoint(options.crawlResume || null, linkPool);
    const stopAt = Number(options.crawlStopAt || 0);
    const startConsentProbe = () =>
      skipSiteProbes || options.consentProbe === false
        ? null
        : tabs
            .run((browser) =>
              probeConsent(browser, startUrl, {
                prepare: (page) => installRenderRequestGuard(page, { urlGuard, privateDnsGuard }),
                gpcFile: fetchText(`${origin}/.well-known/gpc.json`, { anyType: true }).then(gpcFileStatus, () => null)
              })
            )
            .catch(() => null);
    const competitorsPending = resume?.competitors
      ? Promise.resolve(resume.competitors)
      : auditCompetitorUrls(startUrl, options, tabs);
    const extractionRules = parseExtractionRules(options.extractionRules || []).rules;
    const policyRules = parseContentPolicy(options.contentPolicy || "").rules;
    const crawlSettings = { ...EMPTY_CRAWL_SETTINGS, ...(options.crawlSettings || {}) };
    const scope = crawlScope(crawlSettings, startUrl);
    const robotsAgent = CRAWL_USER_AGENTS[crawlSettings.userAgent]?.robotsAgent || CRAWLER_AGENT;
    const crawlPolicy = createCrawlPolicy(robotsPending, robotsAgent);
    const robotsSkipped = new Set(resume?.robotsSkipped || []);
    const clientRedirects = [...(resume?.clientRedirects || [])];
    const robotsRedirects = [...(resume?.robotsRedirects || [])];
    const checkUrl = memoized(async (url) => {
      if (safeOrigin(url) === origin) {
        await crawlPolicy.ready;
        if (!crawlPolicy.allows(url)) return null;
        await crawlPolicy.polite();
      }
      return fetchResourceResult(url);
    });
    const pageSpeedRuns = new Map();
    const pageSpeedFor = (url) => {
      if (!pageSpeedRuns.has(url)) {
        const run = fetchPageSpeedInsights(fetchImpl, url, pageSpeedOptions);
        run.catch(() => {});
        pageSpeedRuns.set(url, run);
      }
      return pageSpeedRuns.get(url);
    };
    let robotsSoFar = null;
    robotsPending.then((robots) => (robotsSoFar = robots)).catch(() => {});
    let lastPreviewAt = -Infinity;
    const found = { pages: 0, critical: 0, warning: 0, notice: 0 };
    const crawlPending = crawlSite(startUrl, origin, maxPages, tabs, extractionRules, options.onProgress, {
      onPage: (page, crawledPages) => {
        const count = crawledPages.length;
        if (count === 1 && shouldRunPageSpeed(startUrl, pageSpeedOptions)) {
          likelyTopPages(page).forEach((url) => pageSpeedFor(url));
        }
        if (!options.onFindings) return;
        const counts = pageIssueCounts(page, startUrl, robotsSoFar);
        found.pages = count;
        for (const severity of ["critical", "warning", "notice"]) found[severity] += counts[severity];
        const now = clock.now();
        if (now - lastPreviewAt < FINDINGS_PREVIEW_MS && count !== 1) return;
        lastPreviewAt = now;
        options.onFindings({ ...found });
      },
      resume,
      linkPool,
      stopAt,
      checkUrl,
      crawlPolicy,
      policyRules,
      robotsSkipped,
      robotsRedirects,
      clientRedirects,
      scope,
      renderAll: options.renderAllPages === true || maxPages <= renderEveryPageUpTo
    });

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
    const browserReleased = Promise.allSettled([
      crawlPending,
      competitorsPending,
      consentPending,
      siteHomePending
    ]).then(() => (browserPending ? tabs.close() : null));
    let pages;
    let validated;
    let failedPages;
    try {
      const crawl = await crawlPending;
      if (crawl.checkpoint) {
        const competitors = await competitorsPending;
        await browserReleased;
        return { checkpoint: encodeCheckpoint({ ...crawl.checkpoint, competitors, startedAt, siteOrigin: origin }) };
      }
      ({ pages, validated } = crawl);
      failedPages = crawl.failed || null;
      if (options.lateOptions) options = { ...options, ...(await options.lateOptions) };
    } catch (error) {
      await browserReleased;
      throw error;
    }
    if (!pages.length) {
      await browserReleased;
      throw new Error("That address didn't return a web page. Check the URL and try again.");
    }
    const servedStart = servedErrorPage(pages[0]);
    if (servedStart) {
      const [robots, llmsTxt, performance] = await Promise.all([
        robotsPending,
        llmsPending,
        collectPerformanceInsights(pages[0], Promise.resolve(null))
      ]);
      await browserReleased;
      return servedErrorReport({
        served: servedStart,
        pages: pages.slice(0, 1),
        startUrl,
        origin,
        startedAt,
        durationMs: clock.now() - startedAt,
        maxPages,
        robots,
        llmsTxt,
        performance: { ...performance, reason: "Not measured: the start page was an error page, not your site." }
      });
    }
    const [robots, sitemap, llmsTxt, notFoundProbe, sideHome] = await Promise.all([
      robotsPending,
      sitemapPending,
      llmsPending,
      notFoundProbePending,
      siteHomePending
    ]);
    const siteHome = pages.find(isSiteHomePage) || sideHome || null;
    const home = siteHome || pages[0];
    const homeFirst = siteHome && !pages.includes(siteHome) ? [siteHome, ...pages] : pages;

    const crawlRobotsRules = robotsRules(robots);
    const linkScores = internalLinkScores(pages);
    pages.forEach((page, position) => {
      page.indexability = indexabilityOf(page, crawlRobotsRules);
      page.linkScore = linkScores[position].score;
      page.inlinks = linkScores[position].inlinks;
      page.contentInlinks = linkScores[position].contentInlinks;
    });

    const crawlInventory = await inventoryPending;
    const inventoryUrls = crawlInventory.urls || [];
    const sitemapUrls = inventoryUrls.map((item) => item.url);
    const siteProbesPending = skipSiteProbes
      ? Promise.resolve({
          sitemapProbes: [],
          hostVariants: [],
          aiReach: null,
          securityProbes: {},
          emailDns: null,
          youtubeEmbeds: null
        })
      : probeSite(startUrl, pages, sitemapUrls, robots, variantProbesPending, home);
    siteProbesPending.catch(() => {});
    const [performance, pagePerformance, declaredImages] = await Promise.all([
      collectPerformanceInsights(pages[0], pageSpeedPending),
      collectTopPagePerformance(startUrl, pages, pageSpeedOptions, pageSpeedFor),
      checkDeclaredImages(pages, checkUrl),
      validated
    ]);
    let findings = buildFindingsWithRules({
      pages,
      startUrl,
      robots,
      sitemap,
      performance,
      declaredImages,
      pagePerformance,
      notFoundProbe,
      notFoundProbeUrl,
      currentYear: new Date(startedAt).getUTCFullYear(),
      now: startedAt,
      siteHome
    });
    const scoring = { pages, startUrl, maxPages, extraRepairs: [] };
    const fixPack = buildFixPack(pages[0], origin, findings, declaredImages);
    const report = {
      id: `${new URL(startUrl).hostname.replace(/[^a-z0-9]+/gi, "-")}-${startedAt.toString(36)}`,
      url: startUrl,
      origin,
      scannedAt: new Date(startedAt).toISOString(),
      durationMs: clock.now() - startedAt,
      score: 0,
      summary: null,
      crawlDepth: crawlDepthSummary(maxPages),
      renderCoverage: renderCoverage(pages),
      warnings: [],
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
      pageSummaries: [],
      findings,
      llmsTxt: discoveryFileSummary(llmsTxt),
      crawlerAccess: robotsAccess(robots, landedAddress(pages[0]) || startUrl),
      robotsTxt: robotsBodyForFixes(robots),
      sitemapUrl: sitemap?.ok && !sitemapLooksHtml(sitemap) ? sitemap.url || "" : "",
      ...(sideHome && siteHome === sideHome
        ? { siteHome: { url: landedAddress(sideHome), agentHead: sideHome.static?.agent?.head || null } }
        : {}),
      repairPlan: [],
      repairBrief: "",
      fixPack
    };
    scoreReport(report, findings, scoring);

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

    const [backlinkAudit, localSeoAudit] = await Promise.all([
      buildBacklinkAudit(report, options.backlinks || options.backlinkRows || [], {
        allowPrivate: allowLocalAudits && options.allowPrivateBacklinks === true,
        source: options.backlinkSource,
        spamUpdate: (options.searchPerformance?.trafficAlert?.googleUpdates || []).find(
          (entry) => entry?.kind === "spam"
        ),
        fetcher: fetchImpl,
        privateAddressResolver: privateDnsGuard
      }),
      buildLocalSeoAudit(report, listedLocalSeo(options, startUrl), {
        allowPrivate: allowLocalAudits && options.allowPrivateLocalSeo === true,
        fetcher: fetchImpl,
        privateAddressResolver: privateDnsGuard
      })
    ]);
    report.crawlInventory = crawlInventory;
    const addRepairs = (repairs) => {
      if (!repairs) return;
      scoring.extraRepairs.push(repairs);
      report.repairPlan = mergeRepairPlans(report.repairPlan, repairs);
    };
    const adopt = (key, result) => {
      if (result.status !== "ready") return false;
      report[key] = result;
      addRepairs(result.repairOpportunities);
      return true;
    };
    delete report.crawlInventory.urls;

    const siteProbes = await siteProbesPending;
    const consentProbe = await consentPending;
    if (consentProbe) report.consent = consentProbe;
    const imageProbes = skipSiteProbes
      ? []
      : await probeImageMetadata([
          ...imageProbeTargets(pages),
          ...authorImageTargets(pages),
          ...logoProbeTargets(homeFirst)
        ]);
    if (report.crawlerAccess && siteProbes.aiReach) {
      Object.assign(report.crawlerAccess, siteProbes.aiReach);
      delete report.crawlerAccess.aiHeads;
    }
    if (siteProbes.youtubeEmbeds) report.youtubeEmbeds = siteProbes.youtubeEmbeds;
    const authority = skipSiteProbes
      ? null
      : await lookupBrandAuthority(fetchImpl, {
          wikidata: siteProbes.wikidata,
          profiles: pages[0]?.orgSameAs?.profiles || [],
          kind: siteKind({
            schemaTypes: pages[0]?.rendered?.schemaTypes || pages[0]?.static?.schemaTypes || [],
            local: Boolean(pages[0]?.localSchema),
            text: [
              pages[0]?.rendered?.title,
              pages[0]?.rendered?.description,
              pages[0]?.static?.title,
              pages[0]?.static?.description
            ]
          }),
          youtubeApiKey: allowLocalAudits ? "" : youtubeApiKey
        }).catch(() => null);
    if (authority) report.brandAuthority = authority;
    const localSeoPack = buildLocalSeoPack({
      grid: options.localRankGrid,
      citations: options.localCitations,
      localSeo: options.localSeo || {},
      host: new URL(startUrl).hostname
    });
    if (localSeoPack) report.localSeoPack = localSeoPack;
    const localDepth = buildLocalDepth({
      grid: options.localRankGrid,
      listing: listedBusiness(options, startUrl),
      googleUpdated: listedBusiness(options, startUrl)?.googleUpdated || [],
      previous: options.localDepth?.previous || null,
      history: options.localDepth?.history || [],
      aiAnswers: options.localDepth?.aiAnswers || null,
      statuses: listingStatuses(options),
      host: new URL(startUrl).hostname,
      now: clock.now()
    });
    if (localDepth) report.localDepth = localDepth;
    const serviceCity = listedBusiness(options, startUrl)
      ? serviceCityAudit({
          listing: listedBusiness(options, startUrl),
          locations: options.googleListings?.business?.locations || [],
          host: new URL(startUrl).hostname,
          pages
        })
      : null;
    if (serviceCity) {
      report.serviceCity = { ...serviceCity };
      delete report.serviceCity.findings;
    }
    const marketAuthority = authorityTarget({
      rankTracking: options.rankTracking,
      grid: options.localRankGrid,
      volumes: options.keywordVolumes?.rows || options.keywordVolumes?.keywords || []
    });
    if (marketAuthority) report.authorityTarget = marketAuthority;
    const impact = updateImpact({
      updates: options.googleUpdates || GOOGLE_UPDATES,
      today: new Date(clock.now()).toISOString().slice(0, 10),
      clicks: options.searchPerformance?.updateClicks || null,
      snapshots: options.localDepth?.history || []
    });
    if (impact.length) report.updateImpact = impact;
    const multiLocation = await multiLocationFor(options, startUrl, pages, checkUrl, clock.now());
    if (multiLocation) {
      report.multiLocation = { ...multiLocation };
      delete report.multiLocation.findings;
    }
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
      skipTitles: (qualityAudit.findings || []).some((finding) => /testimonials or customer logos/i.test(finding.title))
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
        heaviestPath: heaviest ? new URL(heaviest.page.finalUrl || heaviest.page.url).pathname : ""
      };
    }
    const rslUrl = skipSiteProbes ? "" : rslLicenseOf(robots?.ok ? robots.body : "")[0];
    const rslProbe = rslUrl ? await fetchText(rslUrl, { anyType: true }).catch(() => null) : null;
    const siteFindings = [
      ...skillpackFindings({ pages, robots, performance, rslProbe }),
      ...siteRuleFindings({ pages, robots, sitemapUrls, ...siteProbes }),
      ...navFindings({
        pages: maxPages === 1 ? [home] : homeFirst,
        rules: robotsRules(robots),
        knownUrls: sitemapUrls
      }),
      ...backgroundImageFindings({ pages }),
      ...presenceFindings({ pages }),
      ...carouselFindings({ pages }),
      ...regionFindings({ pages, now: clock.now() }),
      ...cacheFindings({ pages, inventoryUrls, previousCache: options.previousCacheStates || [], now: clock.now() }),
      ...scrollPaginationFindings({ pages }),
      ...emailObfuscationFindings({ pages }),
      ...shopifyThinPageFindings({ pages }),
      ...jsSecretFindings(siteProbes.publicJs || {}),
      ...consentFindings(consentProbe),
      ...personalDataFindings({ pages, documents: siteProbes.documents || [] }),
      ...securityFindings({
        home,
        probes: siteProbes.securityProbes,
        emailDns: siteProbes.emailDns,
        now: clock.now()
      }),
      ...pinterestClaimFindings({ home, emailDns: siteProbes.emailDns }),
      ...speedFindings({
        pages,
        hasFavicon: siteProbes.hasFavicon !== false,
        faviconProblem: siteProbes.faviconProblem || ""
      }),
      ...axeFindings({ pages }),
      ...cruxHistoryFindings(options.cruxHistory),
      ...coverageFindings({ pages, home: siteHome, businessSize: options.siteProfile?.businessSize || "" }),
      ...storeMarkupFindings({
        pages,
        googleListings: options.googleListings,
        imageProbes,
        priceHistory: options.storePriceHistory || [],
        now: clock.now()
      }),
      ...verticalFindings({
        pages,
        inventoryUrls,
        sitemaps: crawlInventory.sitemaps || [],
        previousPages: options.previousVerticalPages || [],
        imageProbes,
        hostname: new URL(startUrl).hostname,
        now: clock.now()
      }),
      ...discoverNewsFindings(summarizeDiscoverNews(options.discoverNews, pages)),
      ...hygieneFindings({ pages }),
      ...siteNameFindings({ pages: homeFirst, imageProbes }),
      ...schemaVocabFindings({ pages }),
      ...complianceFindings({ pages }),
      ...aiActFindings({ pages }),
      ...technicalFindings({ pages, conditionalProbe: siteProbes.conditionalProbe, parity: siteProbes.parity || [] }),
      ...siteSignalFindings({ pages, probes: siteProbes.signalProbes || {}, home }),
      ...experienceFindings({
        pages,
        probes: { ...(siteProbes.signalProbes || {}), sessions28: options.searchPerformance?.totals?.sessions || 0 }
      }),
      ...mediaAppFindings({ probes: siteProbes.signalProbes || {}, emailDns: siteProbes.emailDns }),
      ...platformFindings({
        pages,
        home,
        probes: { ...(siteProbes.signalProbes || {}), aiHeads: siteProbes.aiReach?.aiHeads || [] }
      }),
      ...seoSpamFindings({ pages, inventoryUrls, probes: siteProbes.signalProbes || {} }),
      ...writingFindings({ pages }),
      ...parityFindings(siteProbes.parity || []),
      ...clientRedirectFindings(clientRedirects),
      ...sitemapFindings({
        pages,
        inventory: crawlInventory,
        inventoryUrls,
        robots,
        rules: robotsRules(robots),
        notFoundProbe,
        slashProbe: siteProbes.slashProbe
      }),
      ...entityFindings({ wikidata: siteProbes.wikidata, hostname: new URL(startUrl).hostname.replace(/^www\./, "") }),
      ...webRiskFindings(options.webRisk),
      ...googleListingFindings({ googleListings: options.googleListings, hostname: new URL(startUrl).hostname }),
      ...paidAdsFindings({ pages, robots, clickIdProbes: siteProbes.clickIdProbes }),
      ...(qualityAudit.findings || []),
      ...buyingPsychology.findings,
      ...(contentPolicy?.findings || []),
      ...(localSeoPack?.findings || []),
      ...(localDepth?.findings || []),
      ...(multiLocation?.findings || []),
      ...storeLocatorFindings({ pages, sitemapUrls }),
      ...reviewGatingFindings(pages),
      ...serviceAreaFindings({ listing: listedBusiness(options, startUrl), pages }),
      ...categoryFindings({ listing: listedBusiness(options, startUrl), grid: options.localRankGrid, pages }),
      ...(serviceCity?.findings || []),
      ...authorityTargetFindings(marketAuthority),
      ...offerFindings(pages)
    ];
    compactTechnicalFacts(pages);
    if (siteFindings.length) {
      findings = [
        ...findings,
        ...stampRuleIds(
          siteFindings.map((finding, position) => ({
            id: `${finding.type}-${findings.length + position + 1}`,
            confidence: "verified",
            ...finding
          }))
        )
      ];
      scoreReport(report, findings, scoring);
    }
    report.indexability = indexabilitySummary(pages);

    const renderedCrawlScale = buildRenderedCrawlScalePlan(report, report.crawlInventory, {
      renderedCrawlTarget: options.renderedCrawlTarget || options.crawlScaleTarget
    });
    adopt("renderedCrawlScale", renderedCrawlScale);
    adopt("crawlIntelligence", buildCrawlIntelligence(report, report.crawlInventory));

    const competitorReports = await competitorsPending;
    await browserReleased;
    if (competitorReports.reports.length) {
      report.competitorBenchmark = buildCompetitorBenchmark(report, competitorReports.reports);
    }
    if (competitorReports.warnings.length) {
      report.warnings.push(...competitorReports.warnings);
    }
    const competitorSitemaps = (await competitorSitemapsPending.catch(() => [])).filter(Boolean);
    if (competitorSitemaps.length) {
      const playbook = buildCompetitorPlaybook({
        targetUrl: startUrl,
        ownUrls: inventoryUrls.map((item) => item.url),
        ownPages: pages.map((page) => ({ url: page.url, title: page.title })),
        competitors: competitorSitemaps,
        now: startedAt
      });
      if (playbook.status === "ready") report.competitorPlaybook = playbook;
    }

    adopt("backlinkAudit", backlinkAudit);
    adopt("localSeoAudit", localSeoAudit);

    if (options.keywordVolumes?.status === "ready") report.keywordVolumes = options.keywordVolumes;
    if (options.keywordIdeas?.status === "ready") report.keywordIdeas = options.keywordIdeas;
    if (options.linkProfile?.status === "ready") report.linkProfile = options.linkProfile;
    if (options.rankTracking?.status === "ready") {
      report.rankTracking = options.rankTracking;
      const serpInsights = buildPageSerpInsights(options.rankTracking, pages.map(serpPageInput));
      if (serpInsights) report.serpInsights = serpInsights;
    }
    if (options.localRankGrid?.status === "ready") report.localRankGrid = options.localRankGrid;
    const reviewRequest = reviewRequestKit({
      listing: listedBusiness(options, startUrl),
      grid: options.localRankGrid,
      businessName: (options.localSeo || {}).businessName,
      locations: options.googleListings?.business?.checked ? options.googleListings.business.locations || [] : [],
      host: new URL(startUrl).hostname,
      trend: report.localDepth?.reviewTrend || null,
      now: clock.now()
    });
    if (reviewRequest) report.reviewRequest = reviewRequest;
    if (options.cruxHistory?.status === "ready") report.cruxHistory = options.cruxHistory;
    if (options.importHistory?.status === "ready") report.importHistory = options.importHistory;
    const keywordInput = options.keywordRows || options.keywordRankRows || [];
    const opportunitiesReady = options.searchOpportunities?.status === "ready";
    const keywordRankAudit = buildKeywordRankAudit(report, keywordInput, {
      allowPrivate: allowLocalAudits && options.allowPrivateKeywordRows === true,
      volumes: report.keywordVolumes,
      supersededRepairs:
        opportunitiesReady && keywordInput.length && keywordInput.every((row) => row?.source === "search-console-api")
          ? ["lowCtr", "pageTwo", "cannibalization"]
          : []
    });
    adopt("keywordRankAudit", keywordRankAudit);
    report.paidAds = buildPaidAds(report, {
      pages,
      robots,
      clickIdProbes: siteProbes.clickIdProbes,
      keywordRows: keywordInput,
      account: options.adsAccount,
      microsoftAccount: options.microsoftAdsAccount,
      openaiAccount: options.openaiAdsAccount
    });
    adopt("platformSeoAudit", buildPlatformSeoAudit(report));
    const storeMarkup = buildStoreMarkupAudit(report, { googleListings: options.googleListings });
    if (storeMarkup.status === "ready" || storeMarkup.status === "listings") report.storeMarkup = storeMarkup;
    const verticalAudit = buildVerticalAudit(report, {
      discoverNews: options.discoverNews,
      newsEntries: inventoryUrls.filter((item) => item.news).length,
      imageProbes,
      now: clock.now()
    });
    if (verticalAudit.status === "ready") report.verticalAudit = verticalAudit;
    const visualSearch = buildVisualSearch(report, options.visualSearch);
    if (visualSearch.status === "ready") report.visualSearch = visualSearch;

    const aiAnswerReadiness = buildAiAnswerReadiness(report, {
      llmsTxt: report.llmsTxt,
      keywordRows: options.keywordRows || options.keywordRankRows || report.keywordRankAudit?.rows || []
    });
    if (adopt("aiAnswerReadiness", aiAnswerReadiness) && aiAnswerReadiness.findings?.length) {
      findings = [...findings, ...aiAnswerReadiness.findings];
      scoreReport(report, findings, scoring);
    }

    if (options.searchPerformance?.status === "ready") {
      report.searchPerformance = { ...options.searchPerformance };
      delete report.searchPerformance.updateClicks;
    }
    if (options.bingOrganic?.status === "ready") report.bingOrganic = options.bingOrganic;
    const consentGap = buildConsentGap({
      host: new URL(startUrl).hostname,
      data: options.consentGapData || null,
      crawl: consentCrawlSignals(pages)
    });
    if (consentGap) report.consentGap = consentGap;
    if (opportunitiesReady) {
      report.searchOpportunities = {
        ...options.searchOpportunities,
        unseenCrawledPages: unseenCrawledPages(pages, options.searchConsolePageKeys),
        goldenPages: gateGoldenPages(options.searchOpportunities.goldenPages, pages)
      };
      addRepairs(searchOpportunityRepairs(report.searchOpportunities));
      const forecast = searchForecast(report);
      if (forecast.status === "ready") report.searchForecast = forecast;
    }

    const contentRefresh = buildContentRefresh({
      pages,
      searchPerformance: report.searchPerformance,
      findings,
      now: clock.now()
    });
    if (contentRefresh.status === "ready") {
      report.contentRefresh = contentRefresh;
      const refreshRepairs = contentRefreshRepairs(contentRefresh);
      if (refreshRepairs.length) addRepairs(refreshRepairs);
    }

    const growthOpportunities = buildGrowthOpportunities(report);
    if (growthOpportunities.status === "ready") report.growthOpportunities = growthOpportunities;
    adopt("geoReadiness", buildGeoReadinessAudit(report));

    finalizeReport(report, findings, scoring);

    report.repairBrief = buildRepairBrief(report);
    stampRules(report);

    return report;
  }

  async function auditCompetitorUrls(startUrl, options = {}, tabs) {
    if (options.skipCompetitors) return { reports: [], warnings: [] };
    const urls = normalizeCompetitorUrlsList(options.competitorUrls || options.competitors || [], startUrl, urlGuard);
    const settled = await Promise.allSettled(
      urls.map((competitorUrl) =>
        auditUrl(
          competitorUrl,
          {
            maxPages: Math.min(clampPageLimit(options.competitorMaxPages || 1), 3),
            pageSpeed: options.competitorPageSpeed === true,
            skipCompetitors: true,
            skipSiteProbes: true,
            crawlInventoryMaxUrls: 1,
            crawlInventoryMaxSitemaps: 1,
            renderedCrawlTarget: 0
          },
          { tabs }
        )
      )
    );
    const reports = [];
    const warnings = [];
    settled.forEach((result, index) => {
      if (result.status === "fulfilled") {
        reports.push(result.value);
        return;
      }
      warnings.push({
        title: "Competitor benchmark unavailable",
        body: `Could not benchmark ${urls[index]}.`,
        detail: result.reason?.message || "The competitor snapshot failed."
      });
    });
    return { reports, warnings };
  }

  return { auditUrl, openRenderSession };
}

function discoveryFileSummary(file = {}) {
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

function localAuditUrlStatus(value) {
  return isHttpResourceUrl(value) && isLocalhost(new URL(value).hostname) ? { ok: true } : publicAuditUrlStatus(value);
}

function isSiteHomeUrl(value) {
  try {
    const url = new URL(value);
    return url.pathname === "/" && !url.search;
  } catch {
    return false;
  }
}

function isSiteHomePage(page) {
  if (!page || page.isHtml === false || page.robotsStopped) return false;
  const status = Number(page.rendered?.status || page.status || 0);
  return status >= 200 && status < 300 && (isSiteHomeUrl(page.url) || isSiteHomeUrl(landedAddress(page)));
}

function clientRedirectFindings(hops = []) {
  if (!hops.length) return [];
  const shown = hops.slice(0, 5).map((hop) => `${hop.from} → ${hop.to} (${hop.kind})`);
  return [
    {
      type: "issue",
      severity: "warning",
      title: "Pages redirect in the browser instead of on the server",
      why: "Google only follows JavaScript and meta refresh redirects after rendering, which is slower and less reliable than a server redirect, and other search engines and AI crawlers may not follow them at all.",
      evidence: `${hops.length} client-side redirect${hops.length === 1 ? "" : "s"}: ${shown.join("; ")}${hops.length > 5 ? ` and ${hops.length - 5} more` : ""}.`,
      fix: "Replace each one with a 301 redirect on the server, and link straight to the final URL.",
      acceptance: "Requesting each old URL returns a 301 to its new URL before any HTML loads.",
      source: "https://developers.google.com/search/docs/crawling-indexing/301-redirects",
      effort: "15-45 min",
      workType: "technical"
    }
  ];
}

const RAW_HTML_TABS = Object.freeze({
  size: RENDER_TABS,
  rawOnly: true,
  lost: false,
  run: () => Promise.reject(Object.assign(new Error("This audit reads raw HTML only."), { code: "RAW_HTML_ONLY" })),
  close: async () => {}
});

function servedErrorReport({
  served,
  pages,
  startUrl,
  origin,
  startedAt,
  durationMs,
  maxPages,
  robots,
  llmsTxt,
  performance
}) {
  const page = pages[0];
  const failure = servedPageFailure(served);
  const landed = landedAddress(page) || page.url;
  const findings = stampRuleIds([
    {
      id: "served-error-1",
      type: "served-error",
      severity: "critical",
      confidence: "verified",
      pageUrl: page.url,
      finalUrl: page.finalUrl || page.rendered?.finalUrl || page.url,
      pageLabel: pathLabel(page.url, startUrl),
      title: failure.title,
      why: failure.message,
      evidence: `We opened ${landed} and got ${served.label}${served.status ? ` (HTTP ${served.status})` : ""} instead of your site, so nothing on it was graded.`,
      fix: failure.nextStep,
      source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors"
    }
  ]);
  const report = {
    id: `${new URL(startUrl).hostname.replace(/[^a-z0-9]+/gi, "-")}-${startedAt.toString(36)}`,
    url: startUrl,
    origin,
    scannedAt: new Date(startedAt).toISOString(),
    durationMs,
    score: 0,
    summary: null,
    crawlDepth: crawlDepthSummary(maxPages),
    renderCoverage: renderCoverage(pages),
    warnings: [
      {
        title: "We got an error page, not your site",
        body: `${failure.message} This audit isn't scored until the site itself loads, and the rest of the site was not crawled.`,
        detail: failure.nextStep
      }
    ],
    docs: DOCS,
    performance,
    pagePerformance: [],
    pages,
    pageSummaries: [],
    findings,
    llmsTxt: discoveryFileSummary(llmsTxt),
    crawlerAccess: robotsAccess(robots, landed),
    servedError: {
      kind: served.kind,
      status: served.status,
      vendor: served.vendor,
      code: failure.code,
      label: served.label,
      title: failure.title,
      message: failure.message,
      nextStep: failure.nextStep
    },
    repairPlan: [],
    repairBrief: "",
    fixPack: buildFixPack(page, origin, findings, []),
    indexability: indexabilitySummary(pages),
    projectedScore: null
  };
  scoreReport(report, findings, { pages, startUrl, maxPages, unscored: true });
  report.repairBrief = buildRepairBrief(report);
  return stampRules(report);
}

/** @description The page findings, each stamped with its rule id before anything scores them. @param {any} input */
const buildFindingsWithRules = (input) => stampRuleIds(buildFindings(input));

/** @description Stamps the report with the rule set and scoring method it was made with, and each finding with its
 * rule id (shared/rule-ids.js), so its history, ignored issues and deltas hold when a check is reworded.
 * @param {any} report */
function stampRules(report) {
  stampRuleIds(report.findings || []);
  report.rulesVersion = RULES_VERSION;
  report.scoringMethod = SCORING_METHOD;
  return report;
}

function failedPagesWarning({ count, reason, browserLost }) {
  return {
    title: `${count} ${count === 1 ? "page" : "pages"} could not be loaded`,
    body: `${count} ${count === 1 ? "page was" : "pages were"} left out of this audit because ${reason || "the pages did not load"}. The score and findings only cover the pages we could load.`,
    detail: browserLost
      ? "This report is partial. Run the audit again to cover the rest of the site."
      : "Run the audit again later. If the same pages keep failing, check that they load in a normal browser."
  };
}

function buildFixPack(page, origin, findings = [], declaredImages = []) {
  if (!page) return [];
  const issueFixes = findings
    .filter((finding) => finding.severity !== "good" && finding.snippet)
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .map((finding) => ({
      title: `Fix: ${finding.title}`,
      body: `${finding.fix} Proof: ${finding.evidence}`,
      snippet: finding.snippet
    }));

  return [
    ...issueFixes,
    {
      title: "Social preview tags",
      body: "Use this when og:image or twitter:image is missing.",
      snippet: buildSocialSnippet(page.url, page.rendered, declaredImages)
    },
    {
      title: "Canonical tag",
      body: "Use this when the page has one preferred public URL.",
      snippet: canonicalSnippet(page.rendered?.finalUrl || page.finalUrl || page.url)
    },
    {
      title: "Basic WebSite schema",
      body: "Use truthful schema that matches visible content.",
      snippet: buildSchemaSnippet(origin, page.rendered)
    }
  ].filter((fix, index, fixes) => fixes.findIndex((item) => item.snippet === fix.snippet) === index);
}

export function pageIssueCounts(page, startUrl, robots = null) {
  const sample = [
    {
      linkChecks: [],
      imageChecks: [],
      ...page,
      indexability: page.indexability || indexabilityOf(page, robotsRules(robots || {})),
      linkScore: 0,
      inlinks: 0
    }
  ];
  const counts = { critical: 0, warning: 0, notice: 0 };
  const findings = buildFindings({
    pages: sample,
    startUrl,
    robots: robots || {},
    sitemap: {},
    performance: null,
    declaredImages: [],
    pagePerformance: new Map(),
    notFoundProbe: null,
    notFoundProbeUrl: "",
    currentYear: new Date().getUTCFullYear()
  });
  for (const finding of findings) {
    if (finding.type === "issue" && finding.pageUrl && finding.severity in counts) counts[finding.severity] += 1;
  }
  return counts;
}

function likelyTopPages(home) {
  const homeUrl = withoutHash(home.finalUrl || home.url);
  const homeOrigin = safeOrigin(homeUrl);
  const sections = new Set();
  const picked = [];
  for (const link of home.rendered?.internalLinks || []) {
    const href = withoutHash(link.href);
    if (href === homeUrl || safeOrigin(href) !== homeOrigin || !isLikelyHtmlUrl(href)) continue;
    const section = pathSection(href);
    if (sections.has(section)) continue;
    sections.add(section);
    picked.push(href);
    if (picked.length === PAGESPEED_TOP_PAGES) break;
  }
  return picked;
}

function serpPageInput(page) {
  const facts = page.rendered || {};
  return {
    url: page.url,
    finalUrl: facts.finalUrl || page.finalUrl || page.url,
    title: facts.title || "",
    h1: facts.h1s?.[0] || "",
    headings: facts.headings || [],
    text: facts.bodyText || "",
    indexable: page.indexability ? page.indexability.indexable : true
  };
}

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

export function normalizeCompetitorUrlsList(values = [], targetUrl = "", urlGuard = publicAuditUrlStatus) {
  const result = parseAuditCompetitorUrls({ competitorUrls: values }, targetUrl, urlGuard);
  return result.ok ? result.urls : [];
}

export function competitorUrlsKey(values = []) {
  return normalizeCompetitorUrlsList(values).map(normalizedHostname).sort().join(",");
}

function normalizedHostname(value = "") {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export const clampPageLimit = (value) => normalizeCrawlLimit(value);

function listedBusiness(options, startUrl) {
  const business = options.googleListings?.business;
  if (!business?.checked) return null;
  return pickListing(business.locations || [], new URL(startUrl).hostname).listing || null;
}

function listingStatuses(options) {
  const business = options.googleListings?.business;
  if (!business?.checked) return [];
  return (business.locations || []).map((location) => location.profileStatus).filter(Boolean);
}

async function multiLocationFor(options, startUrl, pages, checkUrl, now) {
  const business = options.googleListings?.business;
  if (!business?.checked) return null;
  const host = new URL(startUrl).hostname;
  const urls = uncrawledLocationUrls(business.locations || [], host, pages);
  const probes = new Map(
    await Promise.all(urls.map(async (url) => [urlKey(url), await checkUrl(url).catch(() => null)]))
  );
  for (const [key, value] of probes) if (!value) probes.delete(key);
  return multiLocationAudit({ locations: business.locations || [], host, pages, probes, now });
}

function listedLocalSeo(options, startUrl) {
  const input = options.localSeo || options.localSeoInput || {};
  const business = options.googleListings?.business;
  if (!business?.checked) return input;
  return localSeoFromListing(pickListing(business.locations || [], new URL(startUrl).hostname).listing, input);
}
