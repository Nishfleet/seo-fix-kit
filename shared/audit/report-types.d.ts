/** @description Shapes of the audit report auditUrl builds and of the audit options its report stages read. They live apart from types.d.ts because they name the engine modules, which the browser app never loads. */

import type { ListedGoogleListings } from "./types";

/** @description What the site probes return for one audit. */
export type SiteProbeResults = Awaited<
  ReturnType<ReturnType<typeof import("./probes.js").createSiteProbes>["probeSite"]>
>;

/** @description What the report stages read from the site probes. An audit that skips the probes has only a few of them, with no AI crawler reach. */
export type SiteProbes = Partial<Omit<SiteProbeResults, "aiReach">> & { aiReach?: SiteProbeResults["aiReach"] | null };

/** @description A data set the caller supplied that the report stores as it came, once it is ready. */
export interface SuppliedSection {
  status?: string;
  [field: string]: unknown;
}

/** @description The local rank grid the caller supplied, as every local section reads it. */
export type SuppliedRankGrid = import("../local-depth.js").RankGrid &
  import("../local-seo-pack.js").PackGrid &
  import("../authority-target.js").AuthorityGrid &
  import("../local-offers.js").OfferGrid &
  NonNullable<NonNullable<Parameters<typeof import("../review-requests.js").reviewRequestKit>[0]>["grid"]>;

/** @description The rank tracking data the caller supplied, as the authority target, SERP insights and forecast read it. */
export type SuppliedRankTracking = import("../authority-target.js").AuthorityRankTracking &
  NonNullable<Parameters<typeof import("../serp-insights.js").buildPageSerpInsights>[0]> &
  import("../proof-forecast.js").ForecastRankTracking;

/** @description The Search Console and analytics totals the caller supplied, with the update-window clicks the update impact reads. */
export type SuppliedSearchPerformance = import("../search-data.js").SearchPerformance & {
  totals?: { sessions?: number };
  updateClicks?: Record<string, import("../google-updates.js").ClickWindow> | null;
};

/** @description One keyword row the caller supplied, from Search Console or a rank tracker. */
export type SuppliedKeywordRow = import("../paid-ads.js").KeywordRow & { source?: string };

/** @description The audit options the report stages read: data the caller supplied from connected accounts and earlier audits. */
export interface StageOptions {
  localRankGrid?: SuppliedRankGrid | null;
  localCitations?: import("../local-seo-pack.js").LocalCitations | null;
  localSeo?: import("../local-seo-pack.js").PackLocalSeo & Record<string, unknown>;
  localDepth?: {
    previous?: NonNullable<Parameters<typeof import("../local-depth.js").buildLocalDepth>[0]>["previous"];
    history?: (import("../local-depth.js").DepthHistoryRow & import("../google-updates.js").LocalSnapshot)[];
    aiAnswers?: import("../local-depth.js").AiAnswers | null;
  } | null;
  googleListings?: ListedGoogleListings | null;
  rankTracking?: SuppliedRankTracking | null;
  keywordVolumes?:
    (import("../keyword-volume.js").KeywordVolumes & { rows?: import("../authority-target.js").VolumeRow[] }) | null;
  keywordIdeas?: import("../paid-ads.js").KeywordIdeas | null;
  linkProfile?: SuppliedSection | null;
  googleUpdates?: NonNullable<Parameters<typeof import("../google-updates.js").updateImpact>[0]>["updates"];
  searchPerformance?: SuppliedSearchPerformance | null;
  previousCacheStates?: import("../cache-scroll-rules.js").CacheStateRow[];
  cruxHistory?: import("../crux-history.js").CruxHistoryReport | null;
  siteProfile?: { businessSize?: string } | null;
  storePriceHistory?: import("../store-markup.js").PriceRow[];
  previousVerticalPages?: NonNullable<
    Parameters<typeof import("../vertical-rules.js").verticalFindings>[0]
  >["previousPages"];
  discoverNews?: import("../vertical-rules.js").DiscoverNewsFeed | null;
  webRisk?: import("../entity-rules.js").WebRiskResult;
  importHistory?: SuppliedSection | null;
  bingOrganic?: SuppliedSection | null;
  keywordRows?: SuppliedKeywordRow[];
  keywordRankRows?: SuppliedKeywordRow[];
  allowPrivateKeywordRows?: boolean;
  searchOpportunities?: ReturnType<typeof import("../search-opportunities.js").buildSearchOpportunities> | null;
  searchConsolePageKeys?: Set<string> | null;
  adsAccount?: { status?: string } | null;
  microsoftAdsAccount?: { status?: string } | null;
  openaiAdsAccount?: { status?: string } | null;
  visualSearch?: import("../visual-search.js").VisualSearchFeed | null;
  consentGapData?: import("../consent-gap.js").ConsentGapData | null;
}

/** @description A section with its findings moved to the site findings list, so the stored copy may drop them. */
type WithoutFindings<T extends { findings?: unknown }> = Omit<T, "findings"> & { findings?: T["findings"] };

/** @description The sections the report adopts when they come back ready, folding in their repairs. */
export interface AdoptedSections {
  keywordRankAudit?: ReturnType<typeof import("../keyword-rank-audit.js").buildKeywordRankAudit>;
  platformSeoAudit?: ReturnType<typeof import("../platform-seo-audit.js").buildPlatformSeoAudit>;
  aiAnswerReadiness?: ReturnType<typeof import("../ai-answer-readiness.js").buildAiAnswerReadiness>;
  renderedCrawlScale?: ReturnType<typeof import("../rendered-crawl-scale.js").buildRenderedCrawlScalePlan>;
  crawlIntelligence?: ReturnType<typeof import("../crawl-intelligence.js").buildCrawlIntelligence>;
  backlinkAudit?: Awaited<ReturnType<typeof import("./link-local-audits.js").runLinkAndLocalAudits>>[0];
  localSeoAudit?: Awaited<ReturnType<typeof import("./link-local-audits.js").runLinkAndLocalAudits>>[1];
  geoReadiness?: ReturnType<typeof import("../geo-readiness.js").buildGeoReadinessAudit>;
}

/** @description The sections the report stages add from the local business data and the data the caller supplied. */
export interface StageSections extends AdoptedSections {
  localSeoPack?: NonNullable<ReturnType<typeof import("../local-seo-pack.js").buildLocalSeoPack>>;
  localDepth?: NonNullable<ReturnType<typeof import("../local-depth.js").buildLocalDepth>>;
  serviceCity?: WithoutFindings<NonNullable<ReturnType<typeof import("../local-offers.js").serviceCityAudit>>>;
  authorityTarget?: NonNullable<ReturnType<typeof import("../authority-target.js").authorityTarget>>;
  updateImpact?: ReturnType<typeof import("../google-updates.js").updateImpact>;
  multiLocation?: WithoutFindings<NonNullable<ReturnType<typeof import("../multi-location.js").multiLocationAudit>>>;
  keywordVolumes?: NonNullable<StageOptions["keywordVolumes"]>;
  keywordIdeas?: NonNullable<StageOptions["keywordIdeas"]>;
  linkProfile?: SuppliedSection;
  rankTracking?: SuppliedRankTracking;
  serpInsights?: NonNullable<ReturnType<typeof import("../serp-insights.js").buildPageSerpInsights>>;
  localRankGrid?: SuppliedRankGrid;
  reviewRequest?: NonNullable<ReturnType<typeof import("../review-requests.js").reviewRequestKit>>;
  cruxHistory?: import("../crux-history.js").CruxHistoryReport;
  importHistory?: SuppliedSection;
  paidAds?: ReturnType<typeof import("../paid-ads.js").buildPaidAds>;
  storeMarkup?: ReturnType<typeof import("../store-markup.js").buildStoreMarkupAudit>;
  verticalAudit?: ReturnType<typeof import("../vertical-rules.js").buildVerticalAudit>;
  visualSearch?: ReturnType<typeof import("../visual-search.js").buildVisualSearch>;
  searchPerformance?: SuppliedSearchPerformance;
  bingOrganic?: SuppliedSection;
  consentGap?: NonNullable<ReturnType<typeof import("../consent-gap.js").buildConsentGap>>;
  searchOpportunities?: import("../search-opportunities.js").SearchOpportunities;
  searchForecast?: ReturnType<typeof import("../proof-forecast.js").searchForecast>;
  contentRefresh?: ReturnType<typeof import("../content-refresh.js").buildContentRefresh>;
}

/** @description The crawl inventory as the report keeps it: the sitemap summary without the full URL list. */
type ReportInventory = NonNullable<
  Awaited<ReturnType<typeof import("./site-requests.js").startSideTasks>["inventoryPending"]>
>;

/** @description The sections auditUrl adds itself, besides the ones the report stages add. */
export interface EngineSections {
  crawlInventory?: ReportInventory;
  consent?: NonNullable<Awaited<ReturnType<typeof import("../consent-audit.js").probeConsent>>>;
  indexability?: ReturnType<typeof import("../site-audit-rules.js").indexabilitySummary>;
  growthOpportunities?: ReturnType<typeof import("../growth-opportunities.js").buildGrowthOpportunities>;
  hostedPlatform?: import("./types").HostedPlatform;
  projectedScore?: ReturnType<typeof import("../score-gains.js").projectedScore>;
  rulesVersion?: typeof import("../rule-ids.js").RULES_VERSION;
  scoringMethod?: typeof import("../fix-patterns.js").SCORING_METHOD;
}

/** @description The sections the site probes and competitor audits add (YouTube embeds, brand authority, competitor benchmark and playbook). */
type SiteSections = Omit<
  import("./site-sections.js").SectionReport,
  keyof import("../competitor-benchmark.js").BenchmarkReport | "warnings" | "crawlerAccess"
>;

/** @description The audit report auditUrl builds: the base report from the crawl, scored, with every section the stages add. Sections a stage has not reached yet are missing. */
export type AuditReport = ReturnType<typeof import("./report-sections.js").buildBaseReport> &
  Omit<Parameters<typeof import("./report-sections.js").addCrawlWarnings>[0], "warnings"> &
  Parameters<typeof import("./report-sections.js").addPageQualitySections>[0] &
  SiteSections &
  StageSections &
  EngineSections;
