/** @description The audit engine itself: createAuditEngine crawls, renders and inspects a site, then hands the facts to the rule families and finalizeReport. shared/audit-engine.js is its public entry point. */
import { SCORING_METHOD } from "../fix-patterns.js";
import { normalizeUrl, publicAuditUrlStatus } from "../audit-basics.js";
import { RULES_VERSION, stampRuleIds } from "../rule-ids.js";
import { crawlDepthSummary, normalizeCrawlLimit } from "../crawl-depth.js";
import {
  CRAWL_USER_AGENTS,
  EMPTY_CRAWL_SETTINGS,
  crawlScope,
  profiledBrowser,
  profiledFetch,
  requestProfile
} from "../crawl-settings.js";
import { parseExtractionRules } from "../custom-extraction.js";
import { buildCrawlIntelligence } from "../crawl-intelligence.js";
import { buildGrowthOpportunities } from "../growth-opportunities.js";
import { buildGeoReadinessAudit } from "../geo-readiness.js";
import { finalizeReport, scoreReport } from "./finalize-report.js";
import { buildRenderedCrawlScalePlan } from "../rendered-crawl-scale.js";
import { parseContentPolicy } from "../content-policy.js";
import { robotsAccess, rslLicenseOf } from "../robots-access.js";
import { indexabilityOf, indexabilitySummary, robotsRules } from "../site-audit-rules.js";
import { AXE_MAX_PAGES } from "../axe-rules.js";
import { gpcFileStatus, probeConsent } from "../consent-audit.js";
import { renderCoverage } from "../render-sampling.js";
import { servedErrorPage } from "../error-pages.js";
import { servedPageFailure } from "../check-failures.js";
import { buildSchemaSnippet, canonicalSnippet } from "../snippet-builders.js";
import { compactTechnicalFacts } from "../technical-rules.js";
import { createLinkPool, decodeCheckpoint, encodeCheckpoint } from "../crawl-checkpoint.js";
import { safeFetch } from "../url-safety.js";
import { severityRank } from "../text.js";
import { safeOrigin, withoutHash } from "../url.js";
import { DOCS, RENDER_TABS } from "./limits.js";
import {
  buildSocialSnippet,
  isLikelyHtmlUrl,
  isLocalhost,
  isSiteHomePage,
  landedAddress,
  memoized,
  pathLabel
} from "./page-helpers.js";
import { buildFindings } from "./rules/index.js";
import { shouldRunPageSpeed } from "./pagespeed.js";
import { buildRepairBrief } from "./repair-brief.js";
import { CRAWLER_AGENT, cachedHostCheck, createCrawlPolicy, createTabPool, pathSection } from "./crawl.js";
import { SYSTEM_CLOCK, installRenderRequestGuard } from "./render-page.js";
import { createFetchers } from "./fetchers.js";
import { createSiteProbes } from "./probes.js";
import { createSiteCrawler } from "./crawl-site.js";
import {
  addLocalBusinessSections,
  addSuppliedDataSections,
  annotatePages,
  appendSiteFindings,
  reportAdopter,
  siteLevelFindings
} from "./report-stages.js";
import {
  PAGESPEED_TOP_PAGES,
  collectPerformanceInsights,
  collectTopPagePerformance,
  fetchPageSpeedInsights,
  pageSpeedWithin
} from "./performance.js";
import { checkDeclaredImages, isHttpResourceUrl } from "./resources.js";

import { addCrawlWarnings, addPageQualitySections, buildBaseReport, discoveryFileSummary } from "./report-sections.js";
import { normalizeCompetitorUrlsList, startSideTasks, startSiteFetches } from "./site-requests.js";
import { addCompetitorSections, addSiteProbeSections } from "./site-sections.js";
import { runLinkAndLocalAudits } from "./link-local-audits.js";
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
    const crawl = await crawlStage(inputUrl, options, shared);
    if (crawl.done) return crawl.done;
    return reportStage(crawl);
  }

  /** @description Starts the crawl and everything that runs beside it, waits for the crawled pages, and returns them with the pending side results. A checkpoint or an error start page comes back as done. */
  async function crawlStage(inputUrl, options, shared) {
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

    const {
      robotsPending,
      sitemapPending,
      llmsPending,
      notFoundProbeUrl,
      notFoundProbePending,
      skipSiteProbes,
      variantProbesPending
    } = startSiteFetches({ appOrigin, fetchText, options, origin, startUrl, startedAt });

    const pageSpeedOptions = {
      pageSpeed: options.pageSpeed,
      pageSpeedApiKey: pagespeedApiKey,
      pageSpeedFetcher: options.pageSpeedFetcher,
      pageSpeedSleep: options.pageSpeedSleep,
      disabled: pagespeedDisabled
    };
    const pageSpeedPending = pageSpeedWithin(
      Promise.resolve(browserPending).then(
        () =>
          shouldRunPageSpeed(startUrl, pageSpeedOptions)
            ? fetchPageSpeedInsights(fetchImpl, startUrl, pageSpeedOptions).then(
                (raw) => ({ raw }),
                (error) => ({ error })
              )
            : null,
        () => null
      ),
      options.pageSpeedWaitMs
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

    const { siteHomePending, consentPending, inventoryPending, competitorSitemapsPending, browserReleased } =
      startSideTasks({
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
      });
    let pages;
    let validated;
    let failedPages;
    try {
      const crawl = await crawlPending;
      if (crawl.checkpoint) {
        const competitors = await competitorsPending;
        await browserReleased;
        return {
          done: { checkpoint: encodeCheckpoint({ ...crawl.checkpoint, competitors, startedAt, siteOrigin: origin }) }
        };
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
      return {
        done: servedErrorReport({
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
        })
      };
    }
    return {
      browserReleased,
      checkUrl,
      clientRedirects,
      competitorSitemapsPending,
      competitorsPending,
      consentPending,
      crawlSettings,
      extractionRules,
      failedPages,
      inventoryPending,
      llmsPending,
      maxPages,
      notFoundProbePending,
      notFoundProbeUrl,
      options,
      origin,
      pageSpeedFor,
      pageSpeedOptions,
      pageSpeedPending,
      pages,
      policyRules,
      robotsAgent,
      robotsPending,
      robotsRedirects,
      robotsSkipped,
      siteHomePending,
      sitemapPending,
      skipSiteProbes,
      startUrl,
      startedAt,
      tabs,
      validated,
      variantProbesPending
    };
  }

  /** @description Turns a finished crawl into the report: findings, score, warnings and every section, then the repair brief. */
  async function reportStage({
    browserReleased,
    checkUrl,
    clientRedirects,
    competitorSitemapsPending,
    competitorsPending,
    consentPending,
    crawlSettings,
    extractionRules,
    failedPages,
    inventoryPending,
    llmsPending,
    maxPages,
    notFoundProbePending,
    notFoundProbeUrl,
    options,
    origin,
    pageSpeedFor,
    pageSpeedOptions,
    pageSpeedPending,
    pages,
    policyRules,
    robotsAgent,
    robotsPending,
    robotsRedirects,
    robotsSkipped,
    siteHomePending,
    sitemapPending,
    skipSiteProbes,
    startUrl,
    startedAt,
    tabs,
    validated,
    variantProbesPending
  }) {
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

    annotatePages(pages, robots);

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
    const report = buildBaseReport({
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
    });
    scoreReport(report, findings, scoring);

    addCrawlWarnings(report, {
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
    });

    const [backlinkAudit, localSeoAudit] = await runLinkAndLocalAudits({
      allowLocalAudits,
      fetchImpl,
      options,
      privateDnsGuard,
      report,
      startUrl
    });
    report.crawlInventory = crawlInventory;
    const { addRepairs, adopt } = reportAdopter(report, scoring);
    delete report.crawlInventory.urls;

    const siteProbes = await siteProbesPending;
    const consentProbe = await consentPending;
    if (consentProbe) report.consent = consentProbe;
    const { imageProbes } = await addSiteProbeSections(report, {
      allowLocalAudits,
      fetchImpl,
      homeFirst,
      pages,
      probeImageMetadata,
      siteProbes,
      skipSiteProbes,
      youtubeApiKey
    });
    const { localSeoPack, localDepth, serviceCity, marketAuthority, multiLocation } = await addLocalBusinessSections(
      report,
      {
        checkUrl,
        clock,
        options,
        pages,
        startUrl
      }
    );
    const { contentPolicy, qualityAudit, buyingPsychology } = addPageQualitySections(report, {
      imageProbes,
      options,
      origin,
      pages,
      policyRules
    });
    const rslUrl = skipSiteProbes ? "" : rslLicenseOf(robots?.ok ? robots.body : "")[0];
    const rslProbe = rslUrl ? await fetchText(rslUrl, { anyType: true }).catch(() => null) : null;
    const siteFindings = siteLevelFindings({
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
    });
    compactTechnicalFacts(pages);
    if (siteFindings.length) {
      findings = appendSiteFindings(findings, siteFindings);
      scoreReport(report, findings, scoring);
    }
    report.indexability = indexabilitySummary(pages);

    const renderedCrawlScale = buildRenderedCrawlScalePlan(report, report.crawlInventory, {
      renderedCrawlTarget: options.renderedCrawlTarget || options.crawlScaleTarget
    });
    adopt("renderedCrawlScale", renderedCrawlScale);
    adopt("crawlIntelligence", buildCrawlIntelligence(report, report.crawlInventory));

    await addCompetitorSections(report, {
      browserReleased,
      competitorSitemapsPending,
      competitorsPending,
      inventoryUrls,
      pages,
      startUrl,
      startedAt
    });

    adopt("backlinkAudit", backlinkAudit);
    adopt("localSeoAudit", localSeoAudit);

    findings = addSuppliedDataSections(report, {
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
    });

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

function localAuditUrlStatus(value) {
  return isHttpResourceUrl(value) && isLocalhost(new URL(value).hostname) ? { ok: true } : publicAuditUrlStatus(value);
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

export const clampPageLimit = (value) => normalizeCrawlLimit(value);
