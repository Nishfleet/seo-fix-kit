import { aBotCheck, BOT_CHALLENGE, isBotWall, isChallenged, looksLikeChallenge, wallFingerprint } from "./bot-walls.js";
import { hasNoindex } from "./robots-directives.js";
import { ownRobotsTxt } from "./ai-access-policy.js";
import { presenceFindings } from "./presence-rules.js";
import { skillpackFindings } from "./skillpack-rules.js";
import {
  PAGESPEED_REASONS,
  browserLaunchError,
  browserLooksDead,
  pageSpeedFailureReason,
  retryOnceOnTransient
} from "./failure-modes.js";
import { carouselFacts, carouselFindings } from "./carousel-rules.js";
import { regionFindings } from "./region-rules.js";
import { cacheFindings, scrollPaginationFindings, shopifyThinPageFindings } from "./cache-scroll-rules.js";
import { emailObfuscationFindings, isEmailProtectionUrl } from "./cloudflare-rules.js";
import { buildPageSerpInsights } from "./serp-insights.js";
import { issuePatternKey, scoreBreakdown, scoreFindings, SCORING_METHOD } from "./fix-patterns.js";
import { projectedScore, withScoreGains } from "./score-gains.js";
import { escapeHtml, stripRawTextBlocks } from "./html.js";
import { VERSION, normalizeUrl, publicAuditUrlStatus } from "./audit-basics.js";
import { RULES_VERSION, stampRuleIds } from "./rule-ids.js";
import { ROOT_PUBLIC_LASTMODS, ROOT_PUBLIC_PATHS, ROOT_UNDATED_PATHS, rootSitemap } from "./root-sitemap.js";
import { aiAnswerReadinessBriefLines, buildAiAnswerReadiness } from "./ai-answer-readiness.js";
import { articleMeta, entityAliases, entityNames, schemaNodes } from "./aeo-signals.js";
import { backlinkAuditBriefLines, buildBacklinkAudit } from "./backlink-audit.js";
import { buildCompetitorBenchmark, competitorBenchmarkBriefLines } from "./competitor-benchmark.js";
import { crawlDepthSummary, normalizeCrawlLimit } from "./crawl-depth.js";
import {
  CRAWL_USER_AGENTS,
  EMPTY_CRAWL_SETTINGS,
  crawlScope,
  crawlSettingsSummary,
  profiledBrowser,
  profiledFetch,
  requestProfile
} from "./crawl-settings.js";
import { buildCustomExtraction, parseExtractionRules, runPageExtraction } from "./custom-extraction.js";
import { buildCrawlIntelligence, crawlIntelligenceBriefLines } from "./crawl-intelligence.js";
import { buildCrawlInventory, crawlInventoryBriefLines, sitemapLocationsFromRobots } from "./crawl-inventory.js";
import { buildCompetitorPlaybook, competitorPlaybookBriefLines } from "./competitor-playbook.js";
import { fetchCompetitorSitemapPages } from "./competitor-sitemaps.js";
import { buildGrowthOpportunities, growthOpportunitiesBriefLines } from "./growth-opportunities.js";
import { buildKeywordRankAudit, keywordRankAuditBriefLines } from "./keyword-rank-audit.js";
import { keywordVolumeBriefLines } from "./keyword-volume.js";
import { rankRepairPlanBySearchValue, searchPerformanceBriefLines } from "./search-data.js";
import { buildContentRefresh, contentRefreshRepairs } from "./content-refresh.js";
import { gateGoldenPages } from "./golden-pages.js";
import { searchOpportunityBriefLines, searchOpportunityRepairs, unseenCrawledPages } from "./search-opportunities.js";
import { buildGeoReadinessAudit, geoReadinessBriefLines } from "./geo-readiness.js";
import { googleListingFindings, localSeoFromListing, pickListing } from "./google-listing-rules.js";
import { multiLocationAudit, storeLocatorFindings, uncrawledLocationUrls, urlKey } from "./multi-location.js";
import { buildLocalDepth, localBusinessSchema, reviewGatingFindings, serviceAreaFindings } from "./local-depth.js";
import { reviewRequestKit } from "./review-requests.js";
import { GOOGLE_UPDATES, updateImpact } from "./google-updates.js";
import { categoryFindings, offerFindings, serviceCityAudit } from "./local-offers.js";
import { authorityTarget, authorityTargetFindings } from "./authority-target.js";
import { buildConsentGap, consentCrawlSignals } from "./consent-gap.js";
import { buildPaidAds, clickIdProbeUrls, paidAdsBriefLines, paidAdsFindings } from "./paid-ads.js";
import { buildLocalSeoAudit, localSeoAuditBriefLines } from "./local-seo-audit.js";
import { buildLocalSeoPack } from "./local-seo-pack.js";
import { cruxHistoryFindings } from "./crux-history.js";
import { buildPlatformSeoAudit, platformSeoAuditBriefLines } from "./platform-seo-audit.js";
import { labelPlatformLimits } from "./platform-limits.js";
import { buildRenderedCrawlScalePlan, renderedCrawlScaleBriefLines } from "./rendered-crawl-scale.js";
import { buildResourceWaterfall, resourceWaterfallBriefLines } from "./resource-waterfall.js";
import { contentPolicyFindings, matchContentPolicy, parseContentPolicy } from "./content-policy.js";
import { authorImageTargets, buildQualityAudit, qualitySchemaFacts } from "./quality-audit.js";
import {
  AI_PROBE_AGENTS,
  contentSubdomains,
  firewallBlocked,
  probeRedirectedAway,
  robotsAccess,
  rslLicenseOf,
  sectionBlocks
} from "./robots-access.js";
import {
  hostVariantProbes,
  indexabilityOf,
  indexabilitySummary,
  internalLinkScores,
  robotsAllows,
  robotsRules,
  robotsUnreachable,
  hreflangProbeTargets,
  siteRuleFindings,
  structuredDataProblems
} from "./site-audit-rules.js";
import { headMetadata, platformFindings, platformProbeTargets } from "./platform-rules.js";
import {
  appLookupUrl,
  appProbeTargets,
  feedProbeTarget,
  mediaAppFindings,
  podcastFeedFacts,
  videoProbeTargets,
  youtubeOembedUrl
} from "./media-app-rules.js";
import { AXE_MAX_PAGES, axeFindings, runAxe } from "./axe-rules.js";
import { navFindings } from "./nav-rules.js";
import { SECURITY_PROBE_PATHS, lookupEmailDns, securityFindings } from "./security-audit.js";
import {
  MAX_DOCUMENT_BYTES,
  dataFileTargets,
  documentText,
  findPersonalData,
  personalDataFindings
} from "./personal-data.js";
import { cloakProbeTargets, cloakView, seoSpamFindings } from "./seo-spam-rules.js";
import { pinterestClaimFindings } from "./pinterest.js";
import { checkYouTubeVideos, youtubeEmbedSummary, youtubeEmbedsByVideo } from "./youtube-embeds.js";
import {
  JS_MAP_MAX_PROBES,
  firstPartyScripts,
  isSourceMap,
  jsSecretFindings,
  scanForSecrets,
  sourceMapCandidate
} from "./js-secrets.js";
import { consentFindings, gpcFileStatus, probeConsent } from "./consent-audit.js";
import { assetSummary, faviconProblem, speedFindings } from "./speed-rules.js";
import { coverageFindings, merchantListingGaps, organizationSameAs } from "./coverage-rules.js";
import { searchForecast } from "./proof-forecast.js";
import {
  buildStoreMarkupAudit,
  leftoverAppCode,
  APP_ASSET,
  storeLegalFacts,
  storeMarkupFacts,
  storeMarkupFindings
} from "./store-markup.js";
import {
  IMAGE_PROBE_BYTES,
  buildVerticalAudit,
  discoverNewsFindings,
  imageProbeTargets,
  readImageMetadata,
  summarizeDiscoverNews,
  verticalFacts,
  verticalFindings
} from "./vertical-rules.js";
import { buildVisualSearch } from "./visual-search.js";
import { lookupBrandAuthority, siteKind } from "./brand-authority.js";
import { entityFindings, lookupWikidataEntity, webRiskFindings } from "./entity-rules.js";
import { changedByJavaScript, createRenderPlan, renderCoverage } from "./render-sampling.js";
import { hygieneFindings, retiredMarkup } from "./hygiene-rules.js";
import { servedErrorPage } from "./error-pages.js";
import { servedPageFailure } from "./check-failures.js";
import { brandMarkupFacts, logoProbeTargets, siteNameFindings } from "./site-name-rules.js";
import { buildSchemaSnippet, canonicalSnippet } from "./snippet-builders.js";
import { schemaVocabFindings, schemaVocabProblems } from "./schema-vocab-rules.js";
import { complianceFindings } from "./compliance-rules.js";
import { buildBuyingPsychology, buyingPageFacts } from "./buying-psychology.js";
import { aiActFindings } from "./ai-act-rules.js";
import { AGENT_DISCOVERY_FILES, MARKDOWN_ACCEPT, summariseAgentProbes, poppyManifest } from "./agent-readiness.js";
import { serviceDescUrl } from "./agent-tool-quality.js";
import { agentSchemaSignals } from "./agent-jobs.js";
import { orgSchemaFacts } from "./agent-desk.js";
import { compactTechnicalFacts, conditionalRequestHeaders, technicalFindings } from "./technical-rules.js";
import { createLinkPool, decodeCheckpoint, encodeCheckpoint, sharePageFacts } from "./crawl-checkpoint.js";
import {
  ampProbeTargets,
  docsProbeHosts,
  canonicalHeader,
  carbonSummary,
  experienceFindings,
  pdfFacts,
  pdfProbeTargets,
  siteSignalFindings
} from "./site-signal-rules.js";
import { sitemapFindings } from "./sitemap-rules.js";
import { writingFindings } from "./writing-rules.js";
import { PARITY_AGENTS, parityFindings, paritySample } from "./parity-rules.js";
import { fetchPublicUrl, isPrivateHost, safeFetch } from "./url-safety.js";
import { backgroundImageFindings } from "./background-image-rules.js";
import { clipAtWord, markdownLineBreaks, plural, severityRank } from "./text.js";
import { safeOrigin, withoutHash } from "./url.js";
import { hreflangSlip } from "./iso-codes.js";
import { pageFacts, waitForQuietDom } from "./audit/page-facts.browser.js";
import {
  DOCS,
  GOOGLEBOT_HTML_BYTES,
  NETWORK_BUSY_REQUESTS,
  NETWORK_IDLE_WAIT_MS,
  PERFORMANCE_LIMITS,
  RESOURCE_LIMITS
} from "./audit/limits.js";
import {
  buildSocialSnippet,
  crawlKey,
  formatBytes,
  headerValue,
  isBrokenResource,
  isLocalhost,
  isSameSiteOrigin,
  landedAddress,
  pathLabel,
  performanceOpportunityEvidence,
  sitemapLooksHtml
} from "./audit/page-helpers.js";
import { buildFindings } from "./audit/rules/index.js";

export { GOOGLEBOT_HTML_BYTES, ROBOTS_MAX_BYTES } from "./audit/limits.js";
export { isSameOriginInfraFailure, isThrottledResource } from "./audit/page-helpers.js";
export {
  brokenAssetGroups,
  isSessionPath,
  isSlowResource,
  isTransientCanonicalProbeFailure,
  redirectsToHomepage,
  siteHeadingContext,
  sitewideBrokenLinks
} from "./audit/rules/index.js";
import {
  attr,
  decodeEntities,
  decodeHtmlBytes,
  extractStaticFacts,
  stripTags,
  tagAttributes,
  tagsNamed
} from "./audit/static-facts.js";

export { decodeHtmlBytes, extractStaticFacts, tagAttributes };

const RENDER_TABS = 16;
const FINDINGS_PREVIEW_MS = 2000;

const CRAWLER_AGENT = "SEOFixKit";
const MAX_CRAWL_DELAY_MS = 10_000;
const NETWORK_QUIET_MS = 500;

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
          ? fetchPageSpeedInsights(startUrl, pageSpeedOptions).then(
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
        const run = fetchPageSpeedInsights(url, pageSpeedOptions);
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
    let score = scoreFindings(findings);
    let pageSummaries = buildPageSummaries(pages, findings, startUrl);
    let summary = summarize(findings, pages, maxPages);
    let repairPlan = buildRepairPlan(findings);
    const fixPack = buildFixPack(pages[0], origin, findings, declaredImages);
    const report = {
      id: `${new URL(startUrl).hostname.replace(/[^a-z0-9]+/gi, "-")}-${startedAt.toString(36)}`,
      url: startUrl,
      origin,
      scannedAt: new Date(startedAt).toISOString(),
      durationMs: clock.now() - startedAt,
      score,
      summary,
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
      pageSummaries,
      findings,
      llmsTxt: discoveryFileSummary(llmsTxt),
      crawlerAccess: robotsAccess(robots, landedAddress(pages[0]) || startUrl),
      robotsTxt: robotsBodyForFixes(robots),
      sitemapUrl: sitemap?.ok && !sitemapLooksHtml(sitemap) ? sitemap.url || "" : "",
      ...(sideHome && siteHome === sideHome
        ? { siteHome: { url: landedAddress(sideHome), agentHead: sideHome.static?.agent?.head || null } }
        : {}),
      repairPlan,
      repairBrief: "",
      fixPack
    };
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
    const adopt = (key, result) => {
      if (result.status !== "ready") return false;
      report[key] = result;
      repairPlan = mergeRepairPlans(repairPlan, result.repairOpportunities);
      report.repairPlan = repairPlan;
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
      score = scoreFindings(findings);
      pageSummaries = buildPageSummaries(pages, findings, startUrl);
      summary = summarize(findings, pages, maxPages);
      repairPlan = buildRepairPlan(findings);
      Object.assign(report, { findings, score, pageSummaries, summary, repairPlan });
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
      score = scoreFindings(findings);
      summary = summarize(findings, pages, maxPages);
      Object.assign(report, { findings, score, pageSummaries: buildPageSummaries(pages, findings, startUrl), summary });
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
      repairPlan = mergeRepairPlans(repairPlan, searchOpportunityRepairs(report.searchOpportunities));
      report.repairPlan = repairPlan;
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
      if (refreshRepairs.length) {
        repairPlan = mergeRepairPlans(repairPlan, refreshRepairs);
        report.repairPlan = repairPlan;
      }
    }

    const growthOpportunities = buildGrowthOpportunities(report);
    if (growthOpportunities.status === "ready") report.growthOpportunities = growthOpportunities;
    adopt("geoReadiness", buildGeoReadinessAudit(report));

    report.repairPlan = rankRepairPlanBySearchValue(
      withScoreGains(report.repairPlan, findings, score),
      report.searchPerformance
    );
    Object.assign(report, labelPlatformLimits(report));
    findings = report.findings;
    report.projectedScore = projectedScore(report.repairPlan, findings, score);

    report.repairBrief = buildRepairBrief(report);
    stampRules(report);

    return report;
  }

  async function launchAuditBrowser() {
    try {
      return await launchBrowser();
    } catch (error) {
      throw browserLaunchError(error);
    }
  }

  async function openRenderSession({ tabs: tabCount = RENDER_TABS } = {}) {
    const browser = await launchAuditBrowser();
    const tabs = createTabPool(browser, Math.min(Math.max(Math.trunc(tabCount) || 1, 1), 8));
    return {
      concurrency: tabs.size,
      async renderPage(inputUrl) {
        const page = await inspectPage(withoutHash(normalizeUrl(inputUrl)), tabs);
        if (!page.isHtml) throw new Error("No rendered page proof was returned.");
        return page;
      },
      close: () => browser.close().catch(() => {})
    };
  }

  async function crawlSite(
    startUrl,
    origin,
    maxPages,
    tabs,
    extractionRules = [],
    onProgress = null,
    {
      resume = null,
      linkPool = createLinkPool(),
      stopAt = 0,
      checkUrl,
      crawlPolicy,
      robotsSkipped = new Set(),
      robotsRedirects = [],
      clientRedirects = [],
      scope = crawlScope(),
      renderAll = false,
      onPage = null,
      policyRules = []
    } = {}
  ) {
    let crawlOrigin = resume?.crawlOrigin || origin;
    let startOrigin = origin;
    const pages = resume?.pages || [];
    const failed = {
      count: Number(resume?.failed?.count || 0),
      reason: String(resume?.failed?.reason || ""),
      errorPages: Number(resume?.failed?.errorPages || 0),
      browserLost: false
    };
    const queue = resume?.queue || [...new Set([startUrl, ...scope.seeds])];
    const queued = new Set(queue.map(crawlKey));
    const seedKeys = new Set([startUrl, ...scope.seeds].map(crawlKey));
    const visited = new Set(resume?.visited || []);
    const loading = new Map();
    const speculative = new Set();
    const linkLists = [];
    const lookahead = tabs.size * 2;
    let inFlight = 0;
    let finished = false;
    let resourceValidationBudget = resume ? Number(resume.validationBudget || 0) : maxPages > 50 ? 10 : maxPages;
    const validateEarly = resourceValidationBudget >= maxPages - pages.length;
    const validations = [];
    const validationFor = memoized((page) => {
      prefetchDeclaredImages(page, checkUrl);
      return validatePageResources(page.rendered, checkUrl).then((resources) => {
        page.linkChecks = resources.links;
        page.imageChecks = resources.images;
        page.canonicalCheck = resources.canonical;
      });
    });
    const validateWhenLoaded = (pending) => pending.then((page) => page?.isHtml && validationFor(page)).catch(() => {});
    let head = Number(resume?.head || 0);
    const sections = sectionSpread(pages, queue, head);
    const pagesAtStart = pages.length;
    const startKey = crawlKey(startUrl);
    const renderPlan = createRenderPlan({
      renderAll: renderAll || extractionRules.length > 0,
      startKey,
      state: resume?.renderPlan
    });
    const { polite, allows: allowedByRobots, known: robotsKnown, ready: robotsReady } = crawlPolicy;

    const load = (url) => {
      inFlight += 1;
      const key = crawlKey(url);
      const pending = inspectPage(url, tabs, extractionRules, {
        wanted: () => !finished,
        renderPlan,
        policyRules,
        polite: key === startKey ? null : polite,
        robotsStop:
          key === startKey
            ? null
            : (target) => robotsKnown() && target.startsWith(crawlOrigin) && !allowedByRobots(target),
        onLinks: (links, finalUrl) => {
          if (!linkLists.length) startOrigin = safeOrigin(finalUrl) || origin;
          linkLists.push(links.map(linkPool.share));
          loadAhead();
        }
      });
      const entry = { url, pending, settled: false };
      loading.set(key, entry);
      if (validateEarly && !speculative.has(key)) validateWhenLoaded(pending);
      pending
        .then((page) => {
          if (page?.isHtml) linkLists.push((page.rendered.internalLinks || []).map(linkPool.share));
        })
        .catch(() => {})
        .finally(() => {
          entry.settled = true;
          inFlight -= 1;
          loadAhead();
        });
      return pending;
    };
    const loadAhead = () => {
      if (finished) return;
      for (let index = head; index < queue.length && inFlight < lookahead; index += 1) {
        const url = withoutHash(queue[index]);
        const key = crawlKey(url);
        if (!visited.has(key) && !loading.has(key)) load(url);
      }
      if (!scope.followLinks) return;
      for (const links of linkLists) {
        for (const link of links) {
          if (inFlight >= lookahead || visited.size + queue.length - head + speculative.size >= maxPages) return;
          const href = scope.clean(withoutHash(link.href));
          if (!href.startsWith(pages.length ? crawlOrigin : startOrigin) || !isLikelyHtmlUrl(href)) continue;
          if (!scope.allows(href)) continue;
          if (!robotsKnown() || !allowedByRobots(href)) continue;
          const key = crawlKey(href);
          if (visited.has(key) || loading.has(key)) continue;
          speculative.add(key);
          load(href);
        }
      }
    };

    try {
      while (head < queue.length && pages.length < maxPages) {
        if (stopAt && pages.length > pagesAtStart && clock.now() >= stopAt) {
          await Promise.all(validations);
          return {
            pages,
            checkpoint: {
              pages,
              queue,
              head,
              visited: [...visited],
              crawlOrigin,
              validationBudget: Math.max(0, resourceValidationBudget),
              renderPlan: renderPlan.snapshot(),
              axeUsed: Object.fromEntries(axeRuns),
              robotsSkipped: [...robotsSkipped],
              robotsRedirects,
              clientRedirects,
              failed: { count: failed.count, reason: failed.reason, errorPages: failed.errorPages }
            }
          };
        }
        const nextUrl = withoutHash(queue[head]);
        const nextKey = crawlKey(nextUrl);
        head += 1;
        if (visited.has(nextKey)) continue;
        visited.add(nextKey);

        const loaded = loading.get(nextKey);
        const pending = loaded?.url === nextUrl ? loaded.pending : load(nextUrl);
        loading.delete(nextKey);
        loadAhead();
        let page;
        try {
          page = await pending;
        } catch (error) {
          if (!pages.length || error?.code === "BROWSER_BUSY") throw error;
          failed.count += 1;
          if (!failed.reason) failed.reason = failedPageReason(error);
          if (error?.code === "BROWSER_GONE") {
            failed.browserLost = true;
            failed.reason = failedPageReason(error);
            failed.count += Math.max(0, Math.min(queue.length - head, maxPages - pages.length - 1));
            break;
          }
          continue;
        }
        if (!page?.isHtml) continue;
        if (pages.length && Number(page.status) >= 400) continue;
        if (pages.length && servedErrorPage(page)) {
          failed.errorPages += 1;
          continue;
        }
        const finalKey = page.rendered?.finalUrl ? crawlKey(withoutHash(page.rendered.finalUrl)) : nextKey;
        const served = withoutHash(page.finalUrl || nextUrl);
        const clientKind =
          page.rendered?.finalUrl && hrefOf(withoutHash(page.rendered.finalUrl)) !== hrefOf(served)
            ? clientRedirectKind(page, served)
            : "";
        if (clientKind) {
          const hop = { from: served, to: withoutHash(page.rendered.finalUrl), kind: clientKind };
          if (clientRedirects.length < 200) clientRedirects.push(hop);
          page.clientRedirect = hop;
        }
        const landed = withoutHash(page.rendered?.finalUrl || page.finalUrl || nextUrl);
        if (page.robotsStopped) {
          visited.add(finalKey);
          if (robotsRedirects.length < 50) robotsRedirects.push({ from: nextUrl, to: landed });
          continue;
        }
        if (pages.length && finalKey !== nextKey && landed.startsWith(crawlOrigin) && !allowedByRobots(landed)) {
          visited.add(finalKey);
          if (robotsRedirects.length < 50) robotsRedirects.push({ from: nextUrl, to: landed });
          continue;
        }
        if (finalKey !== nextKey) {
          if (visited.has(finalKey)) continue;
          visited.add(finalKey);
          queued.add(finalKey);
        }
        pages.push(sharePageFacts(page, linkPool));
        try {
          onProgress?.(pages.length, maxPages);
          onPage?.(page, pages);
        } catch (error) {
          console.error("Audit progress callback failed", error);
        }
        if (resourceValidationBudget-- > 0) validations.push(validationFor(page));
        if (pages.length === 1 && page.rendered?.finalUrl) {
          crawlOrigin = new URL(page.rendered.finalUrl).origin;
        }

        if (!robotsKnown()) await robotsReady;
        for (const link of scope.followLinks ? page.rendered.internalLinks : []) {
          const href = scope.clean(withoutHash(link.href));
          const hrefKey = crawlKey(href);
          if (!href.startsWith(crawlOrigin) || !scope.allows(href)) continue;
          if (!allowedByRobots(href)) {
            robotsSkipped.add(hrefKey);
            continue;
          }
          if (!isLikelyHtmlUrl(href) || isEmailProtectionUrl(href) || visited.has(hrefKey) || queued.has(hrefKey))
            continue;
          if (queue.length - head + pages.length < maxPages) {
            sections.add(href, queue.push(href) - 1);
          } else {
            const index = sections.swapIn(href, {
              head,
              queue,
              replaceable: (url) => !seedKeys.has(crawlKey(url)) && loading.get(crawlKey(url))?.settled !== false
            });
            if (index < 0) continue;
            queued.delete(crawlKey(queue[index]));
            loading.delete(crawlKey(queue[index]));
            queue[index] = href;
          }
          queued.add(hrefKey);
          const loaded = speculative.delete(hrefKey) && loading.get(hrefKey);
          if (loaded && validateEarly) validateWhenLoaded(loaded.pending);
        }
        loadAhead();
      }
    } finally {
      finished = true;
    }

    return { pages, failed, validated: Promise.all(validations), checkpoint: null };
  }

  async function inspectPage(
    url,
    tabs,
    extractionRules = [],
    { wanted = () => true, onLinks = null, renderPlan = null, polite = null, policyRules = [], robotsStop = null } = {}
  ) {
    const renderAt = (target) =>
      tabs.run(async (browser) => {
        if (!wanted()) throw new Error("The crawl no longer needs this page.");
        await polite?.();
        if (freshDnsGuard && (await freshDnsGuard(new URL(target).hostname))) return null;
        return extractRenderedFacts(browser, target, {
          urlGuard,
          privateDnsGuard,
          clock,
          extractionRules,
          axeSource: axeFor(target)
        });
      });
    const key = crawlKey(url);
    const early =
      !tabs.rawOnly && urlGuard(url).ok && isLikelyHtmlUrl(url) && (!renderPlan || renderPlan.early(url, key))
        ? renderAt(url)
        : null;
    early?.catch(() => {});
    await polite?.();
    const staticFetch = await fetchText(url, robotsStop ? { stopRedirect: robotsStop } : {});
    if (staticFetch.stoppedAt)
      return {
        url,
        finalUrl: staticFetch.stoppedAt,
        isHtml: true,
        robotsStopped: true,
        status: staticFetch.status,
        rendered: { finalUrl: staticFetch.stoppedAt, internalLinks: [] }
      };
    const isHtml = isHtmlResponse(staticFetch, url);
    const finalUrl = staticFetch.url || url;
    const finalUrlCheck = urlGuard(finalUrl);
    const staticFacts = extractStaticFacts(staticFetch.body, finalUrl, staticFetch);
    if (isHtml) onLinks?.(staticFacts.internalLinks || [], finalUrl);
    const decision = tabs.rawOnly
      ? { render: false, reason: "raw-html-only" }
      : isHtml && finalUrlCheck.ok && renderPlan
        ? await renderPlan.decide({ key, finalUrl, html: staticFetch.body, staticFacts })
        : { render: true };
    const renderPending =
      isHtml && finalUrlCheck.ok && decision.render ? (finalUrl === url && early) || renderAt(finalUrl) : null;
    let renderedFacts = null;
    try {
      renderedFacts = renderPending ? await renderPending : null;
    } finally {
      decision.settle?.(
        renderedFacts ? (changedByJavaScript(staticFacts, renderedFacts) ? "changed" : "same") : "failed"
      );
    }
    const renderPrivateDnsBlocked = Boolean(renderPending) && !renderedFacts;
    const safeToRender = finalUrlCheck.ok && !renderPrivateDnsBlocked;
    const rendered = renderedFacts || staticFacts;
    const rawUnavailable = rawHtmlUnavailable(staticFetch, staticFacts, renderedFacts);

    const headerCanonical = rawUnavailable
      ? ""
      : canonicalHeader(headerValue(staticFetch.headers, "link"), finalUrl)[0];
    if (headerCanonical)
      for (const facts of new Set([staticFacts, renderedFacts].filter(Boolean)))
        if (!facts.canonical) Object.assign(facts, { canonical: headerCanonical, canonicalFromHeader: true });
    const pageStatic = rawUnavailable ? rawStandIn(renderedFacts) : staticFacts;
    const resourceWaterfall = buildResourceWaterfall({ url, finalUrl, rendered });
    const schemaProblems = structuredDataProblems([
      ...(rendered.schemaJson || staticFacts.schemaJson || []),
      ...(staticFacts.inlineSchemaJson || [])
    ]);
    const merchantGaps = merchantListingGaps(rendered.schemaJson || staticFacts.schemaJson || []);
    const orgSameAs = organizationSameAs(rendered.schemaJson || staticFacts.schemaJson || []);
    const storeFacts = storeMarkupFacts(rendered.schemaJson || staticFacts.schemaJson || []);
    const pageVerticalFacts = isHtml
      ? verticalFacts(rendered.schemaJson || staticFacts.schemaJson || [], {
          html: staticFetch.body || "",
          bodyText: rendered.bodyText || staticFacts.bodyText || ""
        })
      : null;
    const policyHits =
      isHtml && policyRules.length
        ? matchContentPolicy(
            policyRules,
            `${decodeEntities(stripTags(stripRawTextBlocks(String(staticFetch.body || "").slice(0, 2_000_000))))} ${renderedFacts?.bodyText || ""}`.replace(
              /\s+/g,
              " "
            ),
            finalUrl
          )
        : null;
    const personalData = isHtml
      ? findPersonalData(
          `${decodeEntities(stripTags(stripRawTextBlocks(String(staticFetch.body || "").slice(0, 2_000_000))))} ${renderedFacts?.bodyText || ""}`,
          {
            links: tagsNamed(staticFetch.body, "a")
              .map((tag) => attr(tag, "href"))
              .filter((href) => /^(?:mailto|tel):/i.test(href || ""))
          }
        )
      : null;
    const pageSchemaNodes = schemaNodes(rendered.schemaJson || staticFacts.schemaJson || []);
    const schemaArticle = articleMeta(pageSchemaNodes);
    const qualitySchema = qualitySchemaFacts(pageSchemaNodes);
    const localSchema = localBusinessSchema(pageSchemaNodes);
    const pageCarousel = isHtml ? carouselFacts(pageSchemaNodes) : null;
    const rawSchema = rendered.schemaJson || staticFacts.schemaJson || [];
    const agentSchema = { signals: agentSchemaSignals(rawSchema), org: orgSchemaFacts(rawSchema) };
    const schemaFacts = isHtml
      ? {
          vocab: schemaVocabProblems(rawSchema),
          entityNames: entityNames(pageSchemaNodes),
          entityAliases: entityAliases(pageSchemaNodes),
          brand: brandMarkupFacts(rawSchema, finalUrl),
          retired: [...retiredMarkup(staticFacts.schemaJson || rendered.schemaJson || [])]
        }
      : null;
    delete staticFacts.schemaJson;
    delete staticFacts.inlineSchemaJson;
    delete rendered.schemaJson;

    const extraction = rendered.extraction || null;
    delete rendered.extraction;
    const assets = assetSummary(rendered, finalUrl);
    const leftoverCode = leftoverAppCode(rendered);
    const brokenAssets = brokenPageAssets(rendered);
    const storeLegal = isHtml
      ? storeLegalFacts({
          html: staticFetch.body || "",
          bodyText: rendered.bodyText || staticFacts.bodyText || "",
          lang: rendered.lang || staticFacts.lang || "",
          links: rendered.links || staticFacts.links || []
        })
      : null;
    delete rendered.assetHeaders;
    const builtByScript = renderedFacts && (renderedFacts.wordCount || 0) > (staticFacts.wordCount || 0) * 2 + 50;
    const buyingHtml = renderedFacts?.buyingMarkup || (builtByScript ? "" : staticFetch.body || "");
    const buying = isHtml && buyingHtml ? buyingPageFacts(buyingHtml, finalUrl, { now: clock.now() }) : null;
    if (renderedFacts) delete renderedFacts.buyingMarkup;

    return {
      url,
      finalUrl,
      ...(extraction ? { extraction } : {}),
      ...(assets ? { assetSummary: assets } : {}),
      ...(merchantGaps.length ? { merchantGaps } : {}),
      ...(orgSameAs ? { orgSameAs } : {}),
      ...(localSchema ? { localSchema } : {}),
      ...(agentSchema.signals.length || Object.keys(agentSchema.org).length ? { agentSchema } : {}),
      ...(storeFacts ? { storeFacts } : {}),
      ...(pageCarousel?.lists.length || pageCarousel?.entities.length ? { carouselFacts: pageCarousel } : {}),
      ...(pageVerticalFacts ? { verticalFacts: pageVerticalFacts } : {}),
      ...(leftoverCode ? { leftoverCode } : {}),
      ...(brokenAssets.length ? { brokenAssets } : {}),
      ...(schemaFacts ? { schemaFacts } : {}),
      ...(storeLegal ? { storeLegal } : {}),
      ...(buying ? { buying } : {}),
      redirected: crawlKey(finalUrl) !== crawlKey(url),
      renderMode: renderedFacts ? "rendered" : "raw",
      ...(decision.reason ? { renderReason: decision.reason } : {}),
      ...(decision.template && !decision.render ? { renderTemplate: decision.template } : {}),
      renderSkippedReason:
        isHtml && !safeToRender
          ? renderPrivateDnsBlocked
            ? "This URL points at a private or internal address and cannot be audited."
            : finalUrlCheck.error || "Final URL left the audited origin."
          : "",
      status: rawUnavailable ? renderedFacts.status : staticFetch.status,
      ok: rawUnavailable ? true : staticFetch.ok,
      ...(rawUnavailable ? { rawUnavailable } : {}),
      ...(/ bot check /.test(rawUnavailable) ? { plainWall: wallFingerprint(staticFetch) } : {}),
      contentType: staticFetch.contentType,
      headers: rawUnavailable ? {} : staticFetch.headers,
      redirectChain: rawUnavailable ? [] : staticFetch.redirectChain,
      responseTimeMs: staticFetch.responseTimeMs || null,
      transferSize: rawUnavailable ? null : staticFetch.contentLength || byteLength(staticFetch.body),
      htmlBytes: rawUnavailable ? null : staticFetch.htmlBytes || null,
      isHtml,
      static: pageStatic,
      rendered,
      linkChecks: [],
      imageChecks: [],
      canonicalCheck: null,
      resourceWaterfall,
      schemaProblems,
      schemaArticle,
      qualitySchema,
      ...(policyHits ? { policyHits } : {}),
      ...(personalData && (personalData.emails || personalData.phones || personalData.ids.length)
        ? { personalData }
        : {})
    };
  }

  async function probeSite(startUrl, pages, sitemapUrls, robots, variantResultsPending, home = pages[0]) {
    const crawled = new Set(pages.flatMap((page) => [page.url, page.finalUrl].filter(Boolean).map(crawlKey)));
    const uncrawled = sitemapUrls.filter((url) => !crawled.has(crawlKey(url))).slice(0, 10);
    const variants = hostVariantProbes(startUrl);
    const origin = new URL(startUrl).origin;
    const hostname = new URL(startUrl).hostname;
    const declaredFavicon = home?.rendered?.favicon || home?.static?.favicon;
    const slashPage = pages.find((page) => {
      try {
        const url = new URL(page.finalUrl || page.url);
        return (
          page.status >= 200 && page.status < 300 && url.pathname.length > 1 && !url.search && page.isHtml !== false
        );
      } catch {
        return false;
      }
    });
    const slashSource = slashPage ? slashPage.finalUrl || slashPage.url : "";
    const slashVariant = slashSource ? (slashSource.endsWith("/") ? slashSource.slice(0, -1) : `${slashSource}/`) : "";
    const homeOk = home && home.isHtml !== false && home.status === 200 && !home.rawUnavailable;
    const validators = homeOk ? conditionalRequestHeaders(home.headers) : null;
    const conditionalUrl = homeOk ? home.finalUrl || home.url : "";
    const ampTargets = ampProbeTargets(pages);
    const pdfTargets = pdfProbeTargets(pages);
    const cloakTargets = cloakProbeTargets(pages);
    const checkGreenHost = !allowLocalAudits && !isLocalhost(hostname) && !/^[\d.]+$|:/.test(hostname);
    const hreflangTargets = hreflangProbeTargets(pages);
    const videoTargets = checkGreenHost ? videoProbeTargets(pages) : [];
    const appTargets = checkGreenHost ? appProbeTargets(pages) : [];
    const feedTarget = feedProbeTarget(pages);
    const platformTargets = home
      ? platformProbeTargets(JSON.stringify(home.static || {}).slice(0, 500_000), hostname)
      : [];
    const docsHosts = docsProbeHosts(pages);
    const youtubeEmbedIds = youtubeEmbedsByVideo(pages);
    const appSignals = pages.map((page) => page.static?.hygiene?.technical?.signals?.app || {});
    const appPaths = [
      appSignals.some((signal) => signal.android) ? "/.well-known/assetlinks.json" : "",
      appSignals.some((signal) => signal.ios) ? "/.well-known/apple-app-site-association" : ""
    ].filter(Boolean);
    const [
      sitemapResults,
      variantResults,
      aiReach,
      securityResults,
      emailDns,
      faviconProbe,
      slashResult,
      parityResults,
      wikidata,
      clickIdResults,
      conditionalResult,
      ampResults,
      docsResults,
      appLinkResults,
      localeResult,
      pdfResults,
      greenResult,
      hreflangResults,
      platformResults,
      videoResults,
      appResults,
      feedResult,
      cloakResults,
      youtubeCheck,
      publicJs,
      documents
    ] = await Promise.all([
      Promise.all(uncrawled.map((url) => fetchText(url))),
      variantResultsPending,
      probeAiReach(startUrl, pages, sitemapUrls, robots, home),
      Promise.all(SECURITY_PROBE_PATHS.map((path) => fetchText(`${origin}${path}`))),
      allowLocalAudits || isLocalhost(hostname) || /^[\d.]+$|:/.test(hostname)
        ? null
        : lookupEmailDns(fetchImpl, hostname),
      !home ? null : fetchText(declaredFavicon || `${origin}/favicon.ico`, { headBytes: 64 * 1024 }),
      slashVariant ? fetchText(slashVariant) : null,
      Promise.all(
        paritySample(pages).map((url) =>
          Promise.all([
            fetchText(url, { userAgent: PARITY_AGENTS.desktop }),
            fetchText(url, { userAgent: PARITY_AGENTS.mobile })
          ]).then(([desktop, mobile]) => ({ url, desktop, mobile }))
        )
      ),
      allowLocalAudits || isLocalhost(hostname) ? null : lookupWikidataEntity(fetchImpl, hostname),
      Promise.all(clickIdProbeUrls(home?.finalUrl || home?.url || startUrl).map((url) => fetchText(url))),
      validators?.request ? fetchText(conditionalUrl, { headers: validators.request }) : null,
      Promise.all(ampTargets.map((target) => fetchText(target.amp))),
      Promise.all(
        docsHosts.map((host) => Promise.all([fetchText(`https://${host}/`), fetchText(`https://${host}/sitemap.xml`)]))
      ),
      Promise.all(appPaths.map((path) => fetchText(`${origin}${path}`))),
      homeOk ? fetchText(conditionalUrl, { headers: { "accept-language": "de-DE,de;q=0.9" } }) : null,
      Promise.all(pdfTargets.map((url) => fetchText(url, { anyType: true }))),
      checkGreenHost
        ? fetchText(`https://api.thegreenwebfoundation.org/api/v3/greencheck/${encodeURIComponent(hostname)}`, {
            anyType: true
          })
        : null,
      Promise.all(hreflangTargets.map((url) => fetchText(url))).then(async (results) => {
        const origins = [
          ...new Set(
            hreflangTargets
              .map((url) => safeOrigin(url))
              .filter((value) => value && new URL(value).hostname !== hostname)
          )
        ].slice(0, 3);
        const robotsByOrigin = new Map(
          await Promise.all(
            origins.map(async (value) => {
              const robots = await fetchText(`${value}/robots.txt`, { anyType: true });
              return [value, robotsRules({ ...robots, url: `${value}/robots.txt` })];
            })
          )
        );
        return results.map((result, position) => ({
          ...result,
          offHostRobots: robotsByOrigin.get(safeOrigin(hreflangTargets[position])) || null
        }));
      }),
      Promise.all(platformTargets.map((host) => fetchText(`https://${host}/`))),
      Promise.all(videoTargets.map((video) => fetchText(youtubeOembedUrl(video.id), { anyType: true }))),
      Promise.all(appTargets.map((id) => fetchText(appLookupUrl(id), { anyType: true }))),
      feedTarget ? fetchText(feedTarget, { anyType: true }) : null,
      Promise.all(
        cloakTargets.map((url) =>
          Promise.all([
            fetchText(url, { userAgent: CRAWL_USER_AGENTS.chrome.value }),
            fetchText(url, { userAgent: CRAWL_USER_AGENTS["googlebot-smartphone"].value }),
            fetchText(url, {
              userAgent: CRAWL_USER_AGENTS.chrome.value,
              headers: { referer: "https://www.google.com/" }
            })
          ])
        )
      ),
      youtubeEmbedIds.size && youtubeApiKey && !allowLocalAudits
        ? checkYouTubeVideos(fetchImpl, [...youtubeEmbedIds.keys()], { apiKey: youtubeApiKey }).catch(() => null)
        : null,
      homeOk ? scanPublicJavaScript(home, origin, conditionalUrl) : null,
      scanPublicDocuments([...pdfTargets, ...dataFileTargets(pages)])
    ]);
    const securityProbes = Object.fromEntries(
      SECURITY_PROBE_PATHS.map((path, position) => [
        path,
        { status: securityResults[position].status, body: securityResults[position].body.slice(0, 2000) }
      ])
    );
    const hasFavicon =
      Boolean(declaredFavicon) || !home || (faviconProbe?.status === 200 && !/html/i.test(faviconProbe.contentType));
    const declaredFaviconProblem = declaredFavicon
      ? faviconProblem({
          url: declaredFavicon,
          probe: faviconProbe,
          allowed: robotsAllows(robotsRules(robots), declaredFavicon)
        })
      : "";
    const factsFor = (result, url) =>
      isHtmlResponse(result, url) ? extractStaticFacts(result.body, result.url, result) : {};
    const sitemapProbes = sitemapResults.map((result, position) => {
      const url = uncrawled[position];
      const facts = factsFor(result, url);
      return {
        url,
        finalUrl: result.url,
        status: result.status,
        redirected: crawlKey(result.url) !== crawlKey(url),
        headers: result.headers,
        static: facts,
        rendered: facts
      };
    });
    const hostVariants = variantResults.map((result, position) => ({
      ...variants[position],
      result: {
        status: result.status,
        url: result.url,
        canonical: factsFor(result, variants[position].url).canonical || ""
      }
    }));
    const slashProbe = slashResult
      ? {
          url: slashSource,
          variant: slashVariant,
          status: slashResult.status,
          redirected: slashResult.url !== slashVariant,
          challenged: isBotWall(slashResult),
          canonical: factsFor(slashResult, slashVariant).canonical || ""
        }
      : null;
    const parity = parityResults
      .filter(
        ({ desktop, mobile }) =>
          desktop.ok && mobile.ok && isHtmlResponse(desktop, desktop.url) && isHtmlResponse(mobile, mobile.url)
      )
      .map(({ url, desktop, mobile }) => ({
        url,
        desktop: factsFor(desktop, url),
        mobile: factsFor(mobile, url),
        vary: { desktop: desktop.headers?.vary || "", mobile: mobile.headers?.vary || "" },
        bytes: { desktop: desktop.body.length, mobile: mobile.body.length }
      }));
    const ownSite = hostname.replace(/^www\./, "");
    const hreflangProbes = hreflangResults.map((result, position) => {
      const url = hreflangTargets[position];
      const facts = factsFor(result, url);
      return {
        url,
        finalUrl: result.url,
        redirected: Boolean(result.url) && hrefOf(result.url) !== hrefOf(url),
        robotsBlocked: Boolean(result.offHostRobots) && !robotsAllows(result.offHostRobots, url),
        status: result.status,
        headers: result.headers,
        static: facts,
        rendered: facts
      };
    });
    const signalProbes = {
      videos: videoTargets.map((video, position) => ({ ...video, status: videoResults[position].status })),
      apps: appTargets.map((id, position) => {
        const result = appResults[position];
        try {
          return { id, found: result.status === 200 ? JSON.parse(result.body).resultCount > 0 : null };
        } catch {
          return { id, found: null };
        }
      }),
      podcast:
        feedResult?.status === 200
          ? (() => {
              const facts = podcastFeedFacts(feedResult.body);
              return facts ? { url: feedTarget, ...facts } : null;
            })()
          : null,
      platformHosts: platformTargets.map((host, position) => {
        const result = platformResults[position];
        const facts = factsFor(result, `https://${host}/`);
        return {
          host,
          status: result.status,
          finalUrl: result.url,
          canonical: facts.canonical || "",
          title: facts.title || "",
          robotsNoindex: hasNoindex(facts.robots) || hasNoindex(result.headers?.["x-robots-tag"])
        };
      }),
      cloak: cloakTargets.map((url, position) => {
        const [browser, googlebot, fromGoogle] = cloakResults[position];
        return { url, browser: cloakView(browser), googlebot: cloakView(googlebot), fromGoogle: cloakView(fromGoogle) };
      }),
      amp: ampTargets.map((target, position) => ({
        ...target,
        status: ampResults[position].status,
        canonical: factsFor(ampResults[position], target.amp).canonical || ""
      })),
      docs: docsHosts.map((host, position) => {
        const [docsHome, docsSitemap] = docsResults[position];
        const links = factsFor(docsHome, `https://${host}/`).links || [];
        return {
          host,
          status: docsHome.status,
          linksBack: links.some((link) => {
            try {
              return new URL(link.href).hostname.replace(/^www\./, "") === ownSite;
            } catch {
              return false;
            }
          }),
          sitemap: docsSitemap.status === 200 && /<(?:urlset|sitemapindex)\b/i.test(docsSitemap.body)
        };
      }),
      appLinks: appPaths.map((path, position) => ({
        path,
        status: appLinkResults[position].status,
        redirected: appLinkResults[position].url !== `${origin}${path}`,
        body: appLinkResults[position].body.slice(0, 20_000)
      })),
      pdfs: pdfTargets.map((url, position) => {
        const result = pdfResults[position];
        return {
          url,
          status: result.status,
          bytes: Number(result.headers?.["content-length"]) || result.htmlBytes || 0,
          ...(result.status === 200 && /pdf/i.test(result.contentType) ? pdfFacts(result.body, result.htmlBytes) : {})
        };
      }),
      greenHost: (() => {
        try {
          const data = greenResult?.status === 200 ? JSON.parse(greenResult.body) : null;
          return data && typeof data.green === "boolean" ? { green: data.green, hostedBy: data.hosted_by || "" } : null;
        } catch {
          return null;
        }
      })(),
      locale: localeResult
        ? {
            status: localeResult.status,
            finalUrl: localeResult.url,
            lang: factsFor(localeResult, conditionalUrl).lang || "",
            title: factsFor(localeResult, conditionalUrl).title || ""
          }
        : null
    };
    const conditionalProbe = validators
      ? {
          url: conditionalUrl,
          etag: validators.etag,
          lastModified: validators.lastModified,
          status: conditionalResult?.status ?? null
        }
      : null;
    const clickIdProbes = clickIdProbeUrls(home?.finalUrl || home?.url || startUrl).map((url, position) => ({
      url,
      finalUrl: clickIdResults[position].url,
      status: clickIdResults[position].status
    }));
    return {
      sitemapProbes,
      hostVariants,
      clickIdProbes,
      aiReach,
      securityProbes,
      publicJs,
      documents,
      emailDns,
      youtubeEmbeds: youtubeCheck ? youtubeEmbedSummary(youtubeEmbedIds, youtubeCheck) : null,
      hasFavicon,
      faviconProblem: declaredFaviconProblem,
      wikidata,
      slashProbe,
      parity,
      conditionalProbe,
      signalProbes,
      hreflangProbes
    };
  }

  async function scanPublicJavaScript(home, origin, homeUrl) {
    const scripts = firstPartyScripts(home, origin);
    const [page, ...bodies] = await Promise.all([
      fetchText(homeUrl),
      ...scripts.map((url) => fetchText(url, { anyType: true }))
    ]);
    const secrets = [
      ...scanForSecrets(page?.body, homeUrl),
      ...bodies.flatMap((result, index) => (result?.ok ? scanForSecrets(result.body, scripts[index]) : []))
    ];
    const mapUrls = [
      ...new Set(
        bodies
          .map((result, index) => (result?.ok ? sourceMapCandidate(result.body, scripts[index]) : ""))
          .filter(Boolean)
      )
    ].slice(0, JS_MAP_MAX_PROBES);
    const maps = await Promise.all(mapUrls.map((url) => fetchText(url, { anyType: true })));
    return { secrets, sourceMaps: mapUrls.filter((url, index) => isSourceMap(maps[index])) };
  }

  async function probeAiReach(startUrl, pages, sitemapUrls = [], robots = null, home = pages[0]) {
    const homeUrl = landedAddress(home) || startUrl;
    const sections = sectionBlocks(robots, [
      ...pages.flatMap((page) => [page.finalUrl || page.url]),
      ...(home?.rendered?.internalLinks || []).map((link) => link.href),
      ...sitemapUrls
    ]);
    const hrefs = [...(home?.rendered?.links || []), ...(home?.static?.links || [])].map((link) => link.href);
    const origin = new URL(homeUrl).origin;
    const discoveryFile = async (file) => {
      const result = await fetchText(`${origin}${file.path}`, { headers: { accept: "application/json" } });
      if (result.status === 200 || !file.alt) return [file.key, result];
      return [file.key, await fetchText(`${origin}${file.alt}`, { headers: { accept: "application/json" } })];
    };
    const productPage = pages.find((page) => page.storeFacts?.products?.some((product) => product.hasOffer));
    const [subdomainRobots, probes, markdown, agentFiles, productProbe] = await Promise.all([
      Promise.all(contentSubdomains(startUrl, hrefs).map((origin) => fetchText(`${origin}/robots.txt`))),
      Promise.all(AI_PROBE_AGENTS.map(({ userAgent }) => fetchText(homeUrl, { userAgent }))),
      fetchText(homeUrl, { headers: { accept: MARKDOWN_ACCEPT } }),
      Promise.all(AGENT_DISCOVERY_FILES.map(discoveryFile)),
      productPage
        ? fetchText(productPage.finalUrl || productPage.url, {
            userAgent: AI_PROBE_AGENTS[0].userAgent,
            headers: { accept: "text/html, application/json;q=0.9" },
            anyType: true
          })
        : null
    ]);
    const files = Object.fromEntries(agentFiles);
    const specUrl = serviceDescUrl(files.apiCatalog, origin);
    const poppyIssuer = poppyManifest(files.poppy).issuer;
    const [openapi, poppyResource] = await Promise.all([
      specUrl ? fetchText(specUrl, { headers: { accept: "application/json" } }) : null,
      poppyIssuer
        ? fetchText(`${origin}/.well-known/oauth-protected-resource`, { headers: { accept: "application/json" } })
        : null
    ]);
    if (poppyResource) files.poppyResource = poppyResource;
    const agents = summariseAgentProbes({
      homeUrl,
      homeHeaders: home?.headers || {},
      markdown,
      files,
      openapi,
      productProbe
    });
    agents.markdown.url = homeUrl;
    const subdomains = subdomainRobots
      .map((result) => {
        const origin = new URL(result.url).origin;
        const access = robotsAccess(result, `${origin}/`);
        return access
          ? {
              origin,
              blocked: [...access.blockedSearch, ...access.blockedAnswerBots].map(
                ({ agent, product, purpose = "search", rule = "" }) => ({ agent, product, purpose, rule })
              )
            }
          : null;
      })
      .filter((row) => row && row.blocked.length);
    const baseline = {
      status: home?.status ?? home?.rendered?.status ?? null,
      url: homeUrl,
      plainFailed: /^the plain request failed/.test(home?.rawUnavailable || "")
    };
    const plainWall = home?.plainWall || "";
    const firewall = probes
      .map((probe, position) =>
        firewallBlocked(baseline, probe) && !(plainWall && wallFingerprint(probe) === plainWall)
          ? {
              agent: AI_PROBE_AGENTS[position].agent,
              status: probe.status,
              url: homeUrl,
              ...(isBotWall(probe) ? { wall: aBotCheck(probe) } : {}),
              ...(probeRedirectedAway(baseline, probe) ? { redirectedTo: new URL(probe.url).hostname } : {}),
              ...(probe.status === 402 && probe.headers?.["crawler-price"]
                ? { price: String(probe.headers["crawler-price"]).slice(0, 40) }
                : {})
            }
          : null
      )
      .filter(Boolean);
    const aiHeads = probes
      .map((probe, position) => ({
        agent: AI_PROBE_AGENTS[position].agent,
        status: probe.status,
        ...(probe.status === 200 && /html/i.test(probe.contentType || "") && !isBotWall(probe)
          ? headMetadata(probe.body)
          : {})
      }))
      .filter((probe) => probe.head);
    return { sections, subdomains, firewall, firewallBaselineStatus: baseline.status, agents, aiHeads };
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

  async function collectPerformanceInsights(homePage, pageSpeedPending) {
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

  async function collectTopPagePerformance(
    startUrl,
    pages,
    options = {},
    pageSpeedFor = (url) => fetchPageSpeedInsights(url, options)
  ) {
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
      if (outcome.status === "fulfilled")
        results.set(candidates[position].url, { ...outcome.value, status: "success" });
    });
    return results;
  }

  async function fetchPageSpeedInsights(url, options = {}) {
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

  async function validatePageResources(rendered = {}, checkUrl = fetchResourceResult) {
    const pageUrl = rendered.finalUrl || "";
    const pageOrigin = pageUrl ? new URL(pageUrl).origin : "";
    const links = uniqueResources(rendered.links || [], "href")
      .slice(0, RESOURCE_LIMITS.linksPerPage)
      .map((link) => ({
        url: link.href,
        label: link.text || link.rawHref || link.href,
        kind: link.href && new URL(link.href).origin === pageOrigin ? "internal" : "external"
      }));
    const images = uniqueResources(
      (rendered.images || []).filter((image) => isHttpResourceUrl(image.src)),
      "src"
    )
      .slice(0, RESOURCE_LIMITS.imagesPerPage)
      .map((image) => ({
        url: image.src,
        label: image.alt || image.src,
        kind: "image"
      }));

    const canonicalOrigin = rendered.canonical ? safeOrigin(rendered.canonical) : "";
    const canonicalKind =
      canonicalOrigin && pageOrigin && isSameSiteOrigin(canonicalOrigin, pageOrigin) ? "internal" : "canonical";

    const checkResource = async (resource) => {
      const result = await checkUrl(resource.url);
      return result ? withResult(resource, result) : null;
    };
    const [linkChecks, imageChecks, canonicalCheck] = await Promise.all([
      Promise.all(links.map(checkResource)),
      Promise.all(images.map(checkResource)),
      rendered.canonical
        ? checkResource({ url: rendered.canonical, label: "canonical", kind: canonicalKind })
        : Promise.resolve(null)
    ]);
    if (
      canonicalCheck?.ok &&
      !canonicalCheck.redirected &&
      canonicalKind === "internal" &&
      withoutHash(rendered.canonical) !== withoutHash(pageUrl)
    )
      canonicalCheck.noindex = await canonicalNoindex(rendered.canonical);

    return {
      links: linkChecks.filter(Boolean),
      images: imageChecks.filter(Boolean),
      canonical: canonicalCheck
    };
  }

  function withResult(resource, result) {
    return {
      ...resource,
      ...result,
      redirected: result.redirectChain.length > 0
    };
  }

  const canonicalNoindex = memoized(async (url) => {
    try {
      if (!urlGuard(url).ok) return false;
      const { response } = await fetchPublicUrl(
        fetchImpl,
        url,
        {
          headers: { "user-agent": `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; evidence-backed SEO audit)` },
          signal: AbortSignal.timeout(RESOURCE_LIMITS.timeoutMs)
        },
        { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard, maxRedirects: 0 }
      );
      const header = response.headers.get("x-robots-tag") || "";
      if (hasNoindex(header) || !/text\/html/i.test(response.headers.get("content-type") || "")) {
        await response.body?.cancel().catch(() => {});
        return hasNoindex(header);
      }
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let html = "";
      while (reader && html.length < CANONICAL_HEAD_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
      }
      await reader?.cancel().catch(() => {});
      const facts = extractStaticFacts(html, url);
      return hasNoindex(facts.robots) || hasNoindex(facts.botRobots?.googlebot);
    } catch {
      return false;
    }
  });

  async function fetchResourceResult(url) {
    const checked = await fetchResource(url, "HEAD");
    return checked.status === 403 || checked.status === 405 ? fetchResource(url, "GET") : checked;
  }

  function prefetchDeclaredImages({ url, rendered }, checkUrl) {
    for (const image of [rendered.openGraph?.image, rendered.twitter?.image, rendered.appleTouchIcon]) {
      if (image) checkUrl(image);
    }
    if (!rendered.appleTouchIcon && safeOrigin(url)) checkUrl(`${safeOrigin(url)}/apple-touch-icon.png`);
  }

  async function checkDeclaredImages(pages, fetchOnce) {
    const results = [];
    const seen = new Set();
    const probedOrigins = new Set();
    for (const page of pages) prefetchDeclaredImages(page, fetchOnce);

    const checkCandidate = async (page, candidate) => {
      if (!candidate.url || seen.has(candidate.url)) return null;
      seen.add(candidate.url);
      const fetched = await fetchOnce(candidate.url);
      if (!fetched) return null;
      const checked = withResult({ url: candidate.url, label: candidate.key, kind: "image" }, fetched);
      const contentType = checked.contentType.toLowerCase();
      const isImage =
        contentType.includes("image/") ||
        (!contentType && /\.(png|jpe?g|gif|webp|avif|svg)$/.test(new URL(candidate.url).pathname));
      const result = {
        pageUrl: page.url,
        key: candidate.key,
        url: candidate.url,
        ok: Boolean(checked.ok) && isImage,
        status: checked.status,
        contentType: checked.contentType,
        error: checked.error || "",
        redirected: checked.redirected
      };
      results.push(result);
      return result;
    };

    for (const page of pages) {
      const { rendered } = page;
      await checkCandidate(page, { key: "og", url: rendered.openGraph?.image });
      await checkCandidate(page, { key: "twitter", url: rendered.twitter?.image });
      const declaredIcon = await checkCandidate(page, {
        key: "apple-touch-icon",
        url: rendered.appleTouchIcon
      });
      const iconAlreadyOk =
        declaredIcon?.ok ||
        results.some((check) => check.key === "apple-touch-icon" && check.ok && check.url === rendered.appleTouchIcon);
      if (iconAlreadyOk) continue;
      let pageOrigin;
      try {
        pageOrigin = new URL(page.url).origin;
      } catch {
        continue;
      }
      if (probedOrigins.has(pageOrigin)) continue;
      probedOrigins.add(pageOrigin);
      await checkCandidate(page, {
        key: "apple-touch-icon-probe",
        url: `${pageOrigin}/apple-touch-icon.png`
      });
    }
    return results;
  }

  async function fetchResource(url, method) {
    const failed = {
      ok: false,
      status: null,
      finalUrl: url,
      contentType: "",
      contentLength: 0,
      headers: {},
      redirectChain: []
    };
    try {
      const result = urlGuard(url);
      if (!result.ok) return { ...failed, guarded: true, error: result.error };

      const { response, finalUrl, redirectChain } = await fetchPublicUrl(
        fetchImpl,
        url,
        {
          method,
          headers: { "user-agent": `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; evidence-backed SEO audit)` },
          signal: AbortSignal.timeout(RESOURCE_LIMITS.timeoutMs)
        },
        {
          allowPrivate: allowLocalAudits,
          privateAddressResolver: privateDnsGuard,
          maxRedirects: RESOURCE_LIMITS.maxRedirects
        }
      );

      const blocked = method !== "HEAD" && [202, 403, 405, 429, 503].includes(response.status);
      const body = blocked ? await readBlockedSample(response) : "";
      return {
        ok: response.ok,
        status: response.status,
        finalUrl,
        contentType: response.headers.get("content-type") || "",
        contentLength: Number(response.headers.get("content-length")) || 0,
        headers: headersToObject(response.headers),
        redirectChain,
        ...(body && looksLikeChallenge(body) ? { challengeBody: true } : {}),
        error: ""
      };
    } catch (error) {
      return { ...failed, error: error.message };
    }
  }

  async function fetchBytes(url, maxBytes) {
    if (!urlGuard(url).ok) return null;
    const { response } = await fetchPublicUrl(
      fetchImpl,
      url,
      {
        headers: { "user-agent": `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; evidence-backed SEO audit)` },
        signal: AbortSignal.timeout(15_000)
      },
      { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard }
    );
    if (!response.ok || /text\/html/i.test(response.headers.get("content-type") || "")) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const reader = response.body?.getReader();
    const chunks = [];
    let size = 0;
    while (reader && size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader?.cancel().catch(() => {});
    const bytes = new Uint8Array(Math.min(size, maxBytes));
    let offset = 0;
    for (const chunk of chunks) {
      const part = chunk.subarray(0, bytes.length - offset);
      bytes.set(part, offset);
      offset += part.length;
      if (offset >= bytes.length) break;
    }
    return bytes;
  }

  async function scanPublicDocuments(urls = []) {
    const results = await Promise.all(
      urls.map(async (url) => {
        try {
          const bytes = await fetchBytes(url, MAX_DOCUMENT_BYTES);
          if (!bytes?.length) return null;
          const facts = findPersonalData(await documentText(url, bytes));
          return { url, dataFile: !/\.pdf$/i.test(new URL(url).pathname), facts };
        } catch {
          return null;
        }
      })
    );
    return results.filter(Boolean);
  }

  async function probeImageMetadata(targets = []) {
    return Promise.all(
      targets.map(async (target) => {
        try {
          if (!urlGuard(target.url).ok) return null;
          const { response } = await fetchPublicUrl(
            fetchImpl,
            target.url,
            {
              headers: {
                range: `bytes=0-${IMAGE_PROBE_BYTES - 1}`,
                "user-agent": `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; evidence-backed SEO audit)`
              },
              signal: AbortSignal.timeout(8000)
            },
            { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard }
          );
          if (!response.ok || !/^image\//i.test(response.headers.get("content-type") || "")) {
            await response.body?.cancel().catch(() => {});
            return target.kind === "logo" ? { ...target, ok: false } : null;
          }
          const reader = response.body?.getReader();
          const chunks = [];
          let size = 0;
          while (reader && size < IMAGE_PROBE_BYTES) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            size += value.length;
          }
          await reader?.cancel().catch(() => {});
          const bytes = new Uint8Array(Math.min(size, IMAGE_PROBE_BYTES));
          let offset = 0;
          for (const chunk of chunks) {
            const part = chunk.subarray(0, bytes.length - offset);
            bytes.set(part, offset);
            offset += part.length;
            if (offset >= bytes.length) break;
          }
          return { ...target, ok: true, meta: readImageMetadata(bytes) };
        } catch {
          return null;
        }
      })
    );
  }

  async function siteOriginFor(url) {
    const start = new URL(url).origin;
    const usable = (target) => {
      try {
        return Boolean(target) && (allowLocalAudits || urlGuard(target).ok) ? new URL(target).origin : "";
      } catch {
        return "";
      }
    };
    let lastHop = "";
    const home = await fetchText(url, {
      stopRedirect: (target) => {
        lastHop = target;
        return false;
      }
    });
    if (home.status == null && /timed? ?out|abort/i.test(home.error || "")) return usable(lastHop) || start;
    if (!home.ok || isBotWall(home)) return start;
    return usable(home.url || url) || start;
  }

  async function fetchText(
    url,
    { userAgent = "", headers = null, anyType = false, stopRedirect = null, headBytes = 0 } = {}
  ) {
    const failed = (error, responseTimeMs = null) => ({
      ok: false,
      status: null,
      url,
      contentType: "",
      body: "",
      headers: {},
      redirectChain: [],
      responseTimeMs,
      contentLength: 0,
      error
    });
    try {
      const started = clock.now();
      const status = urlGuard(url);
      if (!status.ok) return failed(status.error, clock.now() - started);
      const { response, finalUrl, redirectChain, stoppedAt } = await fetchPublicUrl(
        fetchImpl,
        url,
        {
          headers: {
            ...headers,
            "user-agent": userAgent || `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; evidence-backed SEO audit)`
          },
          signal: AbortSignal.timeout(15_000)
        },
        { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard, stopRedirect }
      );
      if (stoppedAt) {
        await response.body?.cancel().catch(() => {});
        return {
          ok: false,
          status: response.status,
          url: finalUrl,
          stoppedAt,
          contentType: "",
          body: "",
          headers: {},
          redirectChain,
          responseTimeMs: 0,
          contentLength: 0
        };
      }

      const contentType = response.headers.get("content-type") || "";
      const read =
        anyType ||
        contentType.includes("text") ||
        contentType.includes("html") ||
        contentType.includes("xml") ||
        contentType.includes("json")
          ? await readTextLimited(response, 1_000_000, GOOGLEBOT_HTML_BYTES + 1)
          : headBytes > 0
            ? await readBytesLimited(response, headBytes)
            : { text: "", bytes: 0 };
      const body = read.text;
      return {
        ok: response.ok,
        status: response.status,
        url: finalUrl,
        contentType,
        body,
        headers: headersToObject(response.headers),
        redirectChain,
        responseTimeMs: clock.now() - started,
        contentLength: Number(response.headers.get("content-length")) || read.bytes || byteLength(body),
        htmlBytes: read.bytes,
        ...(read.head ? { head: read.head } : {})
      };
    } catch (error) {
      return failed(error.message);
    }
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

const CANONICAL_HEAD_BYTES = 65_536;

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

function hrefOf(url) {
  try {
    return new URL(url).href;
  } catch {
    return String(url || "");
  }
}

function clientRedirectKind(page, requested) {
  if (page.static?.metaRefresh || page.rendered?.metaRefresh) return "meta refresh";
  if (Object.keys(page.headers || {}).some((key) => key.toLowerCase() === "refresh")) return "Refresh header";
  try {
    const from = new URL(requested);
    const to = new URL(page.rendered?.finalUrl || "");
    const samePath = from.origin === to.origin && from.pathname === to.pathname;
    const loads = page.rendered?.documentLoads;
    if (Number.isFinite(loads)) return loads > 1 ? "JavaScript" : "";
    const sameTitle = (page.static?.title || "").trim() === (page.rendered?.title || "").trim();
    return samePath && sameTitle ? "" : "JavaScript";
  } catch {
    return "";
  }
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

function memoized(compute) {
  const results = new Map();
  return (key) => {
    if (!results.has(key)) results.set(key, compute(key));
    return results.get(key);
  };
}

const RAW_HTML_TABS = Object.freeze({
  size: RENDER_TABS,
  rawOnly: true,
  lost: false,
  run: () => Promise.reject(Object.assign(new Error("This audit reads raw HTML only."), { code: "RAW_HTML_ONLY" })),
  close: async () => {}
});

function createTabPool(browser, size, { relaunch = null } = {}) {
  let active = 0;
  const waiting = [];
  let current = Promise.resolve(browser);
  const launched = [current];
  let relaunched = false;
  let lost = null;
  const goneError = (cause) =>
    Object.assign(new Error("The audit browser stopped responding, so the crawl stopped early."), {
      code: "BROWSER_GONE",
      cause
    });
  const handled = new Set();
  const recover = async (deadBrowser, cause) => {
    if (lost) return false;
    if (handled.has(deadBrowser)) {
      await current.catch(() => null);
      return !lost;
    }
    handled.add(deadBrowser);
    if (relaunched || typeof relaunch !== "function") {
      lost = cause;
      return false;
    }
    relaunched = true;
    Promise.resolve(deadBrowser?.close?.()).catch(() => {});
    current = Promise.resolve().then(relaunch);
    launched.push(current);
    try {
      await current;
      return true;
    } catch (error) {
      lost = error;
      return false;
    }
  };
  const attempt = async (task, retried) => {
    if (lost) throw goneError(lost);
    const opened = await current;
    try {
      return await task(opened);
    } catch (error) {
      if (!browserLooksDead(opened, error)) throw error;
      if (!retried && (await recover(opened, error))) return attempt(task, true);
      throw goneError(lost || error);
    }
  };
  return {
    size,
    get lost() {
      return Boolean(lost);
    },
    async run(task) {
      if (active < size) active += 1;
      else await new Promise((resolve) => waiting.push(resolve));
      try {
        return await attempt(task, false);
      } finally {
        const next = waiting.shift();
        if (next) next();
        else active -= 1;
      }
    },
    close: () =>
      Promise.allSettled(launched.map((pending) => pending.then((opened) => opened?.close?.()))).then(() => {})
  };
}

function failedPageReason(error) {
  if (error?.code === "BROWSER_GONE") return "the audit browser stopped responding partway through the crawl";
  const message = String(error?.message || "")
    .replace(/\s+/g, " ")
    .trim();
  if (/timeout|timed out/i.test(message)) return "the pages took too long to load";
  return message ? message.slice(0, 160).replace(/\.$/, "") : "the pages did not load";
}

const ROBOTS_BODY_LIMIT = 64_000;

function robotsBodyForFixes(robots) {
  if (!robots?.ok || typeof robots.body !== "string" || robots.body.length > ROBOTS_BODY_LIMIT) return null;
  if (isBotWall(robots) || /^\s*</.test(robots.body)) return null;
  return { url: robots.url || "", body: robots.body };
}

export const SITEMAP_PROBE_PATHS = [
  "/sitemap.xml",
  "/sitemap_index.xml",
  "/sitemap-index.xml",
  "/wp-sitemap.xml",
  "/sitemap-0.xml"
];

const isSitemapResponse = (response) =>
  Boolean(response?.ok) && /<(?:urlset|sitemapindex)\b/i.test(String(response.body || "").slice(0, 20_000));

async function discoverSitemap(origin, robotsPending, fetchText) {
  const first = await fetchText(`${origin}/sitemap.xml`);
  if (first.ok && !sitemapLooksHtml(first)) return first;
  const robots = await Promise.resolve(robotsPending).catch(() => null);
  const listed = sitemapLocationsFromRobots(robots?.ok ? robots.body : "").filter((url) => safeOrigin(url) === origin);
  const candidates = [...new Set([...listed, ...SITEMAP_PROBE_PATHS.slice(1).map((path) => `${origin}${path}`)])].slice(
    0,
    8
  );
  const probed = [`${origin}/sitemap.xml`];
  for (const url of candidates) {
    probed.push(url);
    const response = await fetchText(url);
    if (isSitemapResponse(response)) return { ...response, url: response.url || url, probed };
  }
  return { ...first, probed };
}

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
    summary: summarize(findings, pages, maxPages),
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
    pageSummaries: buildPageSummaries(pages, findings, startUrl),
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
    repairPlan: buildRepairPlan(findings),
    repairBrief: "",
    fixPack: buildFixPack(page, origin, findings, []),
    indexability: indexabilitySummary(pages),
    projectedScore: null
  };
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

function robotsStatusText(robots) {
  const status = Number(robots?.status) || 0;
  return status ? `GET /robots.txt returned HTTP ${status}` : "GET /robots.txt got no response";
}

function createCrawlPolicy(robotsPending, agent = CRAWLER_AGENT) {
  let rules = null;
  let unreachable = false;
  let known = false;
  let nextRequestAt = 0;
  const ready = Promise.resolve(robotsPending)
    .then((robots) => {
      unreachable = robotsUnreachable(robots);
      rules = robotsRules(robots);
    })
    .catch(() => (unreachable = true))
    .finally(() => (known = true));
  return {
    ready,
    known: () => known,
    allows: (href) => !unreachable && (!rules || rules.isAllowed(href, agent) !== false),
    async polite() {
      if (!known) await ready;
      const delayMs = Math.min(Number(rules?.getCrawlDelay?.(agent)) * 1000 || 0, MAX_CRAWL_DELAY_MS);
      if (!(delayMs > 0)) return;
      const now = Date.now();
      const wait = Math.max(0, nextRequestAt - now);
      nextRequestAt = Math.max(now, nextRequestAt) + delayMs;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    }
  };
}

function cachedHostCheck(check, ttlMs) {
  const answers = new Map();
  return (hostname) => {
    const key = String(hostname || "").toLowerCase();
    const now = Date.now();
    const cached = answers.get(key);
    if (cached && cached.expiresAt > now) return cached.answer;
    const answer = Promise.resolve()
      .then(() => check(hostname))
      .catch((error) => {
        answers.delete(key);
        throw error;
      });
    answers.set(key, { answer, expiresAt: now + ttlMs });
    return answer;
  };
}

// upstream: https://developer.chrome.com/docs/web-platform/long-animation-frames — Long Animation Frame entries (buffered) attribute main-thread script time to each script's source URL.
async function scriptMainThreadTime(page) {
  const rows = await page
    .evaluate(
      (waitMs) =>
        new Promise((resolve) => {
          const totals = new Map();
          const add = (entries) => {
            for (const frame of entries || [])
              for (const script of frame.scripts || []) {
                const source = String(script.sourceURL || "");
                if (!/^https?:/.test(source)) continue;
                totals.set(source, (totals.get(source) || 0) + Number(script.duration || 0));
              }
          };
          try {
            const observer = new PerformanceObserver((list) => add(list.getEntries()));
            observer.observe({ type: "long-animation-frame", buffered: true });
            setTimeout(() => {
              add(observer.takeRecords());
              observer.disconnect();
              resolve([...totals].map(([url, ms]) => ({ url, ms: Math.round(ms) })));
            }, waitMs);
          } catch {
            resolve([]);
          }
        }),
      80
    )
    .catch(() => []);
  return Array.isArray(rows)
    ? rows
        .filter((row) => row && typeof row.url === "string" && Number(row.ms) > 0)
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 40)
    : [];
}

async function extractRenderedFacts(browser, url, options = {}) {
  const clock = options.clock || SYSTEM_CLOCK;
  const page = await browser.newPage();
  const started = clock.now();

  try {
    const network = trackRequests(page);
    await installRenderRequestGuard(page, options);

    // upstream: https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-lifecycleEvent — networkAlmostIdle is at most 2 requests in flight for 500ms; beacons, polling and chat widgets keep a request or two open, so waiting for zero would hold every such page to the ceiling.
    const navigationTimeoutMs = Number(options.navigationTimeoutMs) > 0 ? Number(options.navigationTimeoutMs) : 25_000;
    let loadSettled = true;
    let response;
    try {
      response = await page.goto(url, {
        waitUntil: "load",
        timeout: navigationTimeoutMs
      });
      loadSettled = await waitForNetworkAlmostIdle(page, network, NETWORK_IDLE_WAIT_MS);
    } catch (navigationError) {
      if (!/timeout/i.test(String(navigationError?.message || ""))) throw navigationError;
      loadSettled = false;
      if (network) network.tracker.documents = 0;
      response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: navigationTimeoutMs
      });
    }
    await waitForDomQuiet(page);

    const facts = await page.evaluate(pageFacts);

    const extraction = await runPageExtraction(page, options.extractionRules);
    const scriptMainThread = await scriptMainThreadTime(page);
    const loadDurationMs = clock.now() - started;
    const axe = await runAxe(page, options.axeSource);

    return {
      ...facts,
      ...(extraction ? { extraction } : {}),
      ...(axe ? { axe } : {}),
      ...(scriptMainThread.length ? { scriptMainThread } : {}),
      status: response?.status() || null,
      tls: await tlsDetails(response),
      assetHeaders: network?.assets || [],
      ...(network ? { documentLoads: network.tracker.documents } : {}),
      ...(network?.errors?.length && facts.domHygiene
        ? { domHygiene: { ...facts.domHygiene, jsErrors: network.errors.slice(0, 3) } }
        : {}),
      loadSettled,
      loadDurationMs
    };
  } finally {
    await page.close();
  }
}

async function tlsDetails(response) {
  try {
    const details = await response?.securityDetails?.();
    if (!details) return null;
    const read = (key) => (typeof details[key] === "function" ? details[key]() : details[key]);
    return {
      validTo: Number(read("validTo")) || null,
      protocol: String(read("protocol") || ""),
      issuer: String(read("issuer") || "")
    };
  } catch {
    return null;
  }
}

function isMainDocumentLoad(request) {
  try {
    return Boolean(
      request.resourceType?.() === "document" &&
      request.isNavigationRequest?.() &&
      !request.frame?.()?.parentFrame?.() &&
      !request.redirectedFrom?.() &&
      !request.redirectChain?.()?.length
    );
  } catch {
    return false;
  }
}

function trackRequests(page) {
  if (typeof page.on !== "function") return null;
  const inFlight = new Set();
  const listeners = new Set();
  const changed = () => listeners.forEach((listener) => listener());
  const tracker = { documents: 0 };
  page.on("request", (request) => {
    inFlight.add(request);
    if (isMainDocumentLoad(request)) tracker.documents += 1;
    changed();
  });
  const assets = [];
  page.on("response", (response) => {
    try {
      const type = response.request?.()?.resourceType?.() || "";
      if (assets.length >= 60 || !["script", "stylesheet", "image", "font"].includes(type)) return;
      const headers = response.headers?.() || {};
      assets.push({
        url: response.url(),
        type,
        status: response.status(),
        cacheControl: String(headers["cache-control"] || ""),
        contentEncoding: String(headers["content-encoding"] || ""),
        contentLength: Number(headers["content-length"]) || 0
      });
    } catch {
      return;
    }
  });
  const errors = [];
  page.on("pageerror", (error) => {
    if (errors.length < 5)
      errors.push(
        String(error?.message || error)
          .split("\n")[0]
          .slice(0, 160)
      );
  });
  for (const event of ["requestfinished", "requestfailed"]) {
    page.on(event, (request) => {
      inFlight.delete(request);
      changed();
    });
  }
  return { inFlight, listeners, assets, errors, tracker };
}

async function waitForNetworkAlmostIdle(page, network, timeoutMs) {
  if (!network) {
    if (typeof page.waitForNetworkIdle !== "function") return true;
    return page.waitForNetworkIdle({ idleTime: NETWORK_QUIET_MS, timeout: timeoutMs }).then(
      () => true,
      () => false
    );
  }
  return new Promise((resolve) => {
    let quiet = null;
    const finish = (settled) => {
      clearTimeout(quiet);
      clearTimeout(ceiling);
      network.listeners.delete(check);
      resolve(settled);
    };
    const check = () => {
      if (network.inFlight.size > NETWORK_BUSY_REQUESTS) {
        clearTimeout(quiet);
        quiet = null;
      } else if (!quiet) {
        quiet = setTimeout(() => finish(true), NETWORK_QUIET_MS);
      }
    };
    const ceiling = setTimeout(() => finish(false), timeoutMs);
    network.listeners.add(check);
    check();
  });
}

async function waitForDomQuiet(page) {
  await page.evaluate(waitForQuietDom, { quietMs: 150, maxMs: 1500 }).catch(() => false);
}

async function installRenderRequestGuard(page, options = {}) {
  const intercept = async (target, request) => {
    const requestUrl = typeof request?.url === "function" ? request.url() : String(request?.url || "");
    const allowed = await isAllowedRenderRequest(requestUrl, options);
    const action = allowed ? target?.continue : target?.abort;
    if (typeof action === "function") await action.call(target);
  };
  if (typeof page?.route === "function") {
    await page.route("**/*", (route) => intercept(route, typeof route.request === "function" ? route.request() : null));
    return;
  }
  if (typeof page?.setRequestInterception !== "function" || typeof page?.on !== "function") return;
  await page.setRequestInterception(true);
  page.on("request", (request) => intercept(request, request));
}

async function isAllowedRenderRequest(requestUrl = "", options = {}) {
  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return ["about:", "blob:", "data:"].includes(parsed.protocol);
  const status =
    typeof options.urlGuard === "function" ? options.urlGuard(parsed.href) : publicAuditUrlStatus(parsed.href);
  return status.ok && !(options.privateDnsGuard && (await options.privateDnsGuard(parsed.hostname)));
}

function buildRepairPlan(findings) {
  return findings
    .filter((finding) => finding.severity !== "good")
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .map((finding, index) => ({
      priority: index + 1,
      severity: finding.severity,
      title: finding.title,
      ...(finding.ruleId ? { ruleId: finding.ruleId } : {}),
      pageUrl: finding.pageUrl || null,
      pageLabel: finding.pageLabel || null,
      proof: finding.evidence,
      fix: finding.fix,
      confidence: finding.confidence || "verified",
      source: finding.source || null,
      snippet: finding.snippet || null,
      estimatedEffort: finding.estimatedEffort || finding.effort || titleMatch(EFFORT_RULES, finding, "15-30 min"),
      workType: finding.workType || titleMatch(WORK_TYPE_RULES, finding, "review"),
      acceptance:
        finding.acceptance ||
        titleMatch(
          ACCEPTANCE_CHECKS,
          finding,
          "Rerun the audit. This problem is gone, or marked needs review with the reason shown."
        )
    }));
}

function mergeRepairPlans(basePlan = [], extraItems = []) {
  return [...basePlan, ...(extraItems || [])].map((item, index) => ({ ...item, priority: index + 1 }));
}

function renderCoverageBriefLines(pages = []) {
  const coverage = renderCoverage(pages);
  if (!coverage.raw) return [];
  const templates = coverage.rawTemplates.map((item) => `${item.template} (${item.pages})`).join(", ");
  return [
    `- Browser-rendered pages: ${coverage.rendered}; checked from raw HTML only: ${coverage.raw}, because their template's rendered samples showed no JavaScript changes: ${templates}`
  ];
}

const BRIEF_SEVERITY = { critical: "Critical", warning: "Warning", notice: "Notice" };
const BRIEF_MAX_FIXES = 30;
const BRIEF_MAX_GUARDED = 20;
const BRIEF_PROOF_CHARS = 200;

function briefDate(value) {
  const date = new Date(value || "");
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
        date
      );
}

/** @param {any[]} findings @param {any[]} repairPlan @returns {string[]} a line that counts the open problems the fix order leaves out and says where they are, or none */
function briefLeftOutLines(findings = [], repairPlan = []) {
  const planned = new Set(repairPlan.map((item) => `${item.title}\n${item.pageUrl || ""}`));
  const left = findings.filter(
    (finding) =>
      Object.hasOwn(BRIEF_SEVERITY, finding?.severity) && !planned.has(`${finding.title}\n${finding.pageUrl || ""}`)
  );
  if (!left.length) return [];
  const counts = [
    ["critical", "critical", "critical"],
    ["warning", "warning", "warnings"],
    ["notice", "notice", "notices"]
  ]
    .map(([severity, one, many]) => [left.filter((finding) => finding.severity === severity).length, one, many])
    .filter(([count]) => count)
    .map(([count, one, many]) => plural(Number(count), String(one), String(many)));
  const phrase = counts.length > 1 ? `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}` : counts[0];
  const names = [...new Set(left.map((finding) => issuePatternKey(finding.title)))];
  const named = `${names.slice(0, 5).join("; ")}${names.length > 5 ? `; and ${names.length - 5} more` : ""}`;
  return [
    `Not in the fix order: ${phrase} (${named}). ${left.length === 1 ? "It is" : "They are"} on the report's To fix list and in its Excel download.`,
    ""
  ];
}

export function buildRepairBrief(report) {
  const { url: startUrl, score, summary, pages, findings, repairPlan, performance } = report;
  const lines = [
    "# SEO Fix Kit repair brief",
    "",
    `- Site: ${startUrl}`,
    ...(briefDate(report.scannedAt) ? [`- Checked: ${briefDate(report.scannedAt)}`] : []),
    `- Scanned pages: ${summary.pagesScanned}`,
    ...renderCoverageBriefLines(pages),
    `- Score: ${score}/100`,
    `- Issues: ${summary.critical} critical, ${summary.warnings} ${summary.warnings === 1 ? "warning" : "warnings"}, ${summary.notices} ${summary.notices === 1 ? "notice" : "notices"}`,
    ""
  ];

  if (!repairPlan.length) {
    lines.push("## Fix order", "", "No critical repairs found in this scan.", "");
  } else {
    lines.push("## Fix order", "");
    const problems = new Set(repairPlan.map((item) => issuePatternKey(item.title))).size;
    const across = problems < repairPlan.length ? ` across ${plural(problems, "problem")}` : "";
    const same = problems === 1 ? "the same problem" : `the same ${problems} problems once each`;
    lines.push(
      repairPlan.length > BRIEF_MAX_FIXES
        ? `The top ${BRIEF_MAX_FIXES} of ${repairPlan.length} fixes${across}, most important first. The other ${repairPlan.length - BRIEF_MAX_FIXES} are in fixes.csv in the fix kit and on the report's To fix list.`
        : `${repairPlan.length === 1 ? "1 fix" : `${repairPlan.length} fixes${across}, most important first`}. FIXES.md in the fix kit lists ${same}.`,
      ""
    );
    const shown = repairPlan.slice(0, BRIEF_MAX_FIXES);
    shown.forEach((item, index) => {
      const number = index + 1;
      const indent = " ".repeat(`${number}. `.length);
      lines.push(
        `${number}. [${BRIEF_SEVERITY[item.severity] || item.severity}] ${item.title}`,
        `${indent}- Proof: ${item.proof}`,
        `${indent}- Fix: ${item.fix}`,
        ...(item.acceptance ? [`${indent}- Done when: ${item.acceptance}`] : [])
      );
      if (item.snippet) {
        const snippet = String(item.snippet || "").replaceAll("```", "` ` `");
        const language = /^\s*</.test(snippet) ? "html" : /^\s*[{["]/.test(snippet) ? "json" : "text";
        lines.push(
          "",
          `${indent}\`\`\`${language}`,
          ...snippet.split("\n").map((line) => (line ? `${indent}${line}` : "")),
          `${indent}\`\`\``,
          ""
        );
      } else {
        const key = issuePatternKey(item.title);
        const pattern = shown.findIndex(
          (other, at) => at < index && other.snippet && issuePatternKey(other.title) === key
        );
        if (pattern >= 0) {
          lines.push(
            `${indent}- Code: none is ready for this page. Use the code in item ${pattern + 1} as the pattern and write this page's own text; don't paste the same text on every page.`
          );
        }
      }
    });
    if (lines.at(-1)) lines.push("");
  }
  lines.push(...briefLeftOutLines(findings, repairPlan));

  if (pages[0]?.rendered) {
    const facts = pages[0].rendered;
    lines.push(
      "## Rendered proof snapshot",
      "",
      `- Rendered title: ${facts.title || "missing"}`,
      `- Rendered description: ${facts.description || "missing"}`,
      `- Rendered H1s: ${facts.h1s?.join(" | ") || "none"}`,
      `- Rendered word count: ${facts.wordCount ?? "unknown"}`,
      `- Rendered internal links: ${facts.internalLinks?.length ?? 0}`,
      `- Broken rendered links: ${pages[0].linkChecks?.filter(isBrokenResource).length ?? 0}`,
      `- Broken rendered images: ${pages[0].imageChecks?.filter(isBrokenResource).length ?? 0}`,
      `- Rendered load time: ${facts.loadDurationMs ?? "unknown"}ms${facts.loadSettled === false ? " (network never went almost idle; snapshot taken at the audit's 10s ceiling)" : ""}`,
      `- Rendered schema types: ${facts.schemaTypes?.join(", ") || "none"}`,
      ""
    );
  }

  if (performance && performance.status !== "skipped") {
    lines.push("## Performance proof snapshot", "");
    lines.push(`- Source: ${performance.source || "rendered-lab"}`);
    if (Number.isFinite(performance.performanceScore)) {
      lines.push(`- Mobile PageSpeed score: ${performance.performanceScore}/100`);
    }
    const metrics = performance.labMetrics || {};
    if (metrics.largestContentfulPaint?.display) lines.push(`- LCP: ${metrics.largestContentfulPaint.display}`);
    if (metrics.totalBlockingTime?.display) lines.push(`- TBT: ${metrics.totalBlockingTime.display}`);
    if (metrics.cumulativeLayoutShift?.display) lines.push(`- CLS: ${metrics.cumulativeLayoutShift.display}`);
    if (metrics.speedIndex?.display) lines.push(`- Speed Index: ${metrics.speedIndex.display}`);
    if (performance.fieldData?.overallCategory) {
      lines.push(`- Field data category: ${performance.fieldData.overallCategory}`);
    }
    if (performance.opportunities?.length) {
      lines.push(
        `- Top opportunity: ${performance.opportunities[0].title} (${performanceOpportunityEvidence(performance.opportunities[0])})`
      );
    }
    if (performance.reason) lines.push(`- Note: ${performance.reason}`);
    lines.push("");
  }

  lines.push(...resourceWaterfallBriefLines(pages[0]?.resourceWaterfall));
  for (const [key, briefLines] of [
    ["competitorBenchmark", competitorBenchmarkBriefLines],
    ["competitorPlaybook", competitorPlaybookBriefLines],
    ["crawlInventory", crawlInventoryBriefLines],
    ["renderedCrawlScale", renderedCrawlScaleBriefLines],
    ["crawlIntelligence", crawlIntelligenceBriefLines],
    ["backlinkAudit", backlinkAuditBriefLines],
    ["localSeoAudit", localSeoAuditBriefLines],
    ["searchPerformance", searchPerformanceBriefLines],
    ["searchOpportunities", searchOpportunityBriefLines],
    ["keywordRankAudit", keywordRankAuditBriefLines],
    ["keywordVolumes", keywordVolumeBriefLines],
    ["paidAds", paidAdsBriefLines],
    ["platformSeoAudit", platformSeoAuditBriefLines],
    ["aiAnswerReadiness", aiAnswerReadinessBriefLines],
    ["growthOpportunities", growthOpportunitiesBriefLines],
    ["geoReadiness", geoReadinessBriefLines]
  ])
    lines.push(...briefLines(report[key]));

  const guarded = findings.filter((finding) => finding.severity === "good");
  if (guarded.length) {
    lines.push(
      "## Appendix: do not fix these",
      "",
      "These looked like problems but are not, so leave them as they are.",
      ""
    );
    for (const finding of guarded.slice(0, BRIEF_MAX_GUARDED)) {
      lines.push(`- ${finding.title}${finding.evidence ? `: ${clipAtWord(finding.evidence, BRIEF_PROOF_CHARS)}` : ""}`);
    }
    if (guarded.length > BRIEF_MAX_GUARDED)
      lines.push(`- and ${guarded.length - BRIEF_MAX_GUARDED} more in the report`);
    lines.push("");
  }

  lines.push("Re-run SEO Fix Kit after shipping changes and keep only fixes that match visible page content.");
  return `${markdownLineBreaks(lines).join("\n")}\n`;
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

const PAGESPEED_TOP_PAGES = 6;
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

const SPREAD_SCAN = 32;

export function sectionSpread(pages = [], queue = [], head = 0) {
  const counts = new Map();
  const waiting = new Map();
  let biggest = "";
  const bump = (section, by) => {
    const count = (counts.get(section) || 0) + by;
    counts.set(section, count);
    if (by > 0 && count > (counts.get(biggest) || 0)) biggest = section;
  };
  const add = (url, index) => {
    const section = pathSection(url);
    bump(section, 1);
    if (index >= head) {
      if (!waiting.has(section)) waiting.set(section, []);
      waiting.get(section).push({ index, url });
    }
  };
  for (const page of pages) bump(pathSection(page.url || page.finalUrl), 1);
  queue.forEach((url, index) => index >= head && add(url, index));
  const freeSlot = (section, { head: from, queue: list, replaceable }) => {
    const slots = waiting.get(section) || [];
    for (let at = slots.length - 1; at >= 0 && at >= slots.length - SPREAD_SCAN; at -= 1) {
      const slot = slots[at];
      if (slot.index < from || list[slot.index] !== slot.url) {
        slots.splice(at, 1);
        continue;
      }
      if (replaceable(slot.url)) return { ...slot, at };
    }
    return null;
  };
  const swapIn = (url, crawl) => {
    const section = pathSection(url);
    const own = counts.get(section) || 0;
    if (own + 1 >= (counts.get(biggest) || 0)) return -1;
    let victim = "";
    let slot = freeSlot(biggest, crawl);
    if (slot) victim = biggest;
    else
      for (const [name, count] of counts) {
        if (count <= own + 1 || (victim && count <= (counts.get(victim) || 0))) continue;
        const free = freeSlot(name, crawl);
        if (free) {
          victim = name;
          slot = free;
        }
      }
    if (!slot) return -1;
    waiting.get(victim).splice(slot.at, 1);
    bump(victim, -1);
    if (victim === biggest) for (const [name, count] of counts) if (count > (counts.get(biggest) || 0)) biggest = name;
    add(url, slot.index);
    return slot.index;
  };
  return { add, swapIn, counts };
}

const pathSection = (url = "") => {
  try {
    const segments = new URL(url).pathname.split("/").filter(Boolean);
    return segments.length > 1 ? segments[0] : `/${segments[0] || ""}`;
  } catch {
    return url;
  }
};

const PAGESPEED_WORDS = ["pagespeed", "largest contentful paint", "total blocking time", "layout shift"];
const EFFORT_RULES = [
  [["broken link", "broken image"], "15-45 min"],
  [PAGESPEED_WORDS, "45-120 min"],
  [["robots", "sitemap"], "15-30 min"],
  [["title", "description", "canonical"], "5-15 min"],
  [["social", "schema", "viewport"], "15-45 min"],
  [["hreflang", "security", "https"], "30-90 min"],
  [["slow", "large"], "45-120 min"],
  [["thin", "internal links", "heading"], "30-90 min"]
];
const WORK_TYPE_RULES = [
  [["title", "description", "thin", "alt"], "content"],
  [["schema", "canonical", "viewport", "social"], "code"],
  [["broken link", "broken image"], "content"],
  [["robots", "sitemap", "redirect", "hreflang", "https", "security", "slow", "large", ...PAGESPEED_WORDS], "technical"]
];
const ACCEPTANCE_CHECKS = [
  [["title"], "The page has its own title that names its topic and isn't cut off in search results."],
  [["description"], "The page has one meta description of about 70 to 165 characters."],
  [["h1"], "The page shows one H1 that names its main topic."],
  [["internal links"], "The loaded page has normal <a href> links to your important pages."],
  [[["broken", "link"]], "Every link listed here now loads, or you removed it on purpose."],
  [[["broken", "image"]], "Every image listed here now loads, or you removed it on purpose."],
  [["redirecting internal"], "Internal links go straight to the final URL with no redirect."],
  [["canonical conflicts"], "The page has either noindex or a canonical tag pointing elsewhere, not both."],
  [["noindex"], "Pages you want in search have no noindex tag or header."],
  [["canonical"], "The page has one canonical tag with its preferred URL."],
  [["hreflang"], "Each hreflang code appears once, is valid, includes this page, and points at a page that loads."],
  [["json"], "The JSON-LD parses without errors and has @context and an @type that matches the page."],
  [["https", "hsts", "security"], "The page loads over HTTPS, sends the security headers, and loads no http:// files."],
  [PAGESPEED_WORDS, "A rerun shows the PageSpeed numbers in the passing range and this problem gone."],
  [
    ["slow", "large image", "large html"],
    "A rerun shows a smaller download or faster load. Then check real-user Core Web Vitals in Search Console."
  ],
  [["social share"], "The page has og:image and twitter:image tags pointing at a 1200x630 image."],
  [["apple touch"], "The page links an Apple touch icon that loads."],
  [["alt"], 'Meaningful images have alt text. Decorative images have alt="".'],
  [["structured data"], "The JSON-LD is valid and describes only what the page shows."],
  [["viewport"], "The page has a viewport meta tag with width=device-width."],
  [["language"], "The <html> tag has the right lang attribute."],
  [["encoding"], 'The page declares UTF-8 with <meta charset="utf-8">.'],
  [["doctype"], "The HTML starts with <!doctype html>."],
  [["redirect"], "The canonical tag, sitemap and internal links all use the final URL."],
  [["robots.txt"], "/robots.txt loads and includes a Sitemap: line."],
  [["sitemap"], "/sitemap.xml loads and lists the pages you want in search."]
];

function titleMatch(rules, finding, fallback) {
  const title = finding.title.toLowerCase();
  const has = (word) => (Array.isArray(word) ? word.every(has) : title.includes(word));
  return rules.find(([words]) => words.some(has))?.[1] ?? fallback;
}

function shouldRunPageSpeed(startUrl, options = {}) {
  if (options.pageSpeed === false || options.disabled) return false;
  if (options.pageSpeed === true) return true;
  const parsed = new URL(startUrl);
  return ["http:", "https:"].includes(parsed.protocol) && !isLocalhost(parsed.hostname);
}

function parsePageSpeedResult(raw = {}) {
  const lighthouse = raw.lighthouseResult || {};
  const audits = lighthouse.audits || {};
  const rawScore = lighthouse.categories?.performance?.score;
  const performanceScore = Number.isFinite(rawScore) ? Math.round(rawScore * 100) : null;
  const labMetrics = {
    firstContentfulPaint: metricFromAudit(audits["first-contentful-paint"]),
    largestContentfulPaint: metricFromAudit(audits["largest-contentful-paint"]),
    totalBlockingTime: metricFromAudit(audits["total-blocking-time"]),
    cumulativeLayoutShift: metricFromAudit(audits["cumulative-layout-shift"]),
    speedIndex: metricFromAudit(audits["speed-index"])
  };
  const fieldMetrics = raw.loadingExperience === undefined ? {} : raw.loadingExperience.metrics || {};
  return {
    analysisTimestamp: raw.analysisUTCTimestamp || "",
    finalUrl: raw.id || "",
    performanceScore,
    category: scoreCategory(performanceScore),
    fieldData: {
      overallCategory: raw.loadingExperience?.overall_category || "",
      originFallback: Boolean(raw.loadingExperience?.origin_fallback),
      metrics: {
        largestContentfulPaint: fieldMetric(fieldMetrics.LARGEST_CONTENTFUL_PAINT_MS, "ms"),
        interactionToNextPaint: fieldMetric(fieldMetrics.INTERACTION_TO_NEXT_PAINT, "ms"),
        cumulativeLayoutShift: fieldMetric(fieldMetrics.CUMULATIVE_LAYOUT_SHIFT_SCORE, "ratio"),
        firstContentfulPaint: fieldMetric(fieldMetrics.FIRST_CONTENTFUL_PAINT_MS, "ms")
      }
    },
    labMetrics,
    opportunities: topPageSpeedOpportunities(audits),
    ...(agenticBrowsingOf(lighthouse) ? { agenticBrowsing: agenticBrowsingOf(lighthouse) } : {})
  };
}

export function agenticBrowsingOf(lighthouse = {}) {
  const category = lighthouse.categories?.["agentic-browsing"] || lighthouse.categories?.agenticBrowsing;
  if (!category?.auditRefs?.length) return null;
  const audits = category.auditRefs
    .map((ref) => {
      const audit = lighthouse.audits?.[ref.id];
      if (!audit) return null;
      const result =
        typeof audit.score !== "number" || ["notApplicable", "manual", "informative"].includes(audit.scoreDisplayMode)
          ? "n/a"
          : audit.score >= 1
            ? "pass"
            : "fail";
      return { id: ref.id, title: String(audit.title || ref.id).slice(0, 120), result };
    })
    .filter(Boolean);
  const scored = audits.filter((audit) => audit.result !== "n/a");
  return { passed: scored.filter((audit) => audit.result === "pass").length, total: scored.length, audits };
}

function metricFromAudit(audit = {}) {
  return {
    title: audit.title || "",
    value: Number(audit.numericValue || 0),
    display: audit.displayValue || formatMetricValue(audit.numericValue),
    score: typeof audit.score === "number" ? Math.round(audit.score * 100) : null
  };
}

function fieldMetric(metric, unit) {
  if (!metric) return null;
  const percentile = unit === "ratio" ? Number(metric.percentile || 0) / 100 : Number(metric.percentile || 0);
  return {
    percentile,
    display: unit === "ratio" ? percentile.toFixed(2) : `${Math.round(percentile)}ms`,
    category: metric.category || ""
  };
}

const PAGESPEED_OPPORTUNITIES = [
  ["render-blocking-insight", ["render-blocking-resources"]],
  ["unused-javascript", []],
  ["unused-css-rules", []],
  ["unminified-javascript", []],
  ["unminified-css", []],
  [
    "image-delivery-insight",
    ["modern-image-formats", "uses-optimized-images", "uses-responsive-images", "efficient-animated-content"]
  ],
  ["offscreen-images", []],
  ["total-byte-weight", []],
  ["document-latency-insight", ["server-response-time", "redirects", "uses-text-compression"]],
  ["lcp-breakdown-insight", ["lcp-phases-insight", "largest-contentful-paint-element"]],
  ["lcp-discovery-insight", ["prioritize-lcp-image", "lcp-lazy-loaded"]],
  ["cache-insight", ["use-cache-insight", "uses-long-cache-ttl"]],
  ["cls-culprits-insight", ["layout-shifts"]],
  ["network-dependency-tree-insight", ["critical-request-chains", "uses-rel-preconnect"]],
  ["font-display-insight", ["font-display"]],
  ["third-parties-insight", ["third-party-summary"]],
  ["legacy-javascript-insight", ["legacy-javascript"]],
  ["duplicated-javascript-insight", ["duplicated-javascript"]],
  ["dom-size-insight", ["dom-size"]],
  ["forced-reflow-insight", []],
  ["viewport-insight", ["viewport"]]
];

export function pageSpeedOpportunityIds(audits = {}) {
  return PAGESPEED_OPPORTUNITIES.map(
    ([current, legacy]) =>
      [current, ...legacy].find((id) => audits[id] && audits[id].scoreDisplayMode !== "notApplicable") || ""
  ).filter(Boolean);
}

function auditSavingsMs(audit = {}) {
  const overall = Number(audit.details?.overallSavingsMs || 0);
  if (overall > 0) return overall;
  const metric = audit.metricSavings || {};
  return Math.max(
    0,
    Number(metric.LCP || 0),
    Number(metric.FCP || 0),
    Number(metric.TBT || 0),
    Number(metric.INP || 0)
  );
}

function topPageSpeedOpportunities(audits = {}) {
  return pageSpeedOpportunityIds(audits)
    .map((id) => {
      const audit = audits[id];
      const savingsMs = auditSavingsMs(audit);
      const savingsBytes = Number(audit.details?.overallSavingsBytes || audit.details?.debugData?.wastedBytes || 0);
      const score = typeof audit.score === "number" ? audit.score : null;
      const hasSavings = savingsMs > 0 || savingsBytes > 0;
      const failed = score !== null && score < 0.9;
      if (!hasSavings && !failed) return null;
      return {
        id,
        title: audit.title || id,
        description: audit.description || "",
        displayValue: audit.displayValue || "",
        score: score === null ? null : Math.round(score * 100),
        savingsMs,
        savingsBytes
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.savingsMs - a.savingsMs || b.savingsBytes - a.savingsBytes)
    .slice(0, 5);
}

function buildRenderedPerformanceSummary(homePage) {
  const rendered = homePage?.rendered || {};
  return {
    performanceScore: null,
    category: "",
    fieldData: {
      overallCategory: "",
      originFallback: false,
      metrics: {}
    },
    labMetrics: {
      renderedLoad: {
        title: "Rendered browser load",
        value: Number(rendered.loadDurationMs || 0),
        display: rendered.loadDurationMs ? `${Math.round(rendered.loadDurationMs)}ms` : "unknown",
        score: null
      },
      htmlTransfer: {
        title: "Initial HTML transfer",
        value: Number(homePage?.transferSize || 0),
        display: formatBytes(homePage?.transferSize || 0),
        score: null
      }
    },
    opportunities: []
  };
}

function scoreCategory(score) {
  if (!Number.isFinite(score)) return "";
  if (score >= 90) return "fast";
  if (score >= PERFORMANCE_LIMITS.needsImprovementScore) return "good";
  if (score >= PERFORMANCE_LIMITS.poorScore) return "needs-improvement";
  return "poor";
}

function formatMetricValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  return number >= 1000 ? `${(number / 1000).toFixed(1)}s` : `${Math.round(number)}ms`;
}

function isHttpResourceUrl(value = "") {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function brokenPageAssets(rendered = {}) {
  const seen = new Set();
  return (rendered.assetHeaders || [])
    .filter((asset) => ["script", "stylesheet"].includes(asset.type) && Number(asset.status) >= 400)
    .filter((asset) => asset.url && !APP_ASSET.test(asset.url) && !seen.has(asset.url) && seen.add(asset.url))
    .slice(0, 10)
    .map(({ url, type, status }) => ({ url, type, status: Number(status) }));
}

async function readBlockedSample(response) {
  try {
    const reader = response.body?.getReader?.();
    if (!reader) return "";
    const decoder = new TextDecoder();
    let text = "";
    while (text.length < 8192) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
    return text.slice(0, 8192);
  } catch {
    return "";
  }
}

function uniqueResources(items = [], key) {
  const seen = new Set();
  return items.filter((item) => {
    const value = item?.[key];
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function headersToObject(headers) {
  const output = {};
  headers?.forEach?.((value, key) => {
    output[key.toLowerCase()] = value;
  });
  const cookies = headers?.getSetCookie?.() || [];
  if (cookies.length) output["set-cookie"] = cookies.map((cookie) => cookie.replace(/=[^;]*/, "=…")).join("\n");
  else if (output["set-cookie"]) output["set-cookie"] = output["set-cookie"].replace(/=[^;,]*/g, "=…");
  return output;
}

function byteLength(value) {
  return new TextEncoder().encode(String(value || "")).length;
}

export function rawHtmlUnavailable(staticFetch = {}, staticFacts = {}, rendered = null) {
  const renderedStatus = Number(rendered?.status || 0);
  if (!rendered || renderedStatus < 200 || renderedStatus >= 400) return "";
  if (!staticFetch.status) return `the plain request failed${staticFetch.error ? `: ${staticFetch.error}` : ""}`;
  if (isChallenged(staticFetch))
    return `the plain request got ${aBotCheck(staticFetch)} (HTTP ${staticFetch.status}) instead of the page`;
  if (staticFetch.status >= 400) return `the server refused the plain request with HTTP ${staticFetch.status}`;
  const thinRaw = Number(staticFacts.wordCount || 0) < 50;
  const sample = String(staticFetch.body || "").slice(0, 20_000);
  if (thinRaw && looksLikeChallenge(sample) && !BOT_CHALLENGE.test(String(rendered.title || "")))
    return `the plain request got ${aBotCheck(staticFetch)} instead of the page`;
  return "";
}

function rawStandIn(rendered) {
  const facts = { ...rendered, source: "raw-unavailable" };
  delete facts.extraction;
  delete facts.schemaJson;
  return facts;
}

function isHtmlResponse(fetchResult, url) {
  const contentType = (fetchResult.contentType || "").toLowerCase();
  if (contentType.includes("text/html") || contentType.includes("application/xhtml+xml")) return true;
  if (
    isLikelyHtmlUrl(url) &&
    (contentType.includes("application/octet-stream") ||
      contentType.includes("binary/octet-stream") ||
      contentType.includes("text/plain"))
  ) {
    return true;
  }
  if (contentType) return false;
  return isLikelyHtmlUrl(url);
}

function isLikelyHtmlUrl(value) {
  try {
    const pathname = new URL(value).pathname.toLowerCase();
    return !/\.(txt|xml|json|csv|pdf|png|jpe?g|gif|webp|svg|ico|css|js|map|zip)$/i.test(pathname);
  } catch {
    return false;
  }
}

/** @param {Response} response a binary response
 * @param {number} maxBytes how much of its start to keep
 * @returns {Promise<{ text: string, bytes: number, head: Uint8Array }>} its first bytes; the rest is not downloaded
 */
export async function readBytesLimited(response, maxBytes) {
  if (!response.body) return { text: "", bytes: 0, head: new Uint8Array(0) };
  const reader = response.body.getReader();
  const head = new Uint8Array(maxBytes);
  let kept = 0;
  while (kept < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = value.subarray(0, maxBytes - kept);
    head.set(take, kept);
    kept += take.byteLength;
  }
  if (kept >= maxBytes) await reader.cancel("enough bytes").catch(() => {});
  return { text: "", bytes: kept, head: head.subarray(0, kept) };
}

export async function readTextLimited(response, maxBytes, countUpTo = maxBytes) {
  if (!response.body) return { text: "", bytes: 0 };
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let kept = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (kept < maxBytes) {
      chunks.push(value);
      kept += value.byteLength;
    }
    if (total > countUpTo) {
      await reader.cancel("HTML byte limit exceeded");
      break;
    }
  }

  const merged = new Uint8Array(Math.min(kept, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk.slice(0, Math.max(0, merged.length - offset)), offset);
    offset += chunk.byteLength;
    if (offset >= merged.length) break;
  }
  return { text: decodeHtmlBytes(merged, response.headers?.get?.("content-type") || ""), bytes: total };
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

function buildPageSummaries(pages, findings, startUrl) {
  return pages.map((page) => {
    const pageFindings = findings.filter((finding) => finding.pageUrl === page.url && finding.severity !== "good");
    const guards = findings.filter((finding) => finding.pageUrl === page.url && finding.severity === "good");
    const { rendered: facts, static: staticFacts } = page;
    return {
      url: page.url,
      path: pathLabel(page.url, startUrl),
      status: page.status,
      finalUrl: facts.finalUrl || page.finalUrl || page.url,
      score: scoreFindings(pageFindings),
      critical: pageFindings.filter((finding) => finding.severity === "critical").length,
      warnings: pageFindings.filter((finding) => finding.severity === "warning").length,
      notices: pageFindings.filter((finding) => finding.severity === "notice").length,
      guards: guards.length,
      title: facts.title || "",
      h1: facts.h1s?.[0] || "",
      wordCount: facts.wordCount || 0,
      internalLinks: facts.internalLinks?.length || 0,
      brokenLinks: page.linkChecks.filter(isBrokenResource).length,
      brokenImages: page.imageChecks.filter(isBrokenResource).length,
      rendered: page.renderMode !== "raw",
      loadDurationMs: facts.loadDurationMs || 0,
      loadSettled: page.renderMode === "raw" ? null : facts.loadSettled === true,
      responseTimeMs: page.responseTimeMs || null,
      schemaTypes: facts.schemaTypes || [],
      staticWordCount: staticFacts.wordCount || 0,
      staticH1: staticFacts.h1s?.[0] || "",
      staticInternalLinks: staticFacts.internalLinks?.length || 0,
      indexable: page.indexability ? page.indexability.indexable : null,
      indexabilityReasons: page.indexability?.reasons.map((reason) => reason.label) || [],
      linkScore: page.linkScore ?? null,
      inlinks: page.inlinks ?? null,
      contentInlinks: page.contentInlinks ?? null,
      description: facts.description || "",
      images: [
        ...new Set((facts.images || []).map((image) => image.src).filter((src) => /^https?:/.test(src || "")))
      ].slice(0, 5),
      videos: (facts.videoEmbeds || []).filter((src) => /youtube(-nocookie)?\.com\/embed\//.test(src)).slice(0, 3)
    };
  });
}

function summarize(findings, pages, maxPages) {
  return {
    pagesScanned: pages.length,
    maxPages,
    crawlLimitHit: pages.length >= maxPages,
    critical: findings.filter((finding) => finding.severity === "critical").length,
    warnings: findings.filter((finding) => finding.severity === "warning").length,
    notices: findings.filter((finding) => finding.severity === "notice").length,
    guardedFalsePositives: findings.filter((finding) => finding.severity === "good").length,
    totalFindings: findings.length,
    scoring: scoreBreakdown(findings)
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

export { issuePatternKey, projectedScore, withScoreGains };

const SYSTEM_CLOCK = Object.freeze({ now: () => Date.now() });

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

export { escapeHtml };

export { hreflangSlip };

export { isBotWall, isChallenged };

export { VERSION, normalizeUrl, publicAuditUrlStatus };

export { ROOT_PUBLIC_LASTMODS, ROOT_PUBLIC_PATHS, ROOT_UNDATED_PATHS, rootSitemap };
