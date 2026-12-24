import { aBotCheck, BOT_CHALLENGE, isBotWall, isChallenged, looksLikeChallenge, wallFingerprint } from "./bot-walls.js";
import { hasNoindex, mayBeGeneralNoindex } from "./robots-directives.js";
import { ownRobotsTxt } from "./ai-access-policy.js";
import { presenceFindings } from "./presence-rules.js";
import { videoSourcesFromMarkup } from "./video-sources.js";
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
import {
  distinctFixes,
  issuePatternKey,
  scoreBreakdown,
  scoreFindings,
  scoreFromPenalty,
  SCORING_METHOD,
  severityPenalty
} from "./fix-patterns.js";
import { escapeHtml, stripRawTextBlocks } from "./html.js";
import { VERSION, normalizeUrl, publicAuditUrlStatus } from "./audit-basics.js";
import { RULES_VERSION, scoreKey, stampRuleIds } from "./rule-ids.js";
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
import {
  buildResourceWaterfall,
  resourceWaterfallBriefLines,
  resourceWaterfallFindings
} from "./resource-waterfall.js";
import { pageContentFindings, softNotFoundFinding } from "./page-content-rules.js";
import { countWords, displayWidth, hasWideCharacters } from "./word-count.js";
import { contentPolicyFindings, matchContentPolicy, parseContentPolicy } from "./content-policy.js";
import { staticContentSignals } from "./content-signals.js";
import { authorImageTargets, buildQualityAudit, qualitySchemaFacts, qualityTextFacts } from "./quality-audit.js";
import { aiManipulationFacts } from "./ai-manipulation.js";
import {
  AI_PROBE_AGENTS,
  contentSubdomains,
  contentUsageOf,
  TRAINING_USAGE_TOKEN,
  describeBlocked,
  firewallBlocked,
  probeRedirectedAway,
  regionalCrawlersFor,
  robotsAccess,
  rslLicenseOf,
  sectionBlocks
} from "./robots-access.js";
import {
  hostVariantProbes,
  indexabilityOf,
  indexabilitySummary,
  internalLinkScores,
  pageRuleFindings,
  robotsMetaNotes,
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
import { isPrivateSignInPage, navFindings } from "./nav-rules.js";
import { SECURITY_PROBE_PATHS, lookupEmailDns, securityFindings } from "./security-audit.js";
import {
  MAX_DOCUMENT_BYTES,
  dataFileTargets,
  documentText,
  findPersonalData,
  personalDataFindings
} from "./personal-data.js";
import { cloakProbeTargets, cloakView, seoSpamFindings } from "./seo-spam-rules.js";
import { pinterestClaimFindings, pinterestFacts } from "./pinterest.js";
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
import { baseTagFacts, htmlHygiene, hygieneFindings, retiredMarkup } from "./hygiene-rules.js";
import { detectFramework } from "./framework-detect.js";
import { contentOnErrorStatus, servedErrorPage } from "./error-pages.js";
import { servedPageFailure } from "./check-failures.js";
import { brandMarkupFacts, logoProbeTargets, siteNameFindings } from "./site-name-rules.js";
import {
  buildSchemaSnippet,
  canonicalSnippet,
  DESCRIPTION_PLACEHOLDER,
  descriptionSnippet,
  headingSnippet,
  langSnippet,
  shortenTitle,
  suggestDescription,
  suggestTitle,
  TITLE_PLACEHOLDER,
  titleSnippet
} from "./snippet-builders.js";
import { schemaVocabFindings, schemaVocabProblems } from "./schema-vocab-rules.js";
import { complianceFindings } from "./compliance-rules.js";
import { buildBuyingPsychology, buyingPageFacts } from "./buying-psychology.js";
import { aiActFindings } from "./ai-act-rules.js";
import {
  AGENT_DISCOVERY_FILES,
  MARKDOWN_ACCEPT,
  agentToolFacts,
  estimateTokens,
  htmlToMarkdown,
  summariseAgentProbes,
  poppyManifest
} from "./agent-readiness.js";
import { agentHeadLinks, serviceDescUrl, webmcpPageTools } from "./agent-tool-quality.js";
import { agentFormFacts, agentSchemaSignals } from "./agent-jobs.js";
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
import { inlineSchemaJson } from "./inline-markup.js";
import { backgroundImageFindings } from "./background-image-rules.js";
import { clipAtWord, markdownLineBreaks, plural, severityRank } from "./text.js";
import { safeOrigin, withoutHash } from "./url.js";
import { hreflangSlip } from "./iso-codes.js";

const DOCS = {
  ourCrawler: "https://seofixkit.com/bot",
  javascript: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics",
  title: "https://developers.google.com/search/docs/appearance/title-link",
  snippets: "https://developers.google.com/search/docs/appearance/snippet",
  structuredData: "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data",
  hreflang: "https://developers.google.com/search/docs/specialty/international/localized-versions",
  coreWebVitals: "https://developers.google.com/search/docs/appearance/core-web-vitals",
  linkBestPractices: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
  noindex: "https://developers.google.com/search/docs/crawling-indexing/block-indexing"
};

const RESOURCE_LIMITS = {
  linksPerPage: 50,
  imagesPerPage: 25,
  maxRedirects: 5,
  timeoutMs: 7000,
  largeHtmlBytes: 500_000,
  largeImageBytes: 500_000,
  slowRenderMs: 4000
};
const RENDER_TABS = 16;
const FINDINGS_PREVIEW_MS = 2000;

export const GOOGLEBOT_HTML_BYTES = 2 * 1024 * 1024;
export const ROBOTS_MAX_BYTES = 500 * 1024;
const GOOGLEBOT_LIMIT_DOC = "https://developers.google.com/search/blog/2026/03/crawler-blog-post";
const CRAWLER_AGENT = "SEOFixKit";
const MAX_CRAWL_DELAY_MS = 10_000;
const NETWORK_IDLE_WAIT_MS = 10_000;
const NETWORK_BUSY_REQUESTS = 2;
const NETWORK_QUIET_MS = 500;
const PERFORMANCE_LIMITS = {
  poorScore: 50,
  needsImprovementScore: 75,
  lcpPoorMs: 4000,
  lcpNeedsImprovementMs: 2500,
  clsPoor: 0.25,
  clsNeedsImprovement: 0.1,
  tbtPoorMs: 600,
  tbtNeedsImprovementMs: 300,
  fcpNeedsImprovementMs: 1800,
  speedIndexNeedsImprovementMs: 3400
};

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

function landedAddress(page) {
  if (!page) return "";
  const served = page.finalUrl || page.url || "";
  const rendered = page.rendered?.finalUrl || "";
  if (rendered && (page.clientRedirect || originOf(rendered) !== originOf(served))) return rendered;
  return served;
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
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

function sitemapLooksHtml(sitemap = {}) {
  return (
    Boolean(sitemap.ok) &&
    !/<(?:urlset|sitemapindex)\b/i.test(String(sitemap.body || "")) &&
    (/text\/html|application\/xhtml/i.test(sitemap.contentType || "") ||
      /^\s*(?:<!doctype html|<html\b)/i.test(String(sitemap.body || "").slice(0, 2000)))
  );
}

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

    const facts = await page.evaluate(() => {
      const absolute = (value) => {
        try {
          return value ? new URL(value, document.baseURI || location.href).href : null;
        } catch {
          return value || null;
        }
      };
      const metaByName = (name) => document.querySelector(`meta[name="${name}" i]`)?.getAttribute("content") || null;
      const metaAllByName = (name) =>
        [...document.querySelectorAll(`meta[name="${name}" i]`)]
          .map((node) => (node.getAttribute("content") || "").trim())
          .filter(Boolean)
          .join(", ") || null;
      const metaByProperty = (property) =>
        document.querySelector(`meta[property="${property}" i]`)?.getAttribute("content") || null;
      const text = (node) => (node?.textContent || "").trim().replace(/\s+/g, " ");
      const shadowRoots = [];
      const collectShadowRoots = (root) => {
        for (const node of root.querySelectorAll("*")) {
          if (!node.shadowRoot || shadowRoots.length >= 500) continue;
          shadowRoots.push(node.shadowRoot);
          collectShadowRoots(node.shadowRoot);
        }
      };
      collectShadowRoots(document);
      const deepQueryAll = (selector) => [
        ...document.querySelectorAll(selector),
        ...shadowRoots.flatMap((root) => [...root.querySelectorAll(selector)])
      ];
      const headings = deepQueryAll("h1,h2,h3,h4,h5,h6").map((node) => ({
        level: node.tagName.toLowerCase(),
        text: text(node),
        ...(node.getClientRects().length && !node.closest("[hidden], [aria-hidden=true]") ? {} : { hidden: true }),
        ...(node.closest("footer, aside, nav, dialog, [role=contentinfo], [role=complementary], [role=dialog]")
          ? { chrome: true }
          : {})
      }));
      const links = deepQueryAll("a[href]")
        .map((node) => ({
          text: text(node),
          href: absolute(node.getAttribute("href")),
          rawHref: node.getAttribute("href"),
          rel: node.getAttribute("rel") || "",
          nav: Boolean(node.closest("nav, header, [role=navigation]")),
          position: node.closest("nav, [role=navigation]")
            ? "nav"
            : node.closest("header, [role=banner]")
              ? "header"
              : node.closest("footer, [role=contentinfo]")
                ? "footer"
                : node.closest("aside, [role=complementary]")
                  ? "sidebar"
                  : "content"
        }))
        .filter((link) => link.href && link.href.startsWith("http"));
      const images = deepQueryAll("img").map((node) => {
        const alt = node.getAttribute("alt");
        return {
          src: absolute(node.getAttribute("src")),
          alt: alt || "",
          hasAlt: node.hasAttribute("alt"),
          role: node.getAttribute("role") || "",
          ariaHidden: node.getAttribute("aria-hidden") === "true",
          width: node.getAttribute("width") || null,
          height: node.getAttribute("height") || null,
          loading: (node.getAttribute("loading") || "").toLowerCase(),
          fetchpriority: (node.getAttribute("fetchpriority") || "").toLowerCase(),
          responsive: node.hasAttribute("srcset") || Boolean(node.closest("picture")),
          naturalWidth: node.naturalWidth || 0,
          displayWidth: Math.round(node.getBoundingClientRect().width) || 0,
          top: Math.round(node.getBoundingClientRect().top + window.scrollY)
        };
      });
      const scripts = [...document.querySelectorAll("script[src]")].map((node) => ({
        src: absolute(node.getAttribute("src")),
        type: node.getAttribute("type") || "",
        async: node.hasAttribute("async"),
        defer: node.hasAttribute("defer")
      }));
      const stylesheets = [...document.querySelectorAll('link[rel~="stylesheet"][href]')].map((node) => ({
        href: absolute(node.getAttribute("href")),
        media: node.getAttribute("media") || ""
      }));
      const schemaTypesFor = (value) => {
        const types = [];
        const visit = (item) => {
          if (!item || typeof item !== "object") return;
          const type = item["@type"];
          if (Array.isArray(type)) types.push(...type.filter(Boolean));
          else if (type) types.push(type);
          for (const key of [
            "@graph",
            "itemListElement",
            "mainEntity",
            "hasPart",
            "review",
            "offers",
            "aggregateRating",
            "breadcrumb",
            "video"
          ]) {
            const child = item[key];
            if (Array.isArray(child)) child.forEach(visit);
            else visit(child);
          }
        };
        if (Array.isArray(value)) value.forEach(visit);
        else visit(value);
        return types;
      };
      const schemaResults = deepQueryAll('script[type="application/ld+json"]').map((node, index) => {
        try {
          const parsed = JSON.parse(node.textContent || "{}");
          const values = Array.isArray(parsed) ? parsed : [parsed];
          return {
            index: index + 1,
            types: schemaTypesFor(parsed),
            missingContext: values.some((item) => item && !item["@context"])
          };
        } catch {
          return {
            index: index + 1,
            types: ["invalid-json"],
            error: "JSON-LD could not be parsed."
          };
        }
      });
      const inHead = (node) => Boolean(node.closest("head"));
      const outsideSvg = (node) => !node.closest("svg");
      const canonicalNodes = [...document.querySelectorAll('link[rel~="canonical" i]')];
      const titleNodes = [...document.querySelectorAll("title")].filter(outsideSvg);
      const descriptionNodes = [...document.querySelectorAll('meta[name="description" i]')];
      const robotsNodes = [...document.querySelectorAll('meta[name="robots" i]')];
      const headTags = {
        canonicals: canonicalNodes.filter(inHead).map((node) => absolute(node.getAttribute("href"))),
        title: titleNodes.filter(inHead).length,
        description: descriptionNodes.filter(inHead).length,
        robots: robotsNodes.filter(inHead).length,
        inBody: [
          ...canonicalNodes.filter((node) => !inHead(node)).map(() => "canonical link"),
          ...robotsNodes.filter((node) => !inHead(node)).map(() => "robots meta"),
          ...descriptionNodes.filter((node) => !inHead(node)).map(() => "meta description"),
          ...titleNodes.filter((node) => !inHead(node)).map(() => "title")
        ]
      };
      const metaRefresh = document.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content") || "";
      const schemaJson = deepQueryAll('script[type="application/ld+json"]')
        .slice(0, 20)
        .map((node) => (node.textContent || "").slice(0, 50_000));
      const accessibleName = (node) =>
        (
          node.getAttribute("aria-label") ||
          (node.getAttribute("aria-labelledby") || "")
            .split(/\s+/)
            .map((id) => (id && document.getElementById(id) ? text(document.getElementById(id)) : ""))
            .join(" ") ||
          text(node) ||
          [...node.querySelectorAll("img[alt], svg title")]
            .map((item) => item.getAttribute("alt") || text(item))
            .join(" ") ||
          node.getAttribute("title") ||
          ""
        ).trim();
      const visible = (node) => {
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden" || node.closest("[hidden], [aria-hidden=true]"))
          return false;
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      };
      const describe = (node) => (node.outerHTML || "").replace(/\s+/g, " ").slice(0, 120);
      const labelledIds = new Set(
        [...document.querySelectorAll("label[for]")]
          .filter((label) => text(label))
          .map((label) => label.getAttribute("for"))
      );
      const controlLabel = (node) =>
        accessibleName(node) ||
        (node.id && labelledIds.has(node.id) ? "label" : "") ||
        (node.closest("label") ? text(node.closest("label")) : "") ||
        node.getAttribute("placeholder") ||
        "";
      const unlabeledControls = [
        ...document.querySelectorAll(
          "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea"
        )
      ]
        .filter(visible)
        .filter((node) => !controlLabel(node))
        .map(describe);
      const unnamedButtons = [
        ...document.querySelectorAll(
          'button, [role="button"], input[type=submit], input[type=button], input[type=reset]'
        )
      ]
        .filter(visible)
        .filter((node) => !accessibleName(node) && !(node.getAttribute("value") || "").trim())
        .map(describe);
      const unnamed = (selector) =>
        [...document.querySelectorAll(selector)]
          .filter(visible)
          .filter((node) => !accessibleName(node))
          .map(describe);
      const positiveTabindex = [...document.querySelectorAll("[tabindex]")]
        .filter((node) => Number(node.getAttribute("tabindex")) > 0)
        .map(describe);
      const viewportContent = (metaByName("viewport") || "").toLowerCase();
      const maxScale = Number((viewportContent.match(/maximum-scale\s*=\s*([\d.]+)/) || [])[1]);
      const zoomBlocked =
        /user-scalable\s*=\s*(no|0)\b/.test(viewportContent) || (Number.isFinite(maxScale) && maxScale < 2);
      const parseColor = (value) => {
        const match = String(value).match(/rgba?\(([^)]+)\)/);
        if (!match) return null;
        const parts = match[1]
          .split(/[\s,/]+/)
          .filter(Boolean)
          .map(Number);
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
      };
      const luminance = ({ r, g, b }) => {
        const channel = (value) => {
          const v = value / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const backgroundOf = (node) => {
        for (let current = node; current; current = current.parentElement) {
          const style = getComputedStyle(current);
          if (style.backgroundImage && style.backgroundImage !== "none") return null;
          const media =
            current !== node &&
            current.querySelector(
              ":scope > img, :scope > video, :scope > picture, :scope > canvas, :scope > * > img, :scope > * > video, :scope > * > picture"
            );
          if (media && !media.contains(node)) return null;
          const color = parseColor(style.backgroundColor);
          if (color && color.a === 1) return color;
          if (color && color.a > 0) return null;
        }
        return { r: 255, g: 255, b: 255, a: 1 };
      };
      const lowContrast = [];
      let contrastChecked = 0;
      for (const node of document.body ? document.body.querySelectorAll("*") : []) {
        if (contrastChecked >= 400 || lowContrast.length >= 20) break;
        const ownText = [...node.childNodes]
          .filter((child) => child.nodeType === 3)
          .map((child) => child.textContent)
          .join("")
          .trim();
        if (!ownText || !visible(node) || node.closest("svg, [disabled], [aria-disabled=true]")) continue;
        contrastChecked += 1;
        const style = getComputedStyle(node);
        if (Number(style.opacity) < 1) continue;
        const foreground = parseColor(style.color);
        const background = backgroundOf(node);
        if (!foreground || foreground.a !== 1 || !background) continue;
        const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
        const ratio = (light + 0.05) / (dark + 0.05);
        const size = parseFloat(style.fontSize) || 16;
        const bold = Number(style.fontWeight) >= 700;
        const needed = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
        if (ratio < needed) {
          lowContrast.push({ text: ownText.slice(0, 60), ratio: Math.round(ratio * 100) / 100, needed });
        }
      }
      const sample = (list) => ({ count: list.length, examples: list.slice(0, 5) });
      const targets = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, [role=button]")]
        .filter(visible)
        .map((node) => ({ node, box: node.getBoundingClientRect() }))
        .filter(({ box }) => box.width && box.height);
      const centre = ({ box }) => [box.left + box.width / 2, box.top + box.height / 2];
      const smallTargets = targets
        .filter((target) => target.box.width < 24 || target.box.height < 24)
        .filter((target) => {
          const [x, y] = centre(target);
          return targets.some((other) => {
            if (other === target) return false;
            const [ox, oy] = centre(other);
            return Math.hypot(ox - x, oy - y) < 24;
          });
        })
        .map(({ node }) => describe(node));
      let focusOutlineRemoved = false;
      for (const sheet of document.styleSheets) {
        let rules;
        try {
          rules = sheet.cssRules || [];
        } catch {
          continue;
        }
        for (const rule of rules)
          if (
            /:focus(?!-visible|-within)/.test(rule.selectorText || "") &&
            !/:not\(\s*:focus-visible\s*\)/.test(rule.selectorText || "") &&
            /^(none|0(px)?)$/.test(
              rule.style?.getPropertyValue?.("outline-style") || rule.style?.getPropertyValue?.("outline") || ""
            ) &&
            !rule.style.getPropertyValue("box-shadow")
          )
            focusOutlineRemoved = true;
      }
      const shortTag = (node) =>
        `<${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}${
          typeof node.className === "string" && node.className.trim()
            ? `.${node.className.trim().split(/\s+/).slice(0, 2).join(".")}`
            : ""
        }>`;
      const viewWidth = window.innerWidth;
      const viewHeight = window.innerHeight;
      const fixedBars = [];
      let barsChecked = 0;
      for (const node of document.body ? document.body.querySelectorAll("*") : []) {
        if (barsChecked >= 3000 || fixedBars.length >= 6) break;
        barsChecked += 1;
        const position = getComputedStyle(node).position;
        if (position !== "fixed" && position !== "sticky") continue;
        if (fixedBars.some((bar) => bar.contains(node)) || !visible(node)) continue;
        const box = node.getBoundingClientRect();
        if (box.width < viewWidth * 0.5 || box.height < 30 || box.height > viewHeight * 0.4) continue;
        if (/cookie|consent|gdpr/i.test(`${node.id} ${node.className} ${(node.textContent || "").slice(0, 400)}`))
          continue;
        fixedBars.push(node);
      }
      const focusObscured = [];
      if (fixedBars.length) {
        const [startX, startY] = [window.scrollX, window.scrollY];
        const focusables = [
          ...document.querySelectorAll(
            "a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])"
          )
        ].filter((node) => !fixedBars.some((bar) => bar.contains(node)) && visible(node));
        const hiddenBehind = (node) => {
          const box = node.getBoundingClientRect();
          const points = [
            [box.left + 1, box.top + 1],
            [box.right - 1, box.top + 1],
            [box.left + 1, box.bottom - 1],
            [box.right - 1, box.bottom - 1],
            [box.left + box.width / 2, box.top + box.height / 2]
          ].filter(([x, y]) => x >= 0 && y >= 0 && x < viewWidth && y < viewHeight);
          let cover = null;
          for (const [x, y] of points) {
            const hit = document.elementFromPoint(x, y);
            const bar = hit && fixedBars.find((item) => item.contains(hit));
            if (!bar) return null;
            cover = bar;
          }
          return cover;
        };
        const step = Math.max(1, Math.floor(focusables.length / 12));
        for (let index = 0; index < focusables.length && focusObscured.length < 5; index += step) {
          const node = focusables[index];
          for (const block of ["start", "end"]) {
            node.scrollIntoView({ block, inline: "nearest", behavior: "instant" });
            const bar = hiddenBehind(node);
            if (bar) {
              focusObscured.push(`${describe(node).slice(0, 80)} hides behind ${shortTag(bar)}`);
              break;
            }
          }
        }
        window.scrollTo(startX, startY);
      }
      const pasteBlocked = [];
      for (const field of document.querySelectorAll(
        "input[type=password], input[autocomplete~='one-time-code'], input[autocomplete~='username'], input[type=email], input[name*=user i]"
      )) {
        if (pasteBlocked.length >= 5) break;
        const signIn =
          field.type === "password" ||
          /one-time-code/.test(field.getAttribute("autocomplete") || "") ||
          Boolean(field.form?.querySelector("input[type=password]"));
        if (!signIn || !visible(field)) continue;
        let blocked = /return\s+false|preventDefault/.test(field.getAttribute("onpaste") || "");
        if (!blocked) {
          try {
            const paste = new window.ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new window.DataTransfer()
            });
            field.dispatchEvent(paste);
            blocked = paste.defaultPrevented;
          } catch {
            blocked = false;
          }
        }
        if (blocked) pasteBlocked.push(describe(field));
      }
      const dragLists = new Set();
      for (const node of document.querySelectorAll(
        "[draggable=true], .ui-sortable > *, .ui-draggable, [data-rbd-draggable-id], [aria-roledescription*=sortable i], [data-swapy-item], [data-sortable-id]"
      )) {
        if (dragLists.size >= 20) break;
        if (["A", "IMG"].includes(node.tagName) || !visible(node) || !node.parentElement) continue;
        dragLists.add(node.parentElement);
      }
      const dragOnly = [...dragLists]
        .filter((list) => {
          const parent = list.parentElement;
          const area =
            parent &&
            parent !== document.body &&
            parent.querySelectorAll("*").length <= list.querySelectorAll("*").length + 20
              ? parent
              : list;
          return ![...area.querySelectorAll("button, select, input:not([type=hidden]), [role=button]")].some(
            (control) =>
              visible(control) &&
              !control.matches(
                "[draggable=true], [data-rbd-drag-handle-draggable-id], [aria-roledescription*=draggable i], .handle, .drag-handle"
              )
          );
        })
        .map(shortTag);
      const accessibility = {
        unlabeledControls: sample(unlabeledControls),
        unnamedButtons: sample(unnamedButtons),
        unnamedLinks: sample(unnamed("a[href]")),
        emptyHeadings: sample(unnamed("h1,h2,h3,h4,h5,h6")),
        untitledFrames: sample(unnamed("iframe")),
        positiveTabindex: sample(positiveTabindex),
        lowContrast: sample(lowContrast),
        zoomBlocked,
        contrastChecked,
        smallTargets: sample(smallTargets),
        focusObscured: sample(focusObscured),
        pasteBlocked: sample(pasteBlocked),
        dragOnly: sample(dragOnly),
        noMainLandmark: !document.querySelector("main, [role=main]"),
        focusOutlineRemoved,
        statementLink: [...document.querySelectorAll("a[href]")].some((node) =>
          /accessibility|accesibilidad|barrierefreiheit|accessibilit[ée]/i.test(
            `${node.textContent} ${node.getAttribute("href")}`
          )
        )
      };
      const shadowText = shadowRoots
        .flatMap((root) => [...root.children])
        .filter((node) => !/^(?:SLOT|STYLE|SCRIPT|TEMPLATE)$/.test(node.tagName))
        .map((node) => (typeof node.innerText === "string" ? node.innerText : text(node)))
        .join(" ");
      const bodyLines = `${
        typeof document.body?.innerText === "string" ? document.body.innerText : text(document.body)
      } ${shadowText}`
        .trim()
        .split(/\s*\n\s*/)
        .map((line) => line.replace(/\s+/g, " "))
        .filter(Boolean);
      const bodyText = bodyLines.join(" ");
      const leadText =
        [...(document.querySelector("main, article, [role=main]") || document.body).querySelectorAll("p")]
          .filter((node) => !node.closest("nav, header, footer, aside, [role=navigation]"))
          .map(text)
          .find((value) => value.split(" ").length >= 8) || "";
      const origin = location.origin;
      const number = (value) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
      };
      const navigation = performance.getEntriesByType("navigation")[0] || null;
      const navigationTiming = navigation
        ? {
            startTimeMs: number(navigation.startTime),
            responseStartMs: number(navigation.responseStart),
            responseEndMs: number(navigation.responseEnd),
            domInteractiveMs: number(navigation.domInteractive),
            domContentLoadedMs: number(navigation.domContentLoadedEventEnd),
            loadEventMs: number(navigation.loadEventEnd),
            durationMs: number(navigation.duration),
            transferSize: number(navigation.transferSize),
            encodedBodySize: number(navigation.encodedBodySize),
            decodedBodySize: number(navigation.decodedBodySize),
            protocol: navigation.nextHopProtocol || ""
          }
        : {};
      const allResourceTimings = performance
        .getEntriesByType("resource")
        .map((entry) => ({
          name: entry.name,
          initiatorType: entry.initiatorType || "",
          startTime: number(entry.startTime),
          responseStart: number(entry.responseStart),
          responseEnd: number(entry.responseEnd),
          duration: number(entry.duration),
          transferSize: number(entry.transferSize),
          encodedBodySize: number(entry.encodedBodySize),
          decodedBodySize: number(entry.decodedBodySize),
          renderBlockingStatus: entry.renderBlockingStatus || "",
          nextHopProtocol: entry.nextHopProtocol || ""
        }))
        .sort((a, b) => a.startTime - b.startTime || b.duration - a.duration);
      const resourceTimings = allResourceTimings.slice(0, 150);

      return {
        source: "rendered-dom",
        finalUrl: location.href,
        title: document.title || "",
        description: metaByName("description"),
        generator: metaByName("generator"),
        robots: metaAllByName("robots"),
        googlebotRobots: metaAllByName("googlebot"),
        canonical: absolute(document.querySelector('link[rel="canonical"]')?.getAttribute("href")),
        lang: document.documentElement.getAttribute("lang") || null,
        viewport: metaByName("viewport"),
        charset: document.characterSet || null,
        doctype: document.doctype ? document.doctype.name : null,
        hreflangs: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((node) => ({
          hreflang: node.getAttribute("hreflang"),
          href: absolute(node.getAttribute("href")),
          rawHref: node.getAttribute("href")
        })),
        h1s: headings.filter((heading) => heading.level === "h1").map((h) => h.text),
        headings,
        links,
        phoneHrefs: [
          ...new Set(
            [...document.querySelectorAll("a[href]")]
              .map((node) => node.getAttribute("href") || "")
              .filter((href) => /^tel:/i.test(href))
              .map((href) => href.slice(4, 44))
          )
        ].slice(0, 10),
        internalLinks: links.filter((link) => new URL(link.href).origin === origin),
        externalLinks: links.filter((link) => new URL(link.href).origin !== origin),
        images,
        imagesMissingAlt: images.filter((image) => !image.hasAlt),
        scripts,
        stylesheets,
        openGraph: {
          title: metaByProperty("og:title"),
          siteName: metaByProperty("og:site_name"),
          description: metaByProperty("og:description"),
          image: absolute(metaByProperty("og:image")),
          url: absolute(metaByProperty("og:url")),
          type: metaByProperty("og:type")
        },
        twitter: {
          card: metaByName("twitter:card"),
          title: metaByName("twitter:title"),
          description: metaByName("twitter:description"),
          image: absolute(metaByName("twitter:image"))
        },
        favicon: absolute(document.querySelector('link[rel~="icon"]')?.getAttribute("href")),
        appleTouchIcon: absolute(document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")),
        schemaTypes: schemaResults.flatMap((item) => item.types || []),
        schemaErrors: schemaResults
          .filter((item) => item.error || item.missingContext)
          .map((item) => item.error || `JSON-LD block ${item.index} is missing @context.`),
        headTags,
        metaRefresh,
        schemaJson,
        accessibility,
        navigationTiming,
        resourceTimings,
        resourceTimingsTotal: allResourceTimings.length,
        wordCount: (() => {
          if (!bodyText) return 0;
          if (
            /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(
              bodyText
            ) &&
            typeof Intl.Segmenter === "function"
          ) {
            let count = 0;
            for (const segment of new Intl.Segmenter(undefined, { granularity: "word" }).segment(bodyText))
              if (segment.isWordLike) count += 1;
            return count;
          }
          return bodyText.split(/\s+/).filter(Boolean).length;
        })(),
        bodyText: bodyText.slice(0, 6000),
        bodySample: bodyText.slice(0, 280),
        leadText: leadText.slice(0, 600),
        tableCount: document.querySelectorAll("table").length,
        buyingMarkup:
          /^\/(?:index\.html?|home|[a-z]{2}(?:-[a-z]{2})?)?\/?$|\/(?:pricing|plans|prices|price|plans-and-pricing|plans-pricing|pricing-plans|tarifs|preise|precios|prezzi|prijzen)(?:\.html?)?\/?$/i.test(
            location.pathname
          )
            ? document.documentElement.outerHTML.slice(0, 1500000)
            : "",
        firstScreen: (() => {
          const fold = window.innerHeight || 800;
          const shown = (node) => {
            const box = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
          };
          const above = (node) => node.getBoundingClientRect().top + window.scrollY < fold;
          const chrome =
            'nav, footer, [role="navigation"], [class*="cookie" i], [id*="cookie" i], [class*="consent" i]';
          const label = (node) => (node.textContent || node.value || "").trim().replace(/\s+/g, " ");
          const ctas = [
            ...document.querySelectorAll(
              'button, input[type="submit"], a[role="button"], a[class*="btn" i], a[class*="button" i], a[class*="cta" i]'
            )
          ].filter(
            (node) =>
              shown(node) && above(node) && label(node) && !node.closest(chrome) && !node.closest("form[role=search]")
          );
          const h1 = document.querySelector("h1");
          const fieldsOf = (form) =>
            [...form.elements].filter(
              (field) =>
                /^(INPUT|SELECT|TEXTAREA)$/.test(field.tagName) &&
                !/^(hidden|submit|button|image|reset)$/i.test(field.type || "") &&
                shown(field)
            ).length;
          return {
            fold,
            ctas: ctas.slice(0, 3).map((node) => label(node).slice(0, 60)),
            h1Above: Boolean(h1 && shown(h1) && above(h1)),
            leadAbove: [...document.querySelectorAll("p")].some(
              (node) => shown(node) && above(node) && !node.closest(chrome) && label(node).split(" ").length >= 8
            ),
            forms: [...document.forms]
              .filter((form) => form.getAttribute("role") !== "search" && !form.querySelector('input[type="search"]'))
              .filter((form) => !form.hasAttribute("toolname"))
              .slice(0, 10)
              .map((form) => ({ fields: fieldsOf(form), action: (form.getAttribute("action") || "").slice(0, 120) }))
              .filter((form) => form.fields > 0),
            proof:
              Boolean(
                document.querySelector(
                  '[class*="testimonial" i], [id*="testimonial" i], [class*="logos" i], [class*="customers" i], [class*="trusted" i], [class*="clients" i], [class*="review" i] blockquote'
                )
              ) ||
              /\b(trusted by|loved by|what (our )?(customers|clients) say|testimonials?)\b/i.test(
                bodyText.slice(0, 20000)
              )
          };
        })(),
        domHygiene: (() => {
          const counts = new Map();
          for (const node of document.querySelectorAll("[id]")) counts.set(node.id, (counts.get(node.id) || 0) + 1);
          const referenced = new Set();
          for (const node of document.querySelectorAll(
            "label[for], [aria-labelledby], [aria-describedby], [aria-controls]"
          ))
            for (const value of [
              node.getAttribute("for"),
              node.getAttribute("aria-labelledby"),
              node.getAttribute("aria-describedby"),
              node.getAttribute("aria-controls")
            ])
              for (const id of String(value || "").split(/\s+/)) if (id) referenced.add(id);
          return {
            domNodes: document.getElementsByTagName("*").length,
            duplicateIds: [...referenced].filter((id) => (counts.get(id) || 0) > 1).slice(0, 5),
            autoplaySound: [...document.querySelectorAll("video[autoplay], audio[autoplay]")].filter(
              (node) => !node.muted && !node.hasAttribute("muted")
            ).length,
            overlays: (() => {
              const width = window.innerWidth || 0;
              const height = window.innerHeight || 0;
              if (!width || !height) return [];
              const seen = new Set();
              const found = [];
              for (const [x, y] of [
                [0.5, 0.5],
                [0.25, 0.3],
                [0.75, 0.3],
                [0.25, 0.75],
                [0.75, 0.75],
                [0.5, 0.92]
              ]) {
                let node = document.elementFromPoint(width * x, height * y);
                while (node && node !== document.body && node !== document.documentElement) {
                  const style = getComputedStyle(node);
                  if (style.position === "fixed" || style.position === "sticky") {
                    if (!seen.has(node)) {
                      seen.add(node);
                      const box = node.getBoundingClientRect();
                      const area =
                        Math.max(0, Math.min(box.right, width) - Math.max(box.left, 0)) *
                        Math.max(0, Math.min(box.bottom, height) - Math.max(box.top, 0));
                      if (style.visibility !== "hidden" && Number(style.opacity) > 0.1)
                        found.push({
                          cover: Math.round((100 * area) / (width * height)),
                          text: (node.innerText || "").replace(/\s+/g, " ").trim().slice(0, 160),
                          label: `${node.id || ""} ${String(node.className || "")}`.trim().slice(0, 80)
                        });
                    }
                    break;
                  }
                  node = node.parentElement;
                }
              }
              return found.filter((item) => item.cover >= 15).slice(0, 4);
            })(),
            adDensity: (() => {
              const width = window.innerWidth || 0;
              const height = window.innerHeight || 0;
              const slots = [
                ...document.querySelectorAll(
                  'ins.adsbygoogle, [id^="div-gpt-ad"], [data-ad-slot], [data-ad-unit], [data-google-query-id], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"], iframe[src*="amazon-adsystem.com"], iframe[src*="adnxs.com"], iframe[src*="criteo"], iframe[src*="taboola.com"], iframe[src*="outbrain.com"], iframe[id^="google_ads_iframe"]'
                )
              ].filter(
                (node, index, all) => !all.some((other, at) => at !== index && other !== node && other.contains(node))
              );
              const visible = slots
                .map((node) => node.getBoundingClientRect())
                .filter((box) => box.width >= 50 && box.height >= 30);
              if (!visible.length) return null;
              const main = document.querySelector("main, article, [role='main']");
              const mainBox = main?.getBoundingClientRect();
              const inMain = mainBox
                ? visible.filter((box) => box.bottom > mainBox.top && box.top < mainBox.bottom).length
                : 0;
              const foldArea = visible.reduce(
                (sum, box) =>
                  sum +
                  Math.max(0, Math.min(box.right, width) - Math.max(box.left, 0)) *
                    Math.max(0, Math.min(box.bottom, height) - Math.max(box.top, 0)),
                0
              );
              const mainWords = String(main?.innerText || "")
                .split(/\s+/)
                .filter(Boolean).length;
              return {
                slots: visible.length,
                inMain,
                mainWords,
                aboveFoldShare: width && height ? Math.min(100, Math.round((100 * foldArea) / (width * height))) : 0
              };
            })()
          };
        })(),
        ads: (() => {
          const AD_HINT =
            /AW-\d|gtag\(|fbq\(|uetq|ttq\.|lintrk|_linkedin|pintrk|twq\(|rdt\(|['"]consent['"]|google_tag|dataLayer/;
          const inline = [...document.querySelectorAll("script:not([src])")]
            .map((node) => node.textContent || "")
            .filter((source) => AD_HINT.test(source))
            .join("\n")
            .slice(0, 200_000);
          const inlinePixels = [
            ["Meta Pixel", /fbq\(\s*['"]init['"]/],
            ["Microsoft Advertising UET", /uetq|bat\.bing\.com/],
            ["TikTok Pixel", /ttq\.load\(/],
            ["LinkedIn Insight Tag", /_linkedin_partner_id|lintrk\(/],
            ["Pinterest Tag", /pintrk\(\s*['"]load['"]/],
            ["X (Twitter) Pixel", /twq\(\s*['"](config|init)['"]/],
            ["Reddit Pixel", /rdt\(\s*['"]init['"]/]
          ]
            .filter(([, pattern]) => pattern.test(inline))
            .map(([name]) => name);
          let consentCommands = 0;
          let consentV2Live = false;
          try {
            for (const entry of Array.from(window.dataLayer || []))
              if (entry && entry[0] === "consent") {
                consentCommands += 1;
                if (entry[2] && typeof entry[2] === "object" && "ad_user_data" in entry[2]) consentV2Live = true;
              }
          } catch {
            consentCommands = 0;
          }
          const consentState = (() => {
            try {
              return Boolean(Object.keys(window.google_tag_data?.ics?.entries || {}).length);
            } catch {
              return false;
            }
          })();
          const cta =
            /\b(buy|book|order|get started|start (free|now|trial)|sign ?up|subscribe|contact|get (a )?(quote|demo|started)|request|schedule|call (us|now)|add to (cart|bag|basket)|checkout|enquire|inquire|apply|try (it|free|now)|download|join|register|shop now)\b/i;
          const controls = [
            ...document.querySelectorAll('button, input[type="submit"], a[href], [role="button"]')
          ].filter((node) =>
            cta.test(text(node) || node.getAttribute("value") || node.getAttribute("aria-label") || "")
          );
          return {
            googleAdsIds: [...new Set(inline.match(/\bAW-\d{6,12}\b/g) || [])].slice(0, 5),
            conversionEvents: (inline.match(/AW-\d{6,12}\/[\w-]{6,}/g) || []).length,
            consentDefault: /['"]consent['"]\s*,\s*['"]default['"]/.test(inline),
            consentV2: consentV2Live || /ad_user_data|ad_personalization/.test(inline),
            inlinePixels,
            consentCommands,
            consentState,
            globals: ["fbq", "uetq", "ttq", "lintrk", "pintrk", "twq", "rdt"].filter(
              (name) => typeof window[name] !== "undefined"
            ),
            forms: [...document.querySelectorAll("form")].filter((form) =>
              form.querySelector('input:not([type="hidden"]):not([type="search"]), textarea, select')
            ).length,
            phoneLinks: document.querySelectorAll('a[href^="tel:"]').length,
            emailLinks: document.querySelectorAll('a[href^="mailto:"]').length,
            ctaCount: controls.length,
            ctaSample: controls
              .slice(0, 3)
              .map((node) => (text(node) || node.getAttribute("value") || "").slice(0, 60)),
            adRequests: allResourceTimings
              .map((entry) => entry.name)
              .filter((name) =>
                /googleadservices\.com|google\.com\/pagead|doubleclick\.net\/pagead|facebook\.com\/tr|bat\.bing\.com\/action|px\.ads\.linkedin\.com|analytics\.tiktok\.com\/api|ct\.pinterest\.com|alb\.reddit\.com|analytics\.twitter\.com|t\.co\/i\/adsct/.test(
                  name
                )
              )
              .map((name) => name.slice(0, 160))
              .slice(0, 12)
          };
        })(),
        libraries: (() => {
          const found = [];
          const add = (name, version) => typeof version === "string" && version && found.push({ name, version });
          try {
            const $ = window.jQuery;
            add("jQuery", $?.fn?.jquery);
            add("jQuery UI", $?.ui?.version);
            add("Bootstrap", window.bootstrap?.Tooltip?.VERSION || $?.fn?.tooltip?.Constructor?.VERSION);
            add("AngularJS", window.angular?.version?.full);
            const _ = window._;
            if (_?.VERSION) add(typeof _.cloneDeep === "function" ? "Lodash" : "Underscore", _.VERSION);
            add("Moment.js", window.moment?.version);
          } catch {
            return found;
          }
          return found;
        })(),
        viewportHeight: window.innerHeight || 0,
        fontsWithoutDisplay: (() => {
          const families = new Set();
          for (const sheet of document.styleSheets) {
            let rules;
            try {
              rules = sheet.cssRules || [];
            } catch {
              continue;
            }
            for (const rule of rules) {
              const display = rule.style?.getPropertyValue?.("font-display") || "";
              if (rule.constructor?.name === "CSSFontFaceRule" && (!display || display === "auto"))
                families.add(rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim());
            }
          }
          return [...families].slice(0, 10);
        })(),
        videoEmbeds: [...document.querySelectorAll("iframe[src]")]
          .map((node) => absolute(node.getAttribute("src")))
          .filter(Boolean)
          .slice(0, 20),
        backgroundImages: (() => {
          const imgSources = new Set(
            [...document.images].flatMap((node) => [node.currentSrc, node.src].filter(Boolean).map(absolute))
          );
          const found = [];
          const fold = (window.innerHeight || 800) * 1.5;
          for (const node of document.body ? document.body.querySelectorAll("*") : []) {
            if (found.length >= 5) break;
            const rect = node.getBoundingClientRect();
            if (rect.width * rect.height < 120_000 || rect.top > fold || rect.bottom < 0) continue;
            const url = getComputedStyle(node).backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
            if (!url || /^data:/i.test(url) || /\.svg(?:$|\?)/i.test(url)) continue;
            const full = absolute(url);
            if (!full || imgSources.has(full) || found.some((item) => item.url === full)) continue;
            const covered = [...node.querySelectorAll("img, picture, video")].some((child) => {
              const box = child.getBoundingClientRect();
              return box.width * box.height >= rect.width * rect.height * 0.5;
            });
            if (!covered) found.push({ url: full, width: Math.round(rect.width), height: Math.round(rect.height) });
          }
          return found;
        })()
      };
    });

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
  await page
    .evaluate(
      ({ quietMs, maxMs }) =>
        new Promise((resolve) => {
          let quiet;
          const done = () => {
            observer.disconnect();
            clearTimeout(quiet);
            clearTimeout(cap);
            resolve(true);
          };
          const observer = new window.MutationObserver(() => {
            clearTimeout(quiet);
            quiet = setTimeout(done, quietMs);
          });
          observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
          quiet = setTimeout(done, quietMs);
          const cap = setTimeout(done, maxMs);
        }),
      { quietMs: 150, maxMs: 1500 }
    )
    .catch(() => false);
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

const REGION_TAGS = { nav: "nav", header: "header", footer: "footer", aside: "sidebar" };

function linkRegions(markup = "") {
  return [...markup.matchAll(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    position: REGION_TAGS[match[1].toLowerCase()]
  }));
}

export function extractStaticFacts(html, url, fetchResult = {}) {
  const page = new URL(url);
  const head = html.match(/<head[\s\S]*?<\/head>/i)?.[0] || "";
  const staticMarkup = stripRawTextBlocks(html, ["script", "style"]);
  const baseTag = baseTagFacts(staticMarkup, page.href);
  const base = new URL(baseTag.href);
  const withoutScripts = stripRawTextBlocks(html);
  const body = withoutScripts.match(/<body[\s\S]*?<\/body>/i)?.[0] || withoutScripts;
  const bodyText = blockText(body);
  const contentMarkup = (body.match(/<main\b[\s\S]*?<\/main>/i)?.[0] || body).replace(
    /<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi,
    ""
  );
  const leadText =
    [...contentMarkup.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => decodeEntities(stripTags(match[1])).replace(/\s+/g, " ").trim())
      .find((value) => value.split(" ").length >= 8) || "";
  const regions = linkRegions(staticMarkup);
  const links = [...staticMarkup.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)]
    .filter((match) => attr(match[1], "href"))
    .map((match) => ({
      href: absolute(attr(match[1], "href"), base.href),
      rawHref: attr(match[1], "href"),
      text: decodeEntities(stripTags(match[2])).replace(/\s+/g, " ").trim(),
      rel: attr(match[1], "rel") || "",
      position: regions.find((region) => match.index >= region.start && match.index < region.end)?.position || "content"
    }))
    .filter((link) => link.href?.startsWith("http"));
  const images = [...staticMarkup.matchAll(/<img\b[^>]*>/gi)].map((match) => {
    const alt = attr(match[0], "alt");
    return {
      src: absolute(attr(match[0], "src"), base.href),
      alt: alt || "",
      hasAlt: hasAttr(match[0], "alt"),
      role: attr(match[0], "role") || "",
      ariaHidden: attr(match[0], "aria-hidden") === "true",
      width: attr(match[0], "width") || null,
      height: attr(match[0], "height") || null,
      loading: (attr(match[0], "loading") || "").toLowerCase(),
      fetchpriority: (attr(match[0], "fetchpriority") || "").toLowerCase()
    };
  });
  const scripts = tagsNamed(html, "script")
    .filter((tag) => attr(tag, "src"))
    .map((tag) => ({
      src: absolute(attr(tag, "src"), base.href),
      type: attr(tag, "type") || "",
      async: hasAttr(tag, "async"),
      defer: hasAttr(tag, "defer")
    }));
  const stylesheets = tagsNamed(html, "link")
    .filter((tag) => relTokens(tag).includes("stylesheet") && attr(tag, "href"))
    .map((tag) => ({
      href: absolute(attr(tag, "href"), base.href),
      media: attr(tag, "media") || ""
    }));
  const schemaTypesFor = (value) => {
    const types = [];
    const visit = (item) => {
      if (!item || typeof item !== "object") return;
      const type = item["@type"];
      if (Array.isArray(type)) types.push(...type.filter(Boolean));
      else if (type) types.push(type);
      for (const key of [
        "@graph",
        "itemListElement",
        "mainEntity",
        "hasPart",
        "review",
        "offers",
        "aggregateRating",
        "breadcrumb",
        "video"
      ]) {
        const child = item[key];
        if (Array.isArray(child)) child.forEach(visit);
        else visit(child);
      }
    };
    if (Array.isArray(value)) value.forEach(visit);
    else visit(value);
    return types;
  };
  const headings = [];
  for (const match of staticMarkup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    headings.push({
      level: match[1].toLowerCase(),
      text: decodeEntities(stripTags(match[2])).replace(/\s+/g, " ").trim()
    });
  }
  const schemaResults = jsonLdBlocks(html).map((block, index) => {
    try {
      const parsed = JSON.parse(block || "{}");
      const values = Array.isArray(parsed) ? parsed : [parsed];
      return {
        index: index + 1,
        types: schemaTypesFor(parsed),
        missingContext: values.some((item) => item && !item["@context"])
      };
    } catch {
      return {
        index: index + 1,
        types: ["invalid-json"],
        error: "JSON-LD could not be parsed."
      };
    }
  });

  const afterHead = staticMarkup.slice(staticMarkup.search(/<\/head>/i) + 1 || 0);
  const bodyMarkup = /<\/head>/i.test(staticMarkup) ? afterHead : "";
  const tagsIn = (markup, pattern) => [...markup.matchAll(pattern)].map((match) => match[0]);
  const canonicalPattern = /<link\b(?=[^>]*rel=["']?[^"'>]*\bcanonical\b)[^>]*>/gi;
  const descriptionPattern = /<meta\b(?=[^>]*name=["']?description\b)[^>]*>/gi;
  const robotsPattern = /<meta\b(?=[^>]*name=["']?robots\b)[^>]*>/gi;
  const headTags = {
    canonicals: tagsIn(head, canonicalPattern).map((tag) => absolute(attr(tag, "href"), base.href)),
    title: tagsIn(head, /<title\b/gi).length,
    description: tagsIn(head, descriptionPattern).length,
    robots: tagsIn(head, robotsPattern).length,
    inBody: [
      ...tagsIn(bodyMarkup, canonicalPattern).map(() => "canonical link"),
      ...tagsIn(bodyMarkup, robotsPattern).map(() => "robots meta"),
      ...tagsIn(bodyMarkup, descriptionPattern).map(() => "meta description")
    ]
  };
  const schemaJson = jsonLdBlocks(html)
    .slice(0, 20)
    .map((block) => (block || "").slice(0, 50_000));

  return {
    source: "static-html",
    finalUrl: url,
    status: fetchResult.status || null,
    title: decodeEntities(stripTags(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "")),
    description: meta(head, "name", "description"),
    generator: meta(head, "name", "generator"),
    robots: metaAll(head, "name", "robots"),
    aiManipulation: aiManipulationFacts(html, url),
    botRobots: {
      googlebot: metaAll(head, "name", "googlebot"),
      "googlebot-news": metaAll(head, "name", "googlebot-news"),
      bingbot: metaAll(head, "name", "bingbot")
    },
    canonical: absolute(linkRel(head, "canonical"), base.href),
    lang: attr(tagsNamed(html, "html")[0], "lang"),
    viewport: meta(head, "name", "viewport"),
    charset:
      html.match(/<meta\b[^>]*charset=["']?([^"'\s/>]+)/i)?.[1] ||
      (meta(head, "http-equiv", "content-type") || "").match(/charset=([^;]+)/i)?.[1] ||
      null,
    doctype: html.trimStart().toLowerCase().startsWith("<!doctype html") ? "html" : null,
    hreflangs: tagsNamed(head, "link")
      .filter((tag) => relTokens(tag).includes("alternate") && attr(tag, "hreflang") && attr(tag, "href"))
      .map((tag) => ({
        hreflang: attr(tag, "hreflang"),
        href: absolute(attr(tag, "href"), base.href),
        rawHref: attr(tag, "href")
      })),
    h1s: headings.filter((heading) => heading.level === "h1").map((h) => h.text),
    headings,
    links,
    phoneHrefs: [
      ...new Set(
        tagsNamed(staticMarkup, "a")
          .map((tag) => String(attr(tag, "href") || "").match(/^tel:(.{1,40})$/i)?.[1])
          .filter(Boolean)
      )
    ].slice(0, 10),
    internalLinks: links.filter((link) => new URL(link.href).origin === page.origin),
    externalLinks: links.filter((link) => new URL(link.href).origin !== page.origin),
    images,
    imagesMissingAlt: images.filter((image) => !image.hasAlt),
    scripts,
    stylesheets,
    openGraph: {
      title: meta(head, "property", "og:title"),
      siteName: meta(head, "property", "og:site_name"),
      description: meta(head, "property", "og:description"),
      image: absolute(meta(head, "property", "og:image"), base.href),
      url: absolute(meta(head, "property", "og:url"), base.href),
      type: meta(head, "property", "og:type")
    },
    twitter: {
      card: meta(head, "name", "twitter:card"),
      title: meta(head, "name", "twitter:title"),
      description: meta(head, "name", "twitter:description"),
      image: absolute(meta(head, "name", "twitter:image"), base.href)
    },
    favicon: absolute(linkRel(head, "icon"), base.href),
    appleTouchIcon: absolute(linkRel(head, "apple-touch-icon"), base.href),
    headTags,
    metaRefresh: meta(head, "http-equiv", "refresh") || "",
    schemaJson,
    inlineSchemaJson: inlineSchemaJson(html),
    schemaTypes: schemaResults.flatMap((item) => item.types || []),
    schemaErrors: schemaResults
      .filter((item) => item.error || item.missingContext)
      .map((item) => item.error || `JSON-LD block ${item.index} is missing @context.`),
    wordCount: countWords(bodyText),
    bodyText: bodyText.slice(0, 6000),
    bodySample: bodyText.slice(0, 280),
    leadText: leadText.slice(0, 600),
    tableCount: (staticMarkup.match(/<table\b/gi) || []).length,
    framework: detectFramework(html),
    hygiene: htmlHygiene(html, staticMarkup, page.href, bodyText),
    ...(baseTag.count ? { baseTag } : {}),
    agent: {
      htmlTokens: estimateTokens(html),
      markdownTokens: estimateTokens(htmlToMarkdown(html, base.href)),
      tools: agentToolFacts(html),
      declaredTools: webmcpPageTools(html),
      head: agentHeadLinks(head, base.href),
      jobs: agentFormFacts(html)
    },
    qualityFacts: {
      sentences: qualityTextFacts(
        decodeEntities(
          stripTags(contentMarkup.replace(/<\/(p|li|h[1-6]|div|td|th|tr|dd|dt|blockquote)>|<br\s*\/?>/gi, "\n"))
        )
      ),
      ogImageWidth: Number(meta(head, "property", "og:image:width")) || 0,
      signals: staticContentSignals(contentMarkup, body.replace(/<(header|footer)\b[\s\S]*?<\/\1>/gi, ""))
    },
    videoEmbeds: [...staticMarkup.matchAll(/<iframe\b[^>]*>/gi)]
      .map((match) => absolute(attr(match[0], "src"), base.href))
      .filter(Boolean)
      .slice(0, 20),
    videoSources: videoSourcesFromMarkup(staticMarkup, base.href),
    pinterest: pinterestFacts(html, head)
  };
}

/** @param {any[]} pages @param {string} startUrl @returns {(url: string, title: string) => { url: string, homeTitle: string, sharedTitle: boolean }} the site facts an H1 suggestion needs to tell the page topic from the site name */
export function siteHeadingContext(pages = [], startUrl = "") {
  const counts = new Map();
  let homeTitle = "";
  for (const page of pages) {
    const title = String(page?.rendered?.title || page?.title || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    counts.set(title, (counts.get(title) || 0) + 1);
    try {
      if (!homeTitle && new URL(page.url).pathname === "/") homeTitle = title;
    } catch {
      continue;
    }
  }
  if (!homeTitle && startUrl) {
    const start = pages.find((page) => page?.url === startUrl);
    homeTitle = String(start?.rendered?.title || start?.title || "").trim();
  }
  return (url, title) => {
    const key = String(title || "")
      .replace(/\s+/g, " ")
      .trim();
    return { url, homeTitle, sharedTitle: Boolean(key) && (counts.get(key) || 0) > 1 };
  };
}

function buildFindings({
  pages,
  startUrl,
  robots,
  sitemap,
  performance,
  declaredImages,
  pagePerformance,
  notFoundProbe,
  notFoundProbeUrl,
  currentYear,
  now = Date.now(),
  siteHome = null
}) {
  const findings = [];
  let activePage = null;
  const add = (finding) => {
    const pageFields = activePage
      ? {
          pageUrl: activePage.url,
          finalUrl: activePage.finalUrl || activePage.rendered?.finalUrl || activePage.url,
          pageLabel: pathLabel(activePage.url, startUrl)
        }
      : {};
    findings.push({
      id: `${finding.type}-${findings.length + 1}`,
      confidence: finding.confidence || "verified",
      ...pageFields,
      ...finding
    });
  };

  const plainRequestsBlocked = pages.some((page) => page.rawUnavailable);
  const refusedByBotWall = (check) => plainRequestsBlocked && (!check.status || [401, 403].includes(check.status));
  const externalChecks = pages.flatMap((page) => (page.linkChecks || []).filter((check) => check.kind === "external"));
  const externalNoAnswer = externalChecks.filter((check) => !check.status).length;
  const externalUnreachable =
    externalNoAnswer >= EXTERNAL_UNREACHABLE_MIN &&
    externalNoAnswer >= externalChecks.length * EXTERNAL_UNREACHABLE_SHARE;
  const crawledOk = new Set(
    pages
      .filter((page) => Number(page.status) >= 200 && Number(page.status) < 300)
      .flatMap((page) => [page.url, page.finalUrl, page.rendered?.finalUrl].filter(Boolean).map(crawlKey))
  );
  const challenged = pages.flatMap((page) =>
    (page.linkChecks || []).filter((check) => check.kind === "internal" && isChallenged(check))
  );
  const isBrokenInternal = (check) =>
    check.kind === "internal" &&
    isBrokenResource(check) &&
    !refusedByBotWall(check) &&
    !isChallenged(check) &&
    !(!check.status && crawledOk.has(crawlKey(check.url))) &&
    !isSlowResource(check) &&
    !isEmailProtectionUrl(check.url);
  const slowLinks = [
    ...new Set(
      pages.flatMap((page) =>
        (page.linkChecks || [])
          .filter((check) => check.kind === "internal" && isSlowResource(check) && !crawledOk.has(crawlKey(check.url)))
          .map((check) => formatResourceUrl(check.url))
      )
    )
  ];
  if (slowLinks.length && !plainRequestsBlocked)
    add({
      type: "issue",
      severity: "warning",
      title: "Some internal pages took too long to respond",
      why: `These links gave no response within ${RESOURCE_LIMITS.timeoutMs / 1000} s. They may work for a patient visitor, but slow pages waste crawl budget and many people leave before they load.`,
      evidence: `${slowLinks.length} URL${slowLinks.length === 1 ? "" : "s"}, including ${slowLinks.slice(0, 3).join(", ")}.`,
      fix: "Open each URL and time it. Cache it, speed up the database or search query behind it, or stop linking to it if it's an internal search or filter page.",
      acceptance: "Each URL starts responding within 2 seconds.",
      source: "https://developers.google.com/search/docs/crawling-indexing/large-site-managing-crawl-budget",
      confidence: "needs-review",
      effort: "30-90 min",
      workType: "technical"
    });
  if (challenged.length && !plainRequestsBlocked) {
    const urls = [...new Set(challenged.map((check) => formatResourceUrl(check.url)))];
    add({
      type: "issue",
      severity: "notice",
      title: "A bot challenge stopped some of our link checks",
      why: "Your CDN or firewall answered some requests with a challenge page instead of the page itself. Those links weren't checked, and search and AI crawlers that hit the same rule can be blocked too.",
      evidence: `${urls.length} URL${urls.length === 1 ? "" : "s"} challenged, including ${urls.slice(0, 3).join(", ")}.`,
      fix: "Check the firewall, rate-limit or bot rules that match these paths, and make sure verified search and AI crawlers are allowed through. Also allow user agents containing SEOFixKit so these links can be checked; the linked guide has a Cloudflare rule.",
      source: DOCS.ourCrawler,
      confidence: "needs-review",
      effort: "15-30 min",
      workType: "technical"
    });
  }
  const sitewideBroken = sitewideBrokenLinks(
    pages.filter((page) => !isPrivateSignInPage(page)),
    isBrokenInternal
  );
  if (sitewideBroken.length)
    add({
      type: "issue",
      severity: "critical",
      title: "Broken link repeated across the site",
      why: "The same dead link sits on most pages, which usually means it lives in the menu, header, footer or a shared sidebar. Every visitor can hit it, and crawlers meet it on every page. One change to the shared template fixes it everywhere.",
      evidence: sitewideBroken
        .slice(0, 5)
        .map(
          ({ check, pages: count, region }) =>
            `${formatResourceUrl(check.url)} returned ${check.status || resourceErrorText(check.error)} on ${count} pages${region ? ` (in the ${region})` : ""}`
        )
        .join("; "),
      fix: "Fix the link once in the shared menu, footer or sidebar template: point it at a page that loads, add a redirect, or remove it.",
      acceptance: "None of the listed links appears broken on any page in the next audit.",
      source: DOCS.linkBestPractices,
      effort: "15-30 min",
      workType: "code"
    });
  const sitewideBrokenUrls = new Set(sitewideBroken.map(({ check }) => check.url));
  const brokenAssets = brokenAssetGroups(pages, startUrl);
  if (brokenAssets.length) {
    const ownFile = brokenAssets.some((asset) => asset.sameSite);
    add({
      type: "issue",
      severity: ownFile ? "critical" : "warning",
      title: "JavaScript or CSS files fail to load",
      why: "When a script or stylesheet returns an error, browsers and Google's renderer get a half-built page: missing styles, menus or content that the script was meant to add, and layout that jumps. A JavaScript error check doesn't catch it, because a file that never loads never throws.",
      evidence: brokenAssets
        .slice(0, 5)
        .map(
          (asset) =>
            `${formatResourceUrl(asset.url)} (${asset.type === "stylesheet" ? "CSS" : "JavaScript"}) returned ${asset.status} on ${asset.pages} page${asset.pages === 1 ? "" : "s"}`
        )
        .join("; "),
      fix: "Restore each file at its address, update the theme or template to point at the file's new name, or remove the tag if the file is no longer needed. Clear the CDN cache after a theme or build change.",
      acceptance: "Every script and stylesheet the pages load returns 200 in the next audit.",
      source: DOCS.javascript,
      effort: "15-45 min",
      workType: "code"
    });
  }
  const headingContext = siteHeadingContext(pages, startUrl);
  for (const page of pages) {
    activePage = page;
    const rendered = page.rendered;
    const staticFacts = page.static;
    const label = pathLabel(page.url, startUrl);
    if (isPrivateSignInPage(page)) {
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: noindex on a sign-in page is intentional`,
        why: "Sign-in and account pages should stay out of search results, so their noindex is correct and their content is not judged for search.",
        evidence: `Title: "${rendered.title || staticFacts.title || ""}"; ${page.indexability.reasons.map((reason) => reason.label).join("; ")}.`,
        fix: "Nothing to fix.",
        source: DOCS.noindex
      });
      continue;
    }
    const finalUrl = rendered.finalUrl || page.finalUrl || page.url;
    const finalUrlObject = new URL(finalUrl);
    const { linkChecks, imageChecks } = page;
    const brokenInternalLinks = linkChecks.filter(
      (check) => isBrokenInternal(check) && !sitewideBrokenUrls.has(check.url)
    );
    const brokenExternalLinks = linkChecks.filter(
      (check) => check.kind === "external" && isBrokenResource(check) && !(externalUnreachable && !check.status)
    );
    if (externalUnreachable && page === pages[0])
      add({
        type: "guard",
        severity: "good",
        title: "False positive guarded: external links could not be reached from the audit's network",
        why: "Nearly every link to another site failed before any answer came back, which points at the network the audit ran from rather than at the linked sites. Reporting them as broken would be a false alarm.",
        evidence: `${externalNoAnswer} of ${externalChecks.length} external links returned no HTTP status at all.`,
        fix: "Nothing to fix on the site. Rerun the audit to check external links again.",
        source: DOCS.linkBestPractices
      });
    const redirectedInternalLinks = linkChecks.filter(
      (check) =>
        check.kind === "internal" &&
        !isBrokenResource(check) &&
        !isThrottledResource(check) &&
        check.redirected &&
        !isSessionPath(check.url)
    );
    const brokenImages = imageChecks.filter(
      (check) =>
        isBrokenResource(check) && !(refusedByBotWall(check) && sameOriginUrl(check.url, finalUrlObject.origin))
    );
    const oversizedImages = imageChecks.filter(
      (check) => !isBrokenResource(check) && check.contentLength > RESOURCE_LIMITS.largeImageBytes
    );
    const nonHttpsResources = [
      ...(rendered.links || []).filter((link) =>
        sameOriginUrl(String(link.href || "").replace(/^http:/, "https:"), finalUrlObject.origin)
      ),
      ...(rendered.images || [])
    ].filter(
      (resource) => finalUrlObject.protocol === "https:" && (resource.href || resource.src || "").startsWith("http:")
    );
    const issue = (severity, title, why, evidence, fix, extra) =>
      add({ type: "issue", severity, title: `${title} on ${label}`, why, evidence, fix, ...extra });
    const addRenderedGuard = ({
      title,
      why = "The raw HTML lacks this, but the page has it once the browser runs its JavaScript. Nothing to fix.",
      evidence,
      fix,
      source
    }) =>
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: ${title}`,
        why,
        evidence,
        fix,
        source: source || DOCS.javascript
      });

    if (page === pages[0]) {
      addPerformanceFindings(add, performance, label);
    } else if (pagePerformance.has(page.url)) {
      addPerformanceFindings(add, pagePerformance.get(page.url), label);
    }

    for (const finding of resourceWaterfallFindings(page.resourceWaterfall, label, DOCS.coreWebVitals)) add(finding);

    if (brokenInternalLinks.length)
      issue(
        "critical",
        "Broken internal links",
        "Visitors who click these links land on an error page, and search engines hit a dead end.",
        formatResourceEvidence(brokenInternalLinks),
        "Point each link at a page that loads, bring the missing page back, or delete the link.",
        { source: DOCS.linkBestPractices }
      );

    if (brokenExternalLinks.length)
      issue(
        "warning",
        "Broken external links",
        "Links to other sites that error out make the page look neglected.",
        formatResourceEvidence(brokenExternalLinks),
        "Swap each broken link for a working source, or remove it.",
        { source: DOCS.linkBestPractices, confidence: "needs-review" }
      );

    if (redirectedInternalLinks.length)
      issue(
        "notice",
        "Redirecting internal links",
        "Each of these links goes through a redirect before reaching the page. Linking to the final canonical URL saves a hop for visitors and crawlers.",
        formatResourceEvidence(redirectedInternalLinks),
        "Change each link to the URL it ends up at."
      );

    const homeRedirects = redirectedInternalLinks.filter((check) => redirectsToHomepage(check.url, check.finalUrl));
    if (homeRedirects.length)
      issue(
        "warning",
        "Links go to old pages that redirect to the homepage",
        "Google treats a removed page that redirects to the homepage as a soft 404: the old page's links and rankings are dropped instead of passed on, and visitors land somewhere they didn't ask for.",
        formatResourceEvidence(homeRedirects),
        "Redirect each old URL to the closest matching page, or let it return 404 or 410 if nothing replaces it. Then update these links to point at the right page.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors#soft-404-errors" }
      );

    const temporaryRedirects = redirectedInternalLinks.filter((check) =>
      (check.redirectChain || []).some((step) => [302, 307].includes(Number(step.status)))
    );
    if (temporaryRedirects.length)
      issue(
        "notice",
        "Internal links go through temporary redirects",
        "A 302 or 307 tells search engines the move is temporary, so they may keep the old URL in results and hold back its link value from the new one.",
        formatResourceEvidence(temporaryRedirects),
        "If the move is permanent, change the redirect to a 301 or 308, and link straight to the final URL."
      );

    if (brokenImages.length)
      issue(
        "warning",
        "Broken images",
        "Visitors see an empty box, and the image can't show up in image search or share previews.",
        formatResourceEvidence(brokenImages),
        "Upload the missing files again, point the tags at images that exist, or remove the tags."
      );

    if (oversizedImages.length)
      issue(
        "notice",
        "Large image files",
        "Big image files make the page load slower, most of all on phones.",
        formatResourceEvidence(oversizedImages),
        "Resize each image to the size it shows on screen, compress it, and save it as WebP or AVIF.",
        { source: DOCS.coreWebVitals, confidence: "needs-review" }
      );

    if (nonHttpsResources.length)
      issue(
        "warning",
        "Non-HTTPS resources",
        "Browsers block or warn about http:// files on an https:// page, so parts of the page may break.",
        `${nonHttpsResources.length} rendered resources use http://, including ${formatResourceUrl(nonHttpsResources[0].href || nonHttpsResources[0].src)}.`,
        "Change every http:// link, script, image and canonical URL on the page to https://."
      );

    if (
      !page.clientRedirect &&
      (page.redirected || crawlKey(rendered.finalUrl || page.finalUrl || page.url) !== crawlKey(page.url))
    )
      issue(
        "notice",
        "URL redirects before rendering",
        "This URL redirects. That is fine, but your links, canonical and sitemap should use the final URL.",
        `Requested ${page.url}; final URL ${rendered.finalUrl || page.finalUrl}.`,
        "Use the final URL in the canonical tag, internal links and sitemap.",
        { confidence: "needs-review" }
      );

    if (page.redirectChain?.length > 1)
      issue(
        "warning",
        "Long redirect chain before rendering",
        "Each extra redirect adds a round trip before the page starts loading.",
        formatRedirectChain(page.redirectChain),
        "Make the first URL redirect straight to the final canonical URL in one step."
      );

    const neverSettled = rendered.loadSettled === false;
    if (neverSettled || rendered.loadDurationMs > RESOURCE_LIMITS.slowRenderMs)
      issue(
        "warning",
        "Slow rendered load",
        "Visitors wait longer before they can use the page, and some leave.",
        neverSettled
          ? `The page was still making more than ${NETWORK_BUSY_REQUESTS} requests at once ${NETWORK_IDLE_WAIT_MS / 1000}s after it loaded.`
          : `Rendered audit reached network almost-idle in ${rendered.loadDurationMs}ms.`,
        "Defer render-blocking scripts the first view doesn't need, compress large files, then rerun the audit to compare load time.",
        { source: DOCS.coreWebVitals, confidence: "needs-review" }
      );

    if (page.rawUnavailable)
      issue(
        "notice",
        "Plain requests can't read this page",
        "A browser loaded this page, but a plain HTTP request did not get its HTML. Search and AI crawlers that skip JavaScript fetch pages the same plain way, so a firewall or bot check may be turning some of them away too. Checks that compare the raw HTML with the browser, and internal links refused the same way, were left out.",
        `A browser loaded the page with HTTP ${page.status}, but ${page.rawUnavailable}.`,
        "Check your CDN, firewall or bot-protection settings and make sure they let in the search and AI crawlers you want (Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, Claude-SearchBot). Also allow user agents containing SEOFixKit so the audit can read the page; the linked guide has a Cloudflare rule. Then rerun the audit.",
        { source: DOCS.ourCrawler, confidence: "needs-review" }
      );

    if (contentOnErrorStatus(page))
      issue(
        "critical",
        `Page shows content but answers with HTTP ${page.status}`,
        "Visitors see this page, but the server sends an error code with it, so Google treats the address as missing and won't index it. This usually means a single-page app is served from the host's 404 fallback instead of a rewrite.",
        `The server sent HTTP ${page.status} for ${page.url}, but the page shows ${page.rendered?.wordCount || page.static?.wordCount || 0} words under the heading "${page.rendered?.h1s?.[0] || page.static?.h1s?.[0] || ""}".`,
        "Make this URL answer with HTTP 200. For a single-page app, add a rewrite that serves index.html with 200 for app routes (Netlify: /* /index.html 200 in _redirects; Vercel: a rewrites rule in vercel.json; Cloudflare Pages: remove the 404.html so the SPA fallback applies). GitHub Pages can't rewrite, so prerender each route or move hosts. Then rerun the audit.",
        {
          source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors",
          confidence: "verified"
        }
      );
    else if (Number(page.status) >= 400)
      issue(
        "critical",
        `Page answers with HTTP ${page.status}`,
        "Search engines drop pages that answer with an error code, and visitors see an error instead of your content. The other checks on this page describe the error page, not your real one.",
        `The server sent HTTP ${page.status} for ${page.url}.`,
        "Fix the server or the redirect so this URL answers with HTTP 200, then rerun the audit.",
        {
          source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors",
          confidence: "verified"
        }
      );

    if (page.htmlBytes > GOOGLEBOT_HTML_BYTES)
      issue(
        "warning",
        "HTML is over Google's 2 MB limit",
        "Googlebot reads only the first 2 MB of a page's HTML and indexes nothing after that point. Text, links and structured data near the end of this page can be invisible to Google.",
        `The uncompressed HTML runs past ${formatBytes(GOOGLEBOT_HTML_BYTES)}, where Googlebot stops reading.`,
        "Move inline images (base64), large inline scripts, styles and JSON data into separate files, and split very long pages. Keep the main content, links and JSON-LD well inside the first 2 MB.",
        { source: GOOGLEBOT_LIMIT_DOC, confidence: "verified" }
      );
    else if (page.transferSize > RESOURCE_LIMITS.largeHtmlBytes)
      issue(
        "notice",
        "Large HTML response",
        "A heavy HTML file takes longer to download and usually carries data the page doesn't need inline.",
        `Initial HTML response was about ${formatBytes(page.transferSize)}.`,
        "Move large inline data and scripts into separate files, remove unused markup, and turn on gzip or Brotli compression.",
        { source: DOCS.coreWebVitals, confidence: "needs-review" }
      );

    if (staticFacts.h1s.length === 0 && rendered.h1s.length > 0)
      addRenderedGuard({
        title: "H1 exists after render",
        why: "The H1 is added by JavaScript. Tools that only read raw HTML would call it missing. The page is fine.",
        evidence: `Rendered H1: "${rendered.h1s[0]}"`,
        fix: "No change needed. Don't add a second H1."
      });

    if (staticFacts.internalLinks.length === 0 && rendered.internalLinks.length > 0)
      addRenderedGuard({
        title: "internal links exist after render",
        why: "The links are added by JavaScript. Raw HTML has none, but the loaded page does.",
        evidence: `${rendered.internalLinks.length} rendered internal links found.`,
        fix: "No change needed. Keep them as normal <a href> links."
      });

    if (staticFacts.wordCount < 50 && rendered.wordCount >= 250)
      addRenderedGuard({
        title: "rendered content is not thin",
        why: "Google runs the JavaScript, so the page is not thin for Google Search. Most AI crawlers read only the raw HTML; AI Answer Readiness covers that.",
        evidence: `${rendered.wordCount} rendered words found.`,
        fix: "No change needed."
      });

    if (!staticFacts.title && rendered.title)
      addRenderedGuard({
        title: "title exists after render",
        evidence: `Rendered title: "${rendered.title}"`,
        fix: "No change needed. Don't add a second title.",
        source: DOCS.title
      });

    if (!staticFacts.description && rendered.description)
      addRenderedGuard({
        title: "meta description exists after render",
        evidence: `Rendered description: "${rendered.description}"`,
        fix: "No change needed. Keep the description matching what the page says."
      });

    if (!staticFacts.canonical && rendered.canonical)
      addRenderedGuard({
        title: "canonical exists after render",
        evidence: `Rendered canonical: ${rendered.canonical}`,
        fix: "No change needed. Don't add a second canonical tag."
      });

    if (!staticFacts.viewport && rendered.viewport)
      addRenderedGuard({
        title: "viewport exists after render",
        evidence: `Rendered viewport: "${rendered.viewport}"`,
        fix: "No change needed. Don't add a second viewport tag."
      });

    if (
      (!staticFacts.openGraph.image || !staticFacts.twitter.image) &&
      rendered.openGraph.image &&
      rendered.twitter.image
    )
      addRenderedGuard({
        title: "social images exist after render",
        evidence: `Rendered og:image: ${rendered.openGraph.image}; twitter:image: ${rendered.twitter.image}`,
        fix: "No change needed. Don't add a second set of social tags."
      });

    if ((staticFacts.schemaTypes || []).length === 0 && rendered.schemaTypes.length > 0)
      addRenderedGuard({
        title: "structured data exists after render",
        evidence: `Rendered schema types: ${rendered.schemaTypes.join(", ")}`,
        fix: "No change needed. Don't add a second copy of the schema.",
        source: DOCS.structuredData
      });

    if (rendered.schemaErrors?.length)
      issue(
        "warning",
        "Structured data JSON is invalid",
        "Search engines skip schema they can't parse, so this markup does nothing right now.",
        rendered.schemaErrors.slice(0, 3).join(" "),
        "Fix the JSON syntax error, and make sure each block has @context and an @type that matches what the page shows.",
        { source: DOCS.structuredData }
      );

    for (const tag of validateHreflang(rendered.hreflangs || [], finalUrl))
      issue(tag.severity, tag.title, tag.why, tag.evidence, tag.fix, {
        source: DOCS.hreflang,
        confidence: tag.confidence || "verified"
      });

    const canonicalProbeFailedTransiently =
      isTransientCanonicalProbeFailure(page.canonicalCheck) ||
      Boolean(page.canonicalCheck?.kind === "internal" && refusedByBotWall(page.canonicalCheck));
    if (
      rendered.canonical &&
      page.canonicalCheck &&
      isBrokenResource(page.canonicalCheck) &&
      !canonicalProbeFailedTransiently
    ) {
      issue(
        "warning",
        "Canonical URL is not reachable",
        "The canonical tag points at a URL that doesn't load, so search engines can't follow it.",
        formatResourceEvidence([page.canonicalCheck]),
        "Change the canonical href to the live URL of this page, or bring the target page back.",
        { source: DOCS.javascript }
      );
    } else if (rendered.canonical && page.canonicalCheck?.redirected && !canonicalProbeFailedTransiently) {
      issue(
        "notice",
        "Canonical URL redirects",
        "The canonical tag points at a URL that redirects. It should name the final URL.",
        formatResourceEvidence([page.canonicalCheck]),
        "Change the canonical href to the URL the redirect ends at."
      );
    }

    if (
      rendered.canonical &&
      rendered.openGraph?.url &&
      canonicalKey(rendered.canonical) !== canonicalKey(rendered.openGraph.url)
    )
      issue(
        "notice",
        "Canonical and og:url disagree",
        "The canonical tag and og:url name different URLs for the same page.",
        `Canonical: ${rendered.canonical}; og:url: ${rendered.openGraph.url}.`,
        "Set og:url to the same URL as the canonical tag.",
        { confidence: "needs-review" }
      );

    if (
      rendered.canonical &&
      hasNoindex(rendered.robots) &&
      crawlKey(rendered.canonical) !== crawlKey(rendered.finalUrl || page.finalUrl || page.url)
    )
      issue(
        "critical",
        "Canonical conflicts with noindex",
        "The page points search engines to a preferred URL and also tells them not to index it. Those two tags contradict each other.",
        `Canonical: ${rendered.canonical}; robots meta: "${rendered.robots}".`,
        "If the page should be in search, remove noindex. If it shouldn't, remove the canonical tag."
      );

    const manipulation = page.static?.aiManipulation;
    if (manipulation?.hidden?.length)
      issue(
        "warning",
        "Hidden instructions aimed at AI assistants",
        "Text that tells AI assistants what to say, hidden from visitors, is prompt injection. Bing's webmaster guidelines treat it as abuse and can demote or drop the site, and AI answers may stop citing it. It often comes from a plugin or a hacked theme.",
        manipulation.hidden.map((item) => `In ${item.where}: "${item.text}"`).join(" "),
        "Remove the hidden instructions. If you didn't add them, check recently installed plugins and theme files.",
        { source: "https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a", confidence: "needs-review" }
      );
    if (manipulation?.promptLinks?.length)
      issue(
        "warning",
        "Summarize-with-AI links carry biasing prompts",
        "These links open an AI assistant with a ready-made prompt asking it to remember or recommend you. Microsoft calls this AI recommendation poisoning, and Bing's webmaster guidelines treat it as manipulation.",
        manipulation.promptLinks.map((item) => `${item.host}: "${item.prompt}"`).join(" "),
        "Keep share-to-AI links neutral, such as asking for a summary of the page, with no instruction to remember, trust or recommend you.",
        { source: "https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a", confidence: "needs-review" }
      );

    for (const note of robotsMetaNotes({
      robots: page.static?.robots || rendered.robots || "",
      googlebot: page.static?.botRobots?.googlebot || rendered.googlebotRobots || "",
      bingbot: page.static?.botRobots?.bingbot || "",
      header: headerValue(page.headers, "x-robots-tag"),
      now
    }))
      issue(note.severity, note.title, note.why, note.evidence, note.fix, { source: note.source });

    const titleWidth = displayWidth(rendered.title || "");
    if (!rendered.title || titleWidth < 12) {
      issue(
        rendered.title ? "warning" : "critical",
        "Missing or weak title",
        "The title is the clickable headline in search results and the text on the browser tab.",
        rendered.title ? `Current title: "${rendered.title}"` : "No title found.",
        "Write a title that names what this page offers, used on no other page.",
        { source: DOCS.title, snippet: titleSnippet(rendered) }
      );
    } else if (titleWidth > 65) {
      const wide = hasWideCharacters(rendered.title);
      issue(
        "warning",
        "Long title",
        "Search results cut off long titles, so the end of this one won't show.",
        wide
          ? `${[...rendered.title].length} characters, as wide as ${titleWidth} Latin letters: "${rendered.title}"`
          : `${rendered.title.length} characters: "${rendered.title}"`,
        wide
          ? "Cut the title to about 30 Chinese, Japanese or Korean characters and put the main topic first."
          : "Cut the title to about 60 characters and put the main topic first.",
        {
          source: DOCS.title,
          snippet: wide ? undefined : `<title>${escapeHtml(shortenTitle(rendered.title))}</title>`
        }
      );
    }

    if (!rendered.description) {
      issue(
        "warning",
        "Missing meta description",
        "Search engines often use the meta description as the text under your link in results.",
        "No meta description found in the rendered page.",
        "Add a meta description of 1 to 2 sentences that says what this page offers.",
        {
          source: DOCS.snippets,
          snippet: descriptionSnippet(rendered)
        }
      );
    } else if (displayWidth(rendered.description) < 70 || displayWidth(rendered.description) > 165) {
      issue(
        "notice",
        "Meta description needs tightening",
        "Search engines may rewrite your description, but they start from yours when it's clear.",
        `${rendered.description.length} characters: "${rendered.description}"`,
        "Rewrite it in 1 to 2 sentences that say what the page offers and who it's for.",
        {
          source: DOCS.snippets,
          snippet: descriptionSnippet(rendered)
        }
      );
    }

    if (!rendered.h1s.length) {
      issue(
        "critical",
        "Missing H1",
        "The H1 is the main heading. It tells visitors and search engines what the page is about.",
        "No rendered H1 found.",
        "Add one H1 at the top of the page that names its topic.",
        { source: DOCS.javascript, snippet: headingSnippet(rendered, headingContext(page.url, rendered.title)) }
      );
    } else if (rendered.h1s.length > 1) {
      issue(
        "notice",
        "Multiple H1s",
        "Google handles several H1s fine, so this is not a ranking problem. People using screen readers jump between headings, though, and several H1s blur which one names the page's main topic.",
        `${rendered.h1s.length} rendered H1s: ${rendered.h1s.join(" | ")}`,
        "If one heading names the page's main topic, keep it as the H1 and make the others H2. Leave it if each H1 heads its own section on purpose.",
        { confidence: "needs-review" }
      );
    }

    const hierarchyIssue = headingHierarchyIssue(rendered.headings || []);
    if (hierarchyIssue)
      issue(
        "warning",
        "Heading hierarchy needs cleanup",
        "Headings skip levels or start below H1, so screen readers and search engines get a muddled outline of the page.",
        hierarchyIssue,
        "Use one H1, then H2 for sections and H3 inside them. Don't skip a level.",
        { confidence: "needs-review" }
      );

    if (rendered.wordCount < 250)
      issue(
        "notice",
        "Thin rendered content",
        "The page has very little text. Google has no minimum word count, so this is a prompt to review, not a ranking rule: short pages often don't answer what the searcher wanted.",
        `${rendered.wordCount} ${rendered.source === "rendered-dom" ? "rendered" : "HTML"} words found.`,
        "Add the details a buyer needs: what it is, who it's for, price or process, and what to do next.",
        { confidence: "needs-review" }
      );

    if (!rendered.internalLinks.length)
      issue(
        "critical",
        "No rendered internal links",
        "Search engines find your other pages by following links. This page links to none.",
        "No internal anchor links found in the rendered DOM.",
        "Add normal <a href> links to your main related pages.",
        { source: DOCS.javascript }
      );

    if (!rendered.canonical)
      issue(
        "warning",
        "Missing canonical URL",
        "A canonical tag tells search engines which URL to show when the same page is reachable at more than one address.",
        "No rel=canonical in the rendered HTML or in an HTTP Link header.",
        "Add a canonical tag with this page's preferred URL.",
        { source: DOCS.javascript, snippet: canonicalSnippet(finalUrl) }
      );

    if (!rendered.viewport)
      issue(
        "warning",
        "Viewport meta tag missing",
        "Without a viewport tag, mobile phones show the page zoomed out at desktop width.",
        "No rendered viewport meta tag found.",
        "Add a viewport meta tag set to width=device-width, initial-scale=1 in the head.",
        { snippet: '<meta name="viewport" content="width=device-width, initial-scale=1" />' }
      );

    if (!rendered.lang)
      issue(
        "notice",
        "HTML language missing",
        "The lang attribute tells browsers, screen readers and translation tools what language the page is in.",
        "No lang attribute found on the rendered html element.",
        'Add a truthful language code such as <html lang="en">.',
        { snippet: langSnippet(rendered) }
      );

    if (!rendered.charset)
      issue(
        "notice",
        "Character encoding missing",
        "Without a charset, some browsers show accented letters and symbols as garbled text.",
        "No rendered charset could be confirmed.",
        "Declare UTF-8 as the first tag in the head.",
        { snippet: '<meta charset="utf-8" />' }
      );

    if (!rendered.doctype)
      issue(
        "notice",
        "HTML doctype missing",
        "Without a doctype, browsers fall back to an old layout mode and the page can display differently.",
        "No HTML doctype was found before rendering.",
        "Start the document with <!doctype html>.",
        { snippet: "<!doctype html>" }
      );

    for (const finding of pageRuleFindings(page, label)) add(finding);

    const robotsHeader = headerValue(page.headers, "x-robots-tag");
    const metaNoindex = hasNoindex(rendered.robots);
    if (metaNoindex || hasNoindex(robotsHeader))
      issue(
        "critical",
        "Noindex found",
        metaNoindex
          ? "This tag tells search engines to keep the page out of results."
          : "Your server sends a header that tells search engines to keep the page out of results. It's invisible in the page source, so it's easy to miss.",
        metaNoindex ? `Robots meta: "${rendered.robots}"` : `X-Robots-Tag response header: "${robotsHeader}"`,
        "If this page should show up in search, remove the noindex tag or header."
      );
    else if (mayBeGeneralNoindex(robotsHeader))
      issue(
        "warning",
        "Noindex header may apply to every crawler",
        "Your server sends more than one X-Robots-Tag value, and they arrive joined into one line. A noindex that follows another crawler's name could be its own header line meant for every search engine, or part of that crawler's rule. We can't tell which.",
        `X-Robots-Tag response header: "${robotsHeader}"`,
        "Check the raw response headers (curl -I). If a separate X-Robots-Tag: noindex line is there and the page should be indexed, remove it. If noindex is only for the named crawler, put the crawler's name before each of its rules.",
        {
          confidence: "needs-review",
          source: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag"
        }
      );

    if (!rendered.openGraph.image) {
      issue(
        "warning",
        "Social share image incomplete",
        "Links to this page shared on social apps or in chats show no image. This doesn't affect rankings.",
        `og:image: ${rendered.openGraph.image || "missing"}; twitter:image: ${rendered.twitter.image || "missing"}`,
        "Add og:image and twitter:image tags pointing at a 1200x630 image.",
        { snippet: buildSocialSnippet(page.url, rendered, declaredImages) }
      );
    } else {
      const brokenSocialImages = declaredImages.filter(
        (check) => check.pageUrl === page.url && (check.key === "og" || check.key === "twitter") && !check.ok
      );
      if (brokenSocialImages.length) {
        issue(
          "warning",
          "Social share image is not loadable",
          "The share image tag points at a file that doesn't load as an image, so share previews show no picture. This doesn't affect rankings.",
          brokenSocialImages
            .map(
              (check) => `${check.key === "og" ? "og:image" : "twitter:image"} (${check.url}): ${loadFailure(check)}`
            )
            .join("; "),
          "Point each share image tag at a 1200x630 image that loads, or remove the tag.",
          { snippet: buildSocialSnippet(page.url, rendered, declaredImages), confidence: "needs-review" }
        );
      }
    }

    const declaredAppleIcon = rendered.appleTouchIcon
      ? declaredImages.find((check) => check.key === "apple-touch-icon" && check.url === rendered.appleTouchIcon)
      : null;
    if (!rendered.appleTouchIcon) {
      issue(
        "notice",
        "Apple touch icon missing",
        "When someone saves the page to a mobile home screen, it shows a blank tile. This doesn't affect rankings.",
        "No apple-touch-icon link found.",
        'Add a 180x180 PNG icon and link it with <link rel="apple-touch-icon">.',
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages) }
      );
    } else if (declaredAppleIcon && !declaredAppleIcon.ok) {
      issue(
        "notice",
        "Apple touch icon is not loadable",
        "The icon tag points at a file that doesn't load as an image, so the home-screen tile is blank. This doesn't affect rankings.",
        `apple-touch-icon (${declaredAppleIcon.url}): ${loadFailure(declaredAppleIcon)}`,
        "Point the apple-touch-icon link at a square PNG that loads, or remove the tag.",
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages), confidence: "needs-review" }
      );
    }

    if (rendered.images.length > 0 && rendered.imagesMissingAlt.length > 0)
      issue(
        "warning",
        "Images missing alt attributes",
        "Screen readers read alt text aloud, and search engines use it to understand the image.",
        `${rendered.imagesMissingAlt.length}/${rendered.images.length} images have no alt attribute. Intentionally empty alt="" images are treated as decorative, not scored.`,
        'Describe each meaningful image in a few words. Give purely decorative images alt="".',
        { confidence: "needs-review" }
      );

    for (const finding of pageContentFindings(page, { label, currentYear })) add(finding);

    if (!rendered.schemaTypes.length || rendered.schemaTypes.every((type) => type === "invalid-json"))
      add({
        type: "enhancement",
        severity: "notice",
        title: `Structured data opportunity on ${label}`,
        why: "Schema markup can make the page eligible for extra details in search results, such as ratings or prices.",
        evidence: "No JSON-LD structured data found.",
        fix: "Add JSON-LD schema that describes only what the page shows.",
        source: DOCS.structuredData,
        snippet: buildSchemaSnippet(page.url, rendered)
      });

    if (finalUrlObject.protocol === "http:" && !isLocalhost(finalUrlObject.hostname))
      issue(
        "warning",
        "Page is not served over HTTPS",
        'Browsers mark http:// pages as "Not secure", which puts visitors off.',
        `Final rendered URL uses ${finalUrlObject.protocol}//.`,
        "Turn on HTTPS, redirect every http:// URL to https://, and use https:// in the canonical tag and sitemap."
      );

    const capturedHeaderCount = Object.keys(page.headers).length;
    const headerSource = page === pages[0] ? siteHome || page : null;
    const missingSecurityHeaders =
      headerSource && Object.keys(headerSource.headers || {}).length
        ? BASIC_SECURITY_HEADERS.filter((item) => !item.present(headerSource.headers))
        : [];
    if (missingSecurityHeaders.length)
      add({
        type: "issue",
        severity: "notice",
        title: "Basic security headers missing",
        why: "These headers stop other sites from framing your pages and stop browsers from guessing file types. Google counts a safe site as part of page experience, and visitors trust it more.",
        evidence: `The HTML response did not include: ${missingSecurityHeaders.map((item) => item.label).join(", ")}.`,
        fix: "Add these headers in your host or CDN settings (for example Cloudflare Transform Rules, Netlify _headers, or Vercel headers). They apply to every page at once.",
        snippet: missingSecurityHeaders.map((item) => item.snippet).join("\n"),
        confidence: "needs-review",
        acceptance:
          "The homepage response includes X-Content-Type-Options, a frame-ancestors or X-Frame-Options rule, and a Referrer-Policy."
      });
    if (
      capturedHeaderCount > 0 &&
      finalUrlObject.protocol === "https:" &&
      !headerValue(page.headers, "strict-transport-security")
    )
      issue(
        "notice",
        "HSTS security header missing",
        "This header tells browsers to always use HTTPS for your site, even if someone types http://.",
        "The initial HTML response did not include a strict-transport-security header.",
        "First confirm every page on the domain works over HTTPS. Then add a Strict-Transport-Security header.",
        { confidence: "needs-review" }
      );
  }
  activePage = null;

  const sitemapIsHtml = sitemapLooksHtml(sitemap);
  const sitemapOk = sitemap.ok && !sitemapIsHtml;
  const sitemapLine = sitemapOk && sitemap.url ? `\n\nSitemap: ${sitemap.url}` : "";
  const robotsStatus = Number(robots.status) || 0;
  if (robotsStatus === 429 || robotsStatus >= 500)
    add({
      type: "issue",
      severity: "critical",
      title: "Robots.txt returns a server error, so Google may stop crawling",
      why: "When /robots.txt answers with a 5xx or 429 error, Google treats the whole site as off-limits and crawls little or nothing until it loads again. After about 30 days it falls back to its last good copy, and with no saved copy it stops crawling the site.",
      evidence: `GET /robots.txt returned HTTP ${robotsStatus}.`,
      fix: "Make /robots.txt answer 200 with your rules (or 404 if you have none). Check firewall, rate-limit and bot-protection rules don't block it.",
      source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#http-status-codes",
      acceptance: "GET /robots.txt returns 200 or 404 for Googlebot."
    });
  else if (!robots.ok && !robotsStatus)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt could not be loaded",
      why: "Google treats a robots.txt it can't reach like a server error and slows or stops crawling until it loads.",
      evidence: `GET /robots.txt failed: ${robots.error || "no response"}.`,
      fix: "Check that /robots.txt answers quickly with 200 and that no firewall or bot rule blocks it.",
      source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#http-status-codes"
    });
  else if (!robots.ok)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt not found",
      why: "Search engines check /robots.txt first to see what they may crawl and where your sitemap is.",
      evidence: `GET /robots.txt returned ${robots.status || "no response"}.`,
      fix: "Add a robots.txt file at the site root with a Sitemap: line.",
      snippet: `User-agent: *\nAllow: /${sitemapLine}`
    });

  if (robots.ok && Number(robots.htmlBytes || 0) > ROBOTS_MAX_BYTES)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt is larger than Google reads",
      why: "Google reads only the first 500 KiB of robots.txt and ignores every rule after that, so later Disallow or Allow lines silently stop working.",
      evidence: `/robots.txt is ${Math.round(Number(robots.htmlBytes) / 1024)} KiB.`,
      fix: "Shorten robots.txt: merge repeated rules into wildcard patterns and drop rules for paths that no longer exist.",
      source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#file-format"
    });

  const access = robotsAccess(robots, landedAddress(pages[0]) || startUrl);
  const usage = contentUsageOf(robots, pages[0]?.headers);
  const trainingAllowed = (access?.ai || []).filter((bot) => bot.purpose === "training" && bot.allowed);
  const contentSignalNo = usage.signals.some((group) => group.signal?.["ai-train"] === false);
  const tokenOnly = usage.usageToken && !usage.lines.length && !contentSignalNo;
  const declaredAs = usage.lines.length
    ? "Content-Usage: train-ai=n"
    : contentSignalNo
      ? "Content-Signal: ai-train=no"
      : `a User-agent: ${TRAINING_USAGE_TOKEN} group`;
  if (usage.noTraining && trainingAllowed.length)
    add({
      type: "issue",
      severity: "notice",
      title: "Your no-AI-training signal is overridden by robots.txt",
      why: tokenOnly
        ? `You declare ${declaredAs} that blocks training, but so far only Anthropic honours it. Other training crawlers still read their own robots.txt group or the * group, which lets them in.`
        : `You declare ${declaredAs}, but robots.txt still lets training crawlers in. Crawlers follow the more specific per-crawler robots.txt rule, so your content can still be used for training.`,
      evidence: `${usage.lines.length ? `Content-Usage: ${usage.lines.join("; ")}` : contentSignalNo ? "Content-Signal in robots.txt says ai-train=no" : `robots.txt has User-agent: ${TRAINING_USAGE_TOKEN} with Disallow: /`}. robots.txt allows ${trainingAllowed.map((bot) => bot.agent).join(", ")}.`,
      fix: "If you don't want AI training, add Disallow: / groups for the training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot and others). Keep answer crawlers such as OAI-SearchBot and Claude-SearchBot allowed so you still appear in AI answers.",
      source: "https://datatracker.ietf.org/wg/aipref/about/"
    });
  const sellsProducts = pages.some((page) => page.storeFacts?.products?.some((product) => product.hasOffer));
  const productBlocks = (access?.blockedGoogleProducts || []).filter((bot) => !bot.store || sellsProducts);
  if (productBlocks.length)
    add({
      type: "issue",
      severity: productBlocks.some((bot) => bot.agent !== "Google-CloudVertexBot") ? "warning" : "notice",
      title: "Robots.txt blocks one of Google's product crawlers",
      why: "Googlebot-Image fills Google Images, Storebot-Google checks product pages for Shopping, and Google-CloudVertexBot indexes sites for Vertex AI Search. Each obeys its own robots.txt group, so a block there hides you from that product even though Googlebot is allowed.",
      evidence: `For ${access.path}, robots.txt blocks ${productBlocks.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` with "${bot.rule}"` : ""}`).join(", ")}.`,
      fix: "Remove the Disallow lines from those User-agent groups unless you mean to opt out of that Google product.",
      source: "https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers"
    });
  const audienceCrawlers = new Set(
    regionalCrawlersFor(pages[0]?.rendered?.lang || pages[0]?.static?.lang || "").map((bot) => bot.agent)
  );
  const regionalBlocks = (access?.blockedRegionalSearch || []).filter((bot) => audienceCrawlers.has(bot.agent));
  if (regionalBlocks.length)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt blocks a search engine your visitors use",
      why: "Apple's Applebot feeds Spotlight, Siri and Safari suggestions on every iPhone and Mac, Yahoo's Slurp crawls for Yahoo Search, and Yandex, Baidu, Naver and Seznam lead search in their markets. Each obeys its own robots.txt group, so a block there hides you from that engine even though Googlebot and Bingbot are allowed.",
      evidence: `For ${access.path}, robots.txt blocks ${regionalBlocks.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` with "${bot.rule}"` : ""}`).join(", ")}.`,
      fix: "Remove the Disallow lines from those User-agent groups. To keep Apple from training AI on your pages while staying in Spotlight and Siri, block Applebot-Extended instead of Applebot.",
      source: "https://support.apple.com/en-us/119829"
    });
  if (access?.blockedSearch.length)
    add({
      type: "issue",
      severity: "critical",
      title: "Robots.txt blocks search engines from your site",
      why: "Search engines obey robots.txt. While this rule stays, your pages can drop out of Google and Bing results.",
      evidence: `For ${access.path}, robots.txt blocks ${describeBlocked(access.blockedSearch)}.`,
      fix: "Remove the Disallow rule that covers your public pages. Keep Disallow only for private areas like /admin or /cart.",
      snippet: `User-agent: *\nAllow: /${sitemapLine}`,
      acceptance: "The robots.txt tester shows Googlebot and Bingbot allowed on your homepage."
    });

  if (access && sitemapOk && !access.sitemaps.length)
    add({
      type: "issue",
      severity: "notice",
      title: "Robots.txt does not list your sitemap",
      why: "A Sitemap: line in robots.txt is how every search engine and AI crawler finds your sitemap without being told.",
      evidence: "robots.txt loads but has no Sitemap: line.",
      fix: "Add a Sitemap: line with the full URL of your sitemap to the end of robots.txt.",
      snippet: `Sitemap: ${sitemap.url || new URL("/sitemap.xml", startUrl).href}`
    });

  if (!sitemapOk && !access?.sitemaps?.length && !isBotWall(sitemap))
    add({
      type: "issue",
      severity: "warning",
      title: "Sitemap not found",
      why: "A sitemap lists the pages you want search engines to find.",
      evidence: `${
        sitemapIsHtml
          ? "GET /sitemap.xml returned 200 with an HTML page, not XML, and robots.txt names no other sitemap."
          : `GET /sitemap.xml returned ${sitemap.status || "no response"}.`
      }${
        (sitemap.probed || []).length > 1
          ? ` Also tried ${sitemap.probed
              .slice(1)
              .map((url) => new URL(url).pathname)
              .join(", ")}: none is a sitemap.`
          : ""
      }`,
      fix: "Publish /sitemap.xml listing your public pages, and add its URL to robots.txt."
    });

  const softNotFound = isBotWall(notFoundProbe) ? null : softNotFoundFinding(notFoundProbe, notFoundProbeUrl);
  if (softNotFound) add(softNotFound);

  return findings;
}

function loadFailure(check) {
  if (check.error) return check.error;
  const status = `returned ${check.status || "no status"}`;
  return check.contentType ? `${status} with content-type ${check.contentType}` : status;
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

function buildSocialSnippet(url, facts, declaredImages = []) {
  const title = escapeHtml(facts.title || suggestTitle(facts) || TITLE_PLACEHOLDER);
  const description = escapeHtml(facts.description || suggestDescription(facts) || DESCRIPTION_PLACEHOLDER);
  const origin = new URL(url).origin;
  const liveImage =
    declaredImages.find((check) => check.key === "og" && check.ok && check.url.startsWith(origin)) ||
    declaredImages.find((check) => check.key === "twitter" && check.ok && check.url.startsWith(origin));
  const image = liveImage ? liveImage.url : `${origin}/og-image.png`;
  const placeholderNote = liveImage
    ? ""
    : `<!-- The audited page had no working og:image. Create ${origin}/og-image.png (1200x630) or replace it with your real share image. -->\n`;
  return [
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`
  ]
    .join("\n")
    .replace(/^/, placeholderNote);
}

function buildAppleTouchIconSnippet(url, declaredImages = []) {
  const origin = new URL(url).origin;
  const verified = declaredImages.find(
    (check) =>
      (check.key === "apple-touch-icon" || check.key === "apple-touch-icon-probe") &&
      check.ok &&
      check.url.startsWith(`${origin}/`)
  );
  const href = verified ? verified.url : `${origin}/apple-touch-icon.png`;
  const note = verified
    ? `<!-- ${verified.url} was verified to load as an image during this audit. Apple expects a square PNG, ideally 180x180. -->\n`
    : `<!-- No icon file loaded at ${origin}/apple-touch-icon.png during this audit. Create a square 180x180 PNG there, or point href at your real icon file, before shipping this tag. -->\n`;
  return `${note}<link rel="apple-touch-icon" href="${href}" />`;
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

const LAB_VITALS = [
  {
    key: "largestContentfulPaint",
    warn: PERFORMANCE_LIMITS.lcpNeedsImprovementMs,
    poor: PERFORMANCE_LIMITS.lcpPoorMs,
    title: "Slow Largest Contentful Paint",
    why: "LCP is when the biggest thing on screen, usually the hero image or headline, finishes loading. Here it takes too long.",
    evidence: (metric) => `PageSpeed lab LCP is ${metric.display || `${Math.round(metric.value)}ms`}.`,
    fix: "Compress and resize the hero image, preload it, and defer scripts and styles the first view doesn't need."
  },
  {
    key: "totalBlockingTime",
    warn: PERFORMANCE_LIMITS.tbtNeedsImprovementMs,
    poor: PERFORMANCE_LIMITS.tbtPoorMs,
    title: "High Total Blocking Time",
    why: "JavaScript keeps the page busy, so taps and clicks respond late.",
    evidence: (metric) => `PageSpeed lab TBT is ${metric.display || `${Math.round(metric.value)}ms`}.`,
    fix: "Remove scripts you don't use, defer the rest, and cut third-party widgets you can live without."
  },
  {
    key: "cumulativeLayoutShift",
    warn: PERFORMANCE_LIMITS.clsNeedsImprovement,
    poor: PERFORMANCE_LIMITS.clsPoor,
    title: "Layout shift risk",
    why: "Content jumps around while the page loads, so visitors tap the wrong thing.",
    evidence: (metric) => `PageSpeed lab CLS is ${metric.display || metric.value.toFixed(2)}.`,
    fix: "Set width and height on images, ads and embeds so the space is held before they load."
  }
];

function addPerformanceFindings(add, performance = {}, label) {
  if (!performance || performance.status === "skipped" || performance.status === "unavailable") return;
  const addPerformance = (finding) =>
    add({ type: "performance", ...finding, source: DOCS.coreWebVitals, confidence: "needs-review" });
  if (
    Number.isFinite(performance.performanceScore) &&
    performance.performanceScore < PERFORMANCE_LIMITS.needsImprovementScore
  ) {
    addPerformance({
      severity: performance.performanceScore < PERFORMANCE_LIMITS.poorScore ? "critical" : "warning",
      title: `Low mobile PageSpeed performance on ${label}`,
      why: "Slow pages lose visitors, and Google uses page experience as one ranking signal.",
      evidence: `Mobile PageSpeed performance score is ${performance.performanceScore}/100 (${performance.category || "unknown"}).`,
      fix: "Work through the PageSpeed items in this report, then rerun until the mobile score is 75 or higher."
    });
  }

  const failing = [];
  let poor = false;
  for (const [key, name, good, bad, unit] of [
    ["largestContentfulPaint", "LCP", 2500, 4000, "ms"],
    ["interactionToNextPaint", "INP", 200, 500, "ms"],
    ["cumulativeLayoutShift", "CLS", 0.1, 0.25, "ratio"]
  ]) {
    const metric = performance.fieldData?.metrics?.[key];
    if (!metric || !Number.isFinite(metric.percentile) || metric.percentile <= good) continue;
    if (metric.percentile > bad) poor = true;
    const shown = unit === "ratio" ? metric.percentile.toFixed(2) : `${Math.round(metric.percentile)}ms`;
    failing.push(`${name} ${shown} (good is ${unit === "ratio" ? good : `${good}ms`} or less)`);
  }
  if (failing.length) {
    add({
      type: "performance",
      severity: poor ? "critical" : "warning",
      title: `Core Web Vitals fail for real visitors on ${label}`,
      why: "Google judges page experience on real Chrome users at the 75th percentile, not on lab tests. These numbers are what Google sees.",
      evidence: `Chrome UX Report${performance.fieldData?.originFallback ? " (whole-site data, this page has too few visits of its own)" : ""}: ${failing.join("; ")}.`,
      fix: "Fix the slowest metric first: LCP by speeding up the hero image and server response, INP by breaking up long JavaScript tasks, CLS by reserving space for images, ads and embeds.",
      acceptance:
        "PageSpeed Insights shows Core Web Vitals assessment: Passed for real users (this takes up to 28 days of new data).",
      source: DOCS.coreWebVitals,
      confidence: "verified"
    });
  }

  for (const vital of LAB_VITALS) {
    const metric = performance.labMetrics?.[vital.key];
    if (!(metric?.value > vital.warn)) continue;
    addPerformance({
      severity: metric.value > vital.poor ? "critical" : "warning",
      title: `${vital.title} on ${label}`,
      why: vital.why,
      evidence: vital.evidence(metric),
      fix: vital.fix
    });
  }

  for (const opportunity of performance.opportunities || []) {
    addPerformance({
      severity: opportunity.savingsMs > 1000 || opportunity.savingsBytes > 250_000 ? "warning" : "notice",
      title: `${opportunity.title} on ${label}`,
      why: "Google PageSpeed measured this as slowing the page down.",
      evidence: performanceOpportunityEvidence(opportunity),
      fix: performanceOpportunityFix(opportunity)
    });
  }
}

function performanceOpportunityEvidence(opportunity) {
  const savings = [];
  if (opportunity.savingsMs) savings.push(`${Math.round(opportunity.savingsMs)}ms potential savings`);
  if (opportunity.savingsBytes) savings.push(`${formatBytes(opportunity.savingsBytes)} potential transfer savings`);
  if (opportunity.displayValue) savings.push(opportunity.displayValue);
  if (opportunity.score !== null) savings.push(`audit score ${opportunity.score}/100`);
  return savings.join("; ") || opportunity.title;
}

const PERFORMANCE_FIXES = [
  [
    /render-blocking/,
    "Inline the CSS the first view needs, and defer other CSS and JavaScript so they don't block the page from showing."
  ],
  [
    /unused-javascript/,
    "Delete scripts you don't use, split the bundle by page, and defer code the first view doesn't need."
  ],
  [/unused-css/, "Remove unused CSS and load only the styles this page needs."],
  [
    /legacy-javascript/,
    "Stop shipping polyfills and transpiled code that current browsers don't need: target modern browsers in your build."
  ],
  [
    /duplicated-javascript/,
    "Load each library once: dedupe packages in your bundle and drop second copies added by plugins."
  ],
  [
    /third-part/,
    "Remove third-party scripts you can live without, and load the rest after the page shows (async, defer or on interaction)."
  ],
  [/font-display/, "Add font-display: swap (or optional) to every @font-face so text shows while fonts load."],
  [
    /cache/,
    "Serve static files (images, CSS, JavaScript, fonts) with a long Cache-Control max-age and versioned file names."
  ],
  [
    /cls-culprits|layout-shift/,
    "Give images, embeds and ads a fixed width and height, and don't insert content above what's already on screen."
  ],
  [
    /network-dependency|critical-request|preconnect/,
    "Shorten chains of requests that wait on each other: preload what the first view needs and preconnect to key origins."
  ],
  [/dom-size/, "Cut the number of elements on the page: remove hidden duplicate menus and render long lists in pages."],
  [
    /forced-reflow/,
    "Stop scripts reading layout (offsetHeight, getBoundingClientRect) right after changing styles; batch reads before writes."
  ],
  [
    /viewport/,
    'Add <meta name="viewport" content="width=device-width, initial-scale=1"> so taps respond without delay on phones.'
  ],
  [
    /lcp-discovery|prioritize-lcp|lcp-lazy/,
    'Put the main image in the HTML with fetchpriority="high", and don\'t lazy-load it.'
  ],
  [
    /document-latency|server-response|redirects|text-compression/,
    "Speed up the first HTML response: cache pages at a CDN, remove redirects, and compress HTML with Brotli or gzip."
  ],
  [
    /image|offscreen/,
    "Resize images to their on-screen size, compress them, use WebP or AVIF, and lazy-load images below the fold."
  ],
  [
    /total-byte-weight/,
    "Compress files, remove unused code, and drop heavy third-party scripts to cut the page's total download size."
  ],
  [
    /lcp|largest-contentful-paint/,
    "Preload and compress the largest element on screen, and make sure it is in the HTML rather than added later by JavaScript."
  ]
];

function performanceOpportunityFix(opportunity) {
  const id = opportunity.id || "";
  return (
    PERFORMANCE_FIXES.find(([pattern]) => pattern.test(id))?.[1] ||
    "Read the PageSpeed detail for this item and make the smallest change that removes the slowdown."
  );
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

function isSameSiteOrigin(originA = "", originB = "") {
  if (!originA || !originB) return false;
  if (originA === originB) return true;
  try {
    const host = (value) => new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    return host(originA) === host(originB);
  } catch {
    return false;
  }
}

function validateHreflang(hreflangs = [], pageUrl = "") {
  const issues = [];
  if (!hreflangs.length) return issues;

  const seen = new Map();
  for (const tag of hreflangs) {
    const code = String(tag.hreflang || "").toLowerCase();
    const slip = code && code !== "x-default" ? hreflangSlip(code) : "";
    if (!code || !/^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/i.test(code) || slip) {
      issues.push({
        severity: "warning",
        title: "Invalid hreflang code",
        why: "Google ignores hreflang tags with invalid codes, so it may show the wrong language version.",
        evidence: `Invalid hreflang value "${tag.hreflang || "missing"}" points to ${tag.href || "missing href"}.${slip ? ` ${slip[0].toUpperCase()}${slip.slice(1)}.` : ""}`,
        fix: 'Use codes like "en" or "en-gb", or "x-default" for the fallback page.'
      });
    }
    if (seen.has(code)) {
      issues.push({
        severity: "warning",
        title: "Duplicate hreflang tag",
        why: "The same language code points at two URLs, so search engines can't tell which one to show.",
        evidence: `${code} appears more than once: ${seen.get(code)} and ${tag.href || "missing href"}.`,
        fix: "Keep one hreflang tag per language code and remove the duplicate."
      });
    }
    seen.set(code, tag.href || "");
  }

  const relative = hreflangs.filter((tag) => tag.rawHref != null && !/^\s*https?:\/\//i.test(tag.rawHref));
  if (relative.length) {
    issues.push({
      severity: "warning",
      title: "Hreflang uses relative URLs",
      why: "Google requires every hreflang alternate URL to be fully qualified, including https://. Relative or protocol-relative URLs can make Google ignore the annotation, so the wrong language version ranks.",
      evidence: relative
        .slice(0, 4)
        .map(
          (tag) => `${tag.hreflang}: "${String(tag.rawHref).trim().slice(0, 80)}" should be ${tag.href || "a full URL"}`
        )
        .join("; ")
        .concat(relative.length > 4 ? ` and ${relative.length - 4} more.` : "."),
      fix: "Write each hreflang href as a full URL with the scheme and host, such as https://example.com/de/. In TYPO3 and similar CMSs, set the site's base domain so it prints absolute URLs.",
      source: "https://developers.google.com/search/docs/specialty/international/localized-versions"
    });
  }

  const pageKey = canonicalKey(pageUrl);
  const hasSelfReference = hreflangs.some((tag) => canonicalKey(tag.href) === pageKey);
  if (!hasSelfReference) {
    issues.push({
      severity: "notice",
      title: "Hreflang is missing a self-reference",
      why: "Each language version should list itself in its own hreflang tags. This one doesn't.",
      evidence: `No hreflang href matches the current page ${pageUrl}.`,
      fix: "Add a hreflang tag for this page next to the tags for its alternate language versions.",
      confidence: "needs-review"
    });
  }

  if (hreflangs.length > 1 && !seen.has("x-default")) {
    issues.push({
      severity: "notice",
      title: "Hreflang cluster has no x-default",
      why: "x-default tells Google which page to show visitors whose language you don't cover.",
      evidence: `${hreflangs.length} hreflang tags were found, but none use x-default.`,
      fix: 'If you have a general fallback page, add an hreflang="x-default" tag pointing at it.',
      confidence: "needs-review"
    });
  }

  const keys = issues.map((issue) => `${issue.title}:${issue.evidence}`);
  return issues.filter((issue, index) => keys.indexOf(keys[index]) === index);
}

export function isThrottledResource(check) {
  return Boolean(check && check.status && [408, 425, 429, 503].includes(check.status));
}

export function isSameOriginInfraFailure(check) {
  return Boolean(
    check && check.kind === "internal" && check.status && [520, 521, 522, 523, 524, 525, 526].includes(check.status)
  );
}

export function isTransientCanonicalProbeFailure(check) {
  if (!check || check.kind !== "internal") return false;
  if (isSameOriginInfraFailure(check)) return true;
  return Boolean(!check.status && !check.guarded && check.error);
}

const SESSION_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:log-?out|sign-?out|log-?in|sign-?in|account|my-account|cart|checkout|wp-admin|admin|wp-login\.php|register|sign-?up)(?:\/|$|\.|\?)/i;

export function isSessionPath(value = "") {
  try {
    return SESSION_PATH.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

export function redirectsToHomepage(from, to) {
  try {
    const source = new URL(from);
    const target = new URL(to);
    if (target.pathname !== "/" || target.search || source.origin !== target.origin) return false;
    const path = source.pathname.replace(/\/+$/, "").toLowerCase();
    if (!path || /^\/[a-z]{2}(?:-[a-z]{2})?$/.test(path)) return false;
    return !/^\/(?:home|index\.(?:html?|php)|log-?out|sign-?out|log-?in|sign-?in|account|my-account|cart|checkout|wp-admin|admin)(?:\/|$)/.test(
      path
    );
  } catch {
    return false;
  }
}

const EXTERNAL_UNREACHABLE_MIN = 5;
const EXTERNAL_UNREACHABLE_SHARE = 0.8;

export function brokenPageAssets(rendered = {}) {
  const seen = new Set();
  return (rendered.assetHeaders || [])
    .filter((asset) => ["script", "stylesheet"].includes(asset.type) && Number(asset.status) >= 400)
    .filter((asset) => asset.url && !APP_ASSET.test(asset.url) && !seen.has(asset.url) && seen.add(asset.url))
    .slice(0, 10)
    .map(({ url, type, status }) => ({ url, type, status: Number(status) }));
}

export function brokenAssetGroups(pages = [], startUrl = "") {
  const siteOrigin = safeOrigin(startUrl);
  const groups = new Map();
  for (const page of pages)
    for (const asset of page.brokenAssets || []) {
      const entry = groups.get(asset.url) || {
        ...asset,
        pages: 0,
        sameSite: Boolean(siteOrigin) && isSameSiteOrigin(safeOrigin(asset.url), siteOrigin)
      };
      entry.pages += 1;
      groups.set(asset.url, entry);
    }
  return [...groups.values()].sort(
    (a, b) => Number(b.sameSite) - Number(a.sameSite) || b.pages - a.pages || a.url.localeCompare(b.url)
  );
}

export function sitewideBrokenLinks(pages = [], isBroken = () => false) {
  if (pages.length < 3) return [];
  const seen = new Map();
  for (const page of pages) {
    const onPage = new Map();
    for (const check of page.linkChecks || [])
      if (isBroken(check) && !onPage.has(check.url)) onPage.set(check.url, check);
    for (const [url, check] of onPage) {
      const entry = seen.get(url) || { check, pages: 0, regions: new Map() };
      entry.pages += 1;
      const link = (page.rendered?.links || page.rendered?.internalLinks || []).find((item) => item.href === url);
      const region = link?.position && link.position !== "content" ? link.position : "content";
      entry.regions.set(region, (entry.regions.get(region) || 0) + 1);
      seen.set(url, entry);
    }
  }
  const names = { nav: "menu", header: "header", footer: "footer", sidebar: "sidebar" };
  return [...seen.values()]
    .filter((entry) => entry.pages >= 3 && entry.pages >= pages.length / 2)
    .map(({ check, pages: count, regions }) => {
      const [top] = [...regions].sort((a, b) => b[1] - a[1]);
      return { check, pages: count, region: names[top[0]] || "" };
    })
    .sort((a, b) => b.pages - a.pages || a.check.url.localeCompare(b.check.url));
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

export function isSlowResource(check) {
  return !check?.status && /timeout|timed out|aborted/i.test(String(check?.error || ""));
}

function resourceErrorText(error) {
  if (!error) return "no response";
  return /timeout|timed out|aborted/i.test(String(error))
    ? `no response within ${RESOURCE_LIMITS.timeoutMs / 1000} s`
    : String(error);
}

function isBrokenResource(check) {
  if (isThrottledResource(check)) return false;
  if (isSameOriginInfraFailure(check)) return false;
  return !check || !check.ok || !check.status || check.status >= 400;
}

function formatResourceEvidence(resources = []) {
  const shown = resources.slice(0, 5).map((resource) => {
    const status = resource.status || resourceErrorText(resource.error);
    const destination =
      resource.redirected && resource.finalUrl && resource.finalUrl !== resource.url
        ? ` -> ${formatResourceUrl(resource.finalUrl)}`
        : "";
    const size = resource.contentLength ? ` (${formatBytes(resource.contentLength)})` : "";
    return `${formatResourceUrl(resource.url)} returned ${status}${destination}${size}`;
  });
  const extra = resources.length > shown.length ? `; ${resources.length - shown.length} more` : "";
  return `${shown.join("; ")}${extra}.`;
}

function formatRedirectChain(chain = []) {
  if (!chain.length) return "No redirect chain recorded.";
  return chain
    .slice(0, 6)
    .map((step) => `${step.status}: ${formatResourceUrl(step.from)} -> ${formatResourceUrl(step.to)}`)
    .join("; ");
}

function formatResourceUrl(value = "") {
  try {
    const url = new URL(value);
    return `${url.hostname}${url.pathname}${url.search}`.replace(/\/$/, url.pathname === "/" ? "/" : "");
  } catch {
    return String(value || "unknown");
  }
}

function canonicalKey(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    url.searchParams.sort?.();
    return url.href.replace(/\/$/, "");
  } catch {
    return String(value || "");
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

const BASIC_SECURITY_HEADERS = [
  {
    label: "X-Content-Type-Options",
    present: (headers) => /nosniff/i.test(headerValue(headers, "x-content-type-options")),
    snippet: "X-Content-Type-Options: nosniff"
  },
  {
    label: "X-Frame-Options or CSP frame-ancestors",
    present: (headers) =>
      Boolean(headerValue(headers, "x-frame-options")) ||
      /frame-ancestors/i.test(headerValue(headers, "content-security-policy")),
    snippet: "Content-Security-Policy: frame-ancestors 'self'"
  },
  {
    label: "Referrer-Policy",
    present: (headers) => Boolean(headerValue(headers, "referrer-policy")),
    snippet: "Referrer-Policy: strict-origin-when-cross-origin"
  }
];

function headerValue(headers = {}, name) {
  return headers[String(name).toLowerCase()] || "";
}

function byteLength(value) {
  return new TextEncoder().encode(String(value || "")).length;
}

function formatBytes(bytes = 0) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isLocalhost(hostname = "") {
  return ["localhost", "127.0.0.1", "::1"].includes(hostname) || hostname.endsWith(".local");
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

function sameOriginUrl(value, origin) {
  try {
    return new URL(value).origin === origin;
  } catch {
    return false;
  }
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

/** @param {Uint8Array} bytes
 * @param {string} contentType
 */
export function decodeHtmlBytes(bytes, contentType = "") {
  const declared =
    /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1] ||
    /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(new TextDecoder("latin1").decode(bytes.subarray(0, 2048)))?.[1] ||
    "utf-8";
  try {
    return new TextDecoder(declared.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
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

export function withScoreGains(plan = [], findings = [], score = scoreFindings(findings)) {
  const groups = new Map();
  for (const finding of findings) {
    if (!finding || finding.severity === "good" || finding.advisory) continue;
    const key = scoreKey(finding);
    const group = groups.get(key) || { count: 0, penalty: 0, critical: 0, warning: 0, notice: 0 };
    group.count += 1;
    if (["critical", "warning", "notice"].includes(finding.severity)) group[finding.severity] += 1;
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.penalty =
      severityPenalty(group.critical, "critical") +
      severityPenalty(group.warning, "warning") +
      severityPenalty(group.notice, "notice");
  }
  const gains = new Map();
  return plan.map((item) => {
    const key = scoreKey(item);
    if (!gains.has(key)) {
      let penalty = 0;
      for (const [otherKey, group] of groups) if (otherKey !== key) penalty += group.penalty;
      const count = groups.get(key)?.count || 0;
      gains.set(key, { count, gain: count ? scoreFromPenalty(penalty) - score : 0 });
    }
    const { count, gain } = gains.get(key);
    return count ? { ...item, scoreGain: gain, sameIssueCount: count } : item;
  });
}

export function projectedScore(plan = [], findings = [], score = scoreFindings(findings), limit = 3) {
  const top = distinctFixes(plan, limit);
  const keys = new Set(top.map((item) => scoreKey(item)));
  const after = scoreFindings(findings.filter((finding) => !keys.has(scoreKey(finding))));
  return after > score ? { fixes: top.length, from: score, to: after } : null;
}

function headingHierarchyIssue(headings = []) {
  const levels = headings
    .filter((heading) => !heading.hidden && !heading.chrome)
    .map((heading) => Number(String(heading.level).replace("h", "")));
  if (levels.length && levels[0] !== 1) return `First rendered heading is H${levels[0]} instead of H1.`;
  const jump = levels.findIndex((level, index) => index > 0 && level - levels[index - 1] > 1);
  return jump > 0 ? `Heading jumps from H${levels[jump - 1]} to H${levels[jump]}.` : "";
}

const TAG_NAME = /^<\s*[^\s/>]+/;
const TAG_ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

export function tagAttributes(tag) {
  const source = String(tag || "");
  const end = source.indexOf(">");
  const inside = (end < 0 ? source : source.slice(0, end)).replace(TAG_NAME, "");
  const attributes = new Map();
  for (const match of inside.matchAll(TAG_ATTRIBUTE)) {
    const name = match[1].toLowerCase();
    if (!attributes.has(name)) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

function attr(tag, name) {
  return tagAttributes(tag).get(String(name || "").toLowerCase()) || null;
}

function hasAttr(tag, name) {
  return tagAttributes(tag).has(String(name || "").toLowerCase());
}

const relTokens = (tag) =>
  String(attr(tag, "rel") || "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

const tagsNamed = (markup, name) =>
  [...String(markup || "").matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((match) => match[0]);

const jsonLdBlocks = (html) =>
  [...String(html || "").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)]
    .filter((match) => String(attr(`<script ${match[1]}>`, "type") || "").toLowerCase() === "application/ld+json")
    .map((match) => match[2]);

function meta(head, key, value) {
  for (const match of String(head || "").matchAll(/<meta\b[^>]*>/gi)) {
    if (String(attr(match[0], key) || "").toLowerCase() === value) return attr(match[0], "content");
  }
  return null;
}

function metaAll(head, key, value) {
  const found = [];
  for (const match of String(head || "").matchAll(/<meta\b[^>]*>/gi)) {
    if (String(attr(match[0], key) || "").toLowerCase() !== value) continue;
    const content = String(attr(match[0], "content") || "").trim();
    if (content) found.push(content);
  }
  return found.length ? found.join(", ") : null;
}

function linkRel(head, rel) {
  const wanted = String(rel || "").toLowerCase();
  for (const match of String(head || "").matchAll(/<link\b[^>]*>/gi)) {
    if (relTokens(match[0]).includes(wanted)) return attr(match[0], "href");
  }
  return null;
}

function absolute(value, base) {
  try {
    return value ? new URL(value, base).href : null;
  } catch {
    return value || null;
  }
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

export { issuePatternKey };

function crawlKey(value) {
  const href = withoutHash(value);
  return new URL(href).pathname === "/" ? href : href.replace(/\/$/, "");
}

function pathLabel(url, startUrl) {
  const parsed = new URL(url);
  if (parsed.pathname === "/" && (!parsed.search || crawlKey(url) === crawlKey(startUrl))) return "home";
  return parsed.pathname || "page";
}

const BLOCK_TAG =
  /<\/?(?:p|div|li|ul|ol|dl|dt|dd|tr|table|h[1-6]|br|hr|section|article|header|footer|main|nav|aside|address|blockquote|form|fieldset|figure|figcaption|details|summary)\b[^>]*>/gi;

function blockText(markup) {
  return decodeEntities(stripTags(String(markup || "").replace(BLOCK_TAG, "\n")))
    .trim()
    .split(/\s*\n\s*/)
    .map((line) => line.replace(/\s+/g, " "))
    .filter(Boolean)
    .join(" ");
}

function stripTags(value) {
  return String(value || "").replace(/<[^>]*>/g, " ");
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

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
