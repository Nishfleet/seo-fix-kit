/** @description The stages of auditUrl that turn crawl results into report sections: the repair-plan adopter, the local-business sections, the site-wide findings list and the sections built from data the caller supplied (Search Console, rank tracking, ads accounts and the like). Each stage takes what it reads by name. */
import { stampRuleIds } from "../rule-ids.js";
import { presenceFindings } from "../presence-rules.js";
import { skillpackFindings } from "../skillpack-rules.js";
import { carouselFindings } from "../carousel-rules.js";
import { regionFindings } from "../region-rules.js";
import { cacheFindings, scrollPaginationFindings, shopifyThinPageFindings } from "../cache-scroll-rules.js";
import { emailObfuscationFindings } from "../cloudflare-rules.js";
import { buildPageSerpInsights } from "../serp-insights.js";
import { buildAiAnswerReadiness } from "../ai-answer-readiness.js";
import { buildKeywordRankAudit } from "../keyword-rank-audit.js";
import { buildContentRefresh, contentRefreshRepairs } from "../content-refresh.js";
import { gateGoldenPages } from "../golden-pages.js";
import { searchOpportunityRepairs, unseenCrawledPages } from "../search-opportunities.js";
import { googleListingFindings, pickListing } from "../google-listing-rules.js";
import { multiLocationAudit, storeLocatorFindings, uncrawledLocationUrls, urlKey } from "../multi-location.js";
import { buildLocalDepth, reviewGatingFindings, serviceAreaFindings } from "../local-depth.js";
import { reviewRequestKit } from "../review-requests.js";
import { GOOGLE_UPDATES, updateImpact } from "../google-updates.js";
import { categoryFindings, offerFindings, serviceCityAudit } from "../local-offers.js";
import { authorityTarget, authorityTargetFindings } from "../authority-target.js";
import { buildConsentGap, consentCrawlSignals } from "../consent-gap.js";
import { buildPaidAds, paidAdsFindings } from "../paid-ads.js";
import { buildLocalSeoPack } from "../local-seo-pack.js";
import { cruxHistoryFindings } from "../crux-history.js";
import { buildPlatformSeoAudit } from "../platform-seo-audit.js";
import { mergeRepairPlans, scoreReport } from "./finalize-report.js";
import { indexabilityOf, internalLinkScores, robotsRules, siteRuleFindings } from "../site-audit-rules.js";
import { platformFindings } from "../platform-rules.js";
import { mediaAppFindings } from "../media-app-rules.js";
import { axeFindings } from "../axe-rules.js";
import { navFindings } from "../nav-rules.js";
import { securityFindings } from "../security-audit.js";
import { personalDataFindings } from "../personal-data.js";
import { seoSpamFindings } from "../seo-spam-rules.js";
import { pinterestClaimFindings } from "../pinterest.js";
import { jsSecretFindings } from "../js-secrets.js";
import { consentFindings } from "../consent-audit.js";
import { speedFindings } from "../speed-rules.js";
import { coverageFindings } from "../coverage-rules.js";
import { searchForecast } from "../proof-forecast.js";
import { buildStoreMarkupAudit, storeMarkupFindings } from "../store-markup.js";
import {
  buildVerticalAudit,
  discoverNewsFindings,
  summarizeDiscoverNews,
  verticalFindings
} from "../vertical-rules.js";
import { buildVisualSearch } from "../visual-search.js";
import { entityFindings, webRiskFindings } from "../entity-rules.js";
import { hygieneFindings } from "../hygiene-rules.js";
import { siteNameFindings } from "../site-name-rules.js";
import { schemaVocabFindings } from "../schema-vocab-rules.js";
import { complianceFindings } from "../compliance-rules.js";
import { aiActFindings } from "../ai-act-rules.js";
import { technicalFindings } from "../technical-rules.js";
import { experienceFindings, siteSignalFindings } from "../site-signal-rules.js";
import { sitemapFindings } from "../sitemap-rules.js";
import { writingFindings } from "../writing-rules.js";
import { parityFindings } from "../parity-rules.js";
import { backgroundImageFindings } from "../background-image-rules.js";

/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").AuditFinding} AuditFinding */
/** @typedef {import("./report-types").AuditReport} AuditReport */
/** @typedef {import("./types").AuditClock} AuditClock */
/** @typedef {import("./types").FetchedText} FetchedText */
/** @typedef {import("../gbp-status.js").ListingStatusRow} ListingStatusRow */
/** @typedef {import("./types").RepairPlanItem} RepairPlanItem */
/** @typedef {import("./types").UrlChecker} UrlChecker */
/** @typedef {import("../vertical-rules.js").ImageProbe} ImageProbe */
/** @typedef {import("./crawl-site.js").ClientRedirect} ClientRedirect */
/** @typedef {import("./report-types").SiteProbes} SiteProbes */
/** @typedef {import("./report-types").StageOptions} StageOptions */
/** @typedef {import("./report-types").AdoptedSections} AdoptedSections */
/** @typedef {import("./types").AddressedPage} AddressedPage */
/** @typedef {NonNullable<Awaited<ReturnType<typeof import("./site-requests.js").startSideTasks>["inventoryPending"]>>} CrawlInventory */
/** @typedef {ReturnType<typeof import("./report-sections.js").addPageQualitySections>} QualitySections */
/** @typedef {Awaited<ReturnType<typeof addLocalBusinessSections>>} LocalSections */

/** @description Returns addRepairs, which folds extra repairs into the report and its score inputs, and adopt, which stores a ready section on the report and folds in its repairs. @param {AdoptedSections & { repairPlan: RepairPlanItem[] }} report @param {{ extraRepairs: RepairPlanItem[][] }} scoring */
export function reportAdopter(report, scoring) {
  /** @param {RepairPlanItem[] | null | undefined} repairs */
  const addRepairs = (repairs) => {
    if (!repairs) return;
    scoring.extraRepairs.push(repairs);
    report.repairPlan = mergeRepairPlans(report.repairPlan, repairs);
  };
  /** @type {AdoptedSections} */
  const sections = report;
  /** @template {keyof AdoptedSections} K @param {K} key @param {NonNullable<AdoptedSections[K]>} result */
  const adopt = (key, result) => {
    if (result.status !== "ready") return false;
    sections[key] = result;
    addRepairs(result.repairOpportunities);
    return true;
  };
  return { addRepairs, adopt };
}

/** @description Builds the local-business sections (local pack, local depth, service city, authority target, update impact, multi-location), stores them on the report and returns the ones whose findings join the site list. @param {AuditReport} report @param {{ checkUrl: UrlChecker, clock: AuditClock, options: StageOptions, pages: AuditPage[], startUrl: string }} context */
export async function addLocalBusinessSections(report, { checkUrl, clock, options, pages, startUrl }) {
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
  return { localSeoPack, localDepth, serviceCity, marketAuthority, multiLocation };
}

/** @description Lists every site-wide finding from the crawled pages, the site probes and the sections built before it. @param {Pick<QualitySections, "buyingPsychology" | "contentPolicy" | "qualityAudit"> & Pick<LocalSections, "localDepth" | "localSeoPack" | "marketAuthority" | "multiLocation" | "serviceCity"> & { clientRedirects: ClientRedirect[], clock: AuditClock, consentProbe: Parameters<typeof consentFindings>[0], crawlInventory: CrawlInventory, home: AuditPage, homeFirst: AuditPage[], imageProbes: (ImageProbe | null)[], inventoryUrls: import("../crawl-inventory.js").InventoryUrl[], maxPages: number, notFoundProbe: FetchedText | null, options: StageOptions, pages: AddressedPage[], performance: NonNullable<Parameters<typeof skillpackFindings>[0]>["performance"], robots: FetchedText | null, rslProbe: FetchedText | null, siteHome: AuditPage | null, siteProbes: SiteProbes, sitemapUrls: string[], startUrl: string }} sources */
export function siteLevelFindings({
  buyingPsychology,
  clientRedirects,
  clock,
  consentProbe,
  contentPolicy,
  crawlInventory,
  home,
  homeFirst,
  imageProbes,
  inventoryUrls,
  localDepth,
  localSeoPack,
  marketAuthority,
  maxPages,
  multiLocation,
  notFoundProbe,
  options,
  pages,
  performance,
  qualityAudit,
  robots,
  rslProbe,
  serviceCity,
  siteHome,
  siteProbes,
  sitemapUrls,
  startUrl
}) {
  return [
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
}

/** @description Adds the sections built from data the caller supplied, and returns the findings list with any AI-answer findings added. @param {AuditReport} report @param {ReturnType<typeof reportAdopter> & { allowLocalAudits: boolean, clock: AuditClock, findings: AuditFinding[], imageProbes: (ImageProbe | null)[], inventoryUrls: import("../crawl-inventory.js").InventoryUrl[], options: StageOptions, pages: AddressedPage[], robots: FetchedText | null, scoring: Parameters<typeof scoreReport>[2], siteProbes: SiteProbes, startUrl: string }} context */
export function addSuppliedDataSections(
  report,
  {
    addRepairs,
    adopt,
    allowLocalAudits,
    clock,
    findings,
    imageProbes,
    inventoryUrls,
    options,
    pages,
    robots,
    scoring,
    siteProbes,
    startUrl
  }
) {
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
  const suppliedOpportunities = options.searchOpportunities;
  const opportunitiesReady = suppliedOpportunities?.status === "ready";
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
      ...suppliedOpportunities,
      unseenCrawledPages: unseenCrawledPages(pages, options.searchConsolePageKeys),
      goldenPages: gateGoldenPages(suppliedOpportunities.goldenPages, pages)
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
  return findings;
}

/** @param {ClientRedirect[]} [hops] */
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

/** @param {AuditPage} page */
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

/** @param {StageOptions} options @param {string} startUrl */
function listedBusiness(options, startUrl) {
  const business = options.googleListings?.business;
  if (!business?.checked) return null;
  return pickListing(business.locations || [], new URL(startUrl).hostname).listing || null;
}

/** @param {StageOptions} options */
function listingStatuses(options) {
  const business = options.googleListings?.business;
  if (!business?.checked) return [];
  return (business.locations || [])
    .map((location) => location.profileStatus)
    .filter(
      /** @type {(status: ListingStatusRow | null | undefined) => status is ListingStatusRow} */ (
        (status) => Boolean(status)
      )
    );
}

/** @param {StageOptions} options @param {string} startUrl @param {AuditPage[]} pages @param {UrlChecker} checkUrl @param {number} now */
async function multiLocationFor(options, startUrl, pages, checkUrl, now) {
  const business = options.googleListings?.business;
  if (!business?.checked) return null;
  const host = new URL(startUrl).hostname;
  const urls = uncrawledLocationUrls(business.locations || [], host, pages);
  const probes = new Map(
    await Promise.all(
      urls.map(async (url) => /** @type {const} */ ([urlKey(url), await checkUrl(url).catch(() => null)]))
    )
  );
  for (const [key, value] of probes) if (!value) probes.delete(key);
  return multiLocationAudit({
    locations: business.locations || [],
    host,
    pages,
    probes: /** @type {Map<string, import("./types").UrlCheckResult>} the loop above deleted every empty probe */ (
      probes
    ),
    now
  });
}

/** @description Marks each crawled page with its indexability under robots.txt and its internal link scores. @param {AuditPage[]} pages @param {FetchedText | null} robots */
export function annotatePages(pages, robots) {
  const crawlRobotsRules = robotsRules(robots);
  const linkScores = internalLinkScores(pages);
  pages.forEach((page, position) => {
    page.indexability = indexabilityOf(page, crawlRobotsRules);
    page.linkScore = linkScores[position].score;
    page.inlinks = linkScores[position].inlinks;
    page.contentInlinks = linkScores[position].contentInlinks;
  });
}

/** @description Appends the site-wide findings to the page findings, numbering their ids after the existing ones and stamping their rule ids. @param {AuditFinding[]} findings @param {AuditFinding[]} siteFindings */
export function appendSiteFindings(findings, siteFindings) {
  return [
    ...findings,
    ...stampRuleIds(
      siteFindings.map((finding, position) => ({
        id: `${finding.type}-${findings.length + position + 1}`,
        confidence: "verified",
        ...finding
      }))
    )
  ];
}
