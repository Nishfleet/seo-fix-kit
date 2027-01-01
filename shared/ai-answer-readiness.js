import { cloudflareInsightsNotice } from "./cloudflare-insights.js";
import { hasNoindex } from "./robots-directives.js";
import { addAgentReadinessRepairs, agentReadinessCheck, agentReadinessPenalty } from "./agent-readiness.js";
import { addAgentJobRepairs, agentJobsCheck, agentJobsPenalty } from "./agent-jobs.js";
import {
  addAgentToolQualityRepairs,
  agentToolQualityCheck,
  agentToolQualityPenalty,
  collectAgentTools
} from "./agent-tool-quality.js";
import {
  articleMeta,
  brandGroups,
  brandKey,
  brandNames,
  claimSentences,
  contentTokens,
  entityAliases,
  entityNames,
  factCount,
  FAN_OUT_LIMITS,
  fanOutCoverage,
  hasByline,
  hasVisibleDate,
  looksLikeArticle,
  planPrices,
  queryCoverage,
  sameBrand,
  schemaNodes,
  sourceLinks,
  unsupportedSuperlatives
} from "./aeo-signals.js";
import { hasPriceText } from "./page-content-rules.js";
import { cleanText, clipAtWord } from "./text.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {import("./audit/types").StaticPageFacts} StaticPageFacts */
/** @typedef {import("./audit/types").RepairPageRef} RepairPageRef */
/** @typedef {import("./audit/types").ReadinessRepairInput} ReadinessRepairInput */
/** @typedef {import("./audit/types").AddReadinessRepair} AddReadinessRepair */
/** @typedef {import("./agent-readiness.js").AgentProbes} AgentProbes */
/** @typedef {import("./agent-readiness.js").AgentReadiness} AgentReadiness */
/** @typedef {import("./agent-tool-quality.js").AgentToolQuality} AgentToolQuality */
/** @typedef {import("./agent-jobs.js").AgentJobs} AgentJobs */
/** @typedef {NonNullable<ReturnType<typeof import("./robots-access.js").robotsAccess>>} RobotsAccess */
/** @typedef {ReturnType<typeof import("./robots-access.js").sectionBlocks>[number]} SectionBlock */
/** @typedef {{ agent: string, product?: string, purpose?: string, rule?: string }} BlockedBot */
/** @typedef {{ origin: string, blocked: BlockedBot[] }} SubdomainBlock */
/** @typedef {{ agent: string, status?: number | null, url: string, wall?: string, redirectedTo?: string, price?: string }} FirewallRow */
/** @typedef {Partial<RobotsAccess> & { sections?: SectionBlock[], subdomains?: SubdomainBlock[], firewall?: FirewallRow[], firewallBaselineStatus?: number | null, agents?: Partial<AgentProbes> }} CrawlerAccess */
/** @typedef {{ ok?: boolean, html?: boolean, status?: number | null, url?: string, contentType?: string, content_type?: string, contentLength?: number, content_length?: number, body?: string, bodySample?: string, body_sample?: string, error?: string }} DiscoveryFileInput */
/** @typedef {{ status?: string, summary?: { sitemapsFetched?: number, urlsDiscovered?: number, urlsWithLastmod?: number, topLastmodShare?: number, topLastmodDate?: string } }} InventorySummary */
/** @typedef {Record<string, unknown>} TrafficRow */
/** @typedef {AuditPage & { ok?: boolean, rendered?: RenderedPageFacts & { ok?: boolean }, static?: StaticPageFacts & { ok?: boolean } }} ReadinessSourcePage */
/** @typedef {{ pages?: ReadinessSourcePage[], url?: string, scannedAt?: string, llmsTxt?: DiscoveryFileInput, llms_txt?: DiscoveryFileInput, keywordRankAudit?: { rows?: TrafficRow[] }, keyword_rank_audit?: { rows?: TrafficRow[] }, keywordRows?: TrafficRow[], keyword_rows?: TrafficRow[], crawlInventory?: InventorySummary | null, crawl_inventory?: InventorySummary | null, crawlerAccess?: CrawlerAccess | null, siteHome?: { agentHead?: { describedBy?: string, markdownAlternate?: string } | null } | null }} ReadinessReport */
/** @typedef {{ llmsTxt?: DiscoveryFileInput, keywordRows?: TrafficRow[], keywordRankRows?: TrafficRow[], crawlerAccess?: CrawlerAccess | null, now?: string }} ReadinessOptions */
/** @typedef {ReturnType<typeof pageEvidenceRows>[number]} EvidenceRow */
/** @typedef {ReturnType<typeof pageSummary>} PageSummary */
/** @typedef {ReturnType<typeof buildTrafficIndex>} TrafficIndex */
/** @typedef {{ url?: unknown, pageUrl?: unknown }} TrafficPage */
/** @typedef {{ contentDepth: ReturnType<typeof contentDepthCheck>, structuredData: ReturnType<typeof structuredDataCheck>, sourceClarity: ReturnType<typeof sourceClarityCheck>, answerStructure: ReturnType<typeof answerStructureCheck>, discoveryFiles: ReturnType<typeof discoveryFilesCheck>, crawlerAccess: ReturnType<typeof crawlerAccessCheck>, agentReadiness?: Partial<AgentReadiness>, agentToolQuality?: AgentToolQuality, agentJobs?: AgentJobs } & ReturnType<typeof aeoChecks>} ReadinessChecks */
/** @typedef {ReadinessRepairInput & { priority: number, confidence: string, estimatedEffort: string, workType: string, source: string, affectedPages: RepairPageRef[], pageUrl: string, pageLabel: string }} ReadinessRepair */
/** @typedef {{ url: string, label?: string, seed?: string, source?: string, error?: string, onPage?: unknown, questions?: string[] }} FanOutAnswer */
/** @typedef {ReturnType<typeof buildAiAnswerReadiness>} AiAnswerReadiness */

export const AEO_LIMITS = Object.freeze({
  jsMinRenderedWords: 150,
  jsStaticShare: 0.4,
  minUnsupportedClaims: 2,
  articleMinWords: 400,
  staleArticleDays: 730,
  minClaimsNeedingSources: 2,
  queryMinCoverage: 0.5,
  queryRowsPerPage: 10,
  minMissingQueries: 2,
  sitemapMinUrls: 10,
  sitemapMinLastmodShare: 0.5,
  sitemapSameDateShare: 90,
  leadMinPageWords: 250
});
const DAY_MS = 86_400_000;

const HELPFUL_SCHEMA_TYPES = new Set([
  "article",
  "blogposting",
  "breadcrumblist",
  "faqpage",
  "howto",
  "localbusiness",
  "organization",
  "product",
  "service",
  "softwareapplication"
]);

const HELPFUL_SCHEMA_SUBTYPES =
  /(?:article|posting|business|service|store|restaurant|contractor|agent|dentist|plumber|electrician|locksmith|repair|company|painter|pestcontrol|clinic|physician|hotel|bakery|cafeorcoffeeshop|application)$/;

/** @param {string} type */
const isHelpfulSchemaType = (type) => HELPFUL_SCHEMA_TYPES.has(type) || HELPFUL_SCHEMA_SUBTYPES.test(String(type));

const QUESTION_PATTERNS = [
  /\?$/,
  /\bfaq\b/i,
  /\bfrequently asked\b/i,
  /\bhow (do|does|to|much|many)\b/i,
  /\bwhat (is|are|does|do)\b/i,
  /\bwhy (does|do|is|are)\b/i,
  /\bwhen (should|do|does|is)\b/i
];

/** @param {FirewallRow} row */
function firewallRowText(row) {
  if (row.redirectedTo) return `${row.agent} got redirected to ${row.redirectedTo}`;
  if (row.wall) return `${row.agent} got ${row.wall} (HTTP ${row.status})`;
  if (!row.status) return `${row.agent} got no answer (the connection was dropped)`;
  if (row.status === 402) return `${row.agent} got 402, a pay-per-crawl charge${row.price ? ` of ${row.price}` : ""}`;
  return `${row.agent} got ${row.status}`;
}

/** @param {ReadinessReport} [report] @param {ReadinessOptions} [options] */
export function buildAiAnswerReadiness(report = {}, options = {}) {
  const pages = pageEvidenceRows(report.pages || []);
  if (!pages.length) {
    return {
      status: /** @type {const} */ ("skipped"),
      source: "ai-answer-readiness-proof",
      note: "AI Answer Readiness needs at least one loaded page to check. It does not sample AI engines or monitor citations.",
      summary: { pagesChecked: 0, repairOpportunityCount: 0 },
      checks: {},
      findings: [],
      repairOpportunities: []
    };
  }

  const llmsTxt = normalizeDiscoveryFile(options.llmsTxt || report.llmsTxt || report.llms_txt);
  const trafficIndex = buildTrafficIndex(
    options.keywordRows ||
      options.keywordRankRows ||
      report.keywordRankAudit?.rows ||
      report.keyword_rank_audit?.rows ||
      []
  );
  /** @type {ReadinessChecks} */
  const checks = {
    contentDepth: contentDepthCheck(pages),
    structuredData: structuredDataCheck(pages),
    sourceClarity: sourceClarityCheck(pages),
    answerStructure: answerStructureCheck(pages),
    discoveryFiles: discoveryFilesCheck(report.crawlInventory || report.crawl_inventory, llmsTxt),
    crawlerAccess: crawlerAccessCheck(options.crawlerAccess || report.crawlerAccess),
    ...aeoChecks(pages, report, options)
  };
  checks.agentReadiness = agentReadinessCheck(report, checks);
  checks.agentToolQuality = agentToolQualityCheck(
    [...(report.crawlerAccess?.agents?.tools || []), ...collectAgentTools({ pages: report.pages || [] })],
    {
      llmsTxtOk: Boolean(checks.discoveryFiles?.llmsTxt?.ok),
      homeLinks: (report.siteHome ? report.siteHome.agentHead : report.pages?.[0]?.static?.agent?.head) || null,
      linkHeader: report.crawlerAccess?.agents?.linkHeader || []
    }
  );
  checks.agentJobs = agentJobsCheck(report, {
    kind: checks.agentReadiness?.kind || "content",
    firewall: checks.crawlerAccess?.firewall || []
  });
  const repairOpportunities = aiReadinessRepairOpportunities(checks, trafficIndex);
  const findings = repairOpportunities.map(repairToFinding);
  const summary = aiReadinessSummary(pages, checks, repairOpportunities, trafficIndex);

  return {
    status: /** @type {const} */ ("ready"),
    source: "ai-answer-readiness-proof",
    note: "AI Answer Readiness checks your pages' text with and without JavaScript, facts, schema, authors and dates, brand consistency, canonical tags, internal links, sitemap dates, AI crawler access in robots.txt and your CDN, optional llms.txt, and whether AI agents can ask for Markdown, find your well-known files and call your forms. It does not sample AI engines or monitor citations, and it does not measure AI visibility.",
    summary,
    checks,
    findings,
    repairOpportunities
  };
}

/** @param {Partial<AiAnswerReadiness>} [audit] */
export function aiAnswerReadinessBriefLines(audit = {}) {
  if (audit.status !== "ready") return [];
  /** @type {Partial<NonNullable<typeof audit.summary>>} */
  const summary = audit.summary || {};
  const lines = [
    "## AI Answer Readiness",
    "",
    "This section checks your own pages only. It does not sample answer engines or monitor AI citations.",
    `Readiness score: ${summary.readinessScore ?? 0}/100`,
    `Pages checked: ${summary.pagesChecked || 0}`,
    `Pages with helpful schema: ${summary.pagesWithHelpfulSchema || 0}`,
    `Pages with question-led structure: ${summary.pagesWithQuestionStructure || 0}`,
    `Optional llms.txt: ${summary.llmsTxtStatus || "unknown"}`,
    `AI crawlers allowed by robots.txt: ${summary.aiCrawlersAllowed ?? 0}/${summary.aiCrawlersChecked ?? 0}`,
    `Pages whose text needs JavaScript: ${summary.jsDependentPages ?? 0}`,
    ...(summary.agentReadinessLevel !== null && summary.agentReadinessLevel !== undefined
      ? [
          `Agent readiness: level ${summary.agentReadinessLevel}/5 (${summary.agentSiteKind} site; Markdown for agents ${summary.markdownForAgents ? "on" : "off"})`
        ]
      : []),
    summary.trafficRanked
      ? `Order: by imported Search Console traffic (${summary.trafficRowsUsed || 0} ${forCount(summary.trafficRowsUsed, "row", "rows")}). Problems on pages with more clicks and impressions come first.`
      : "Order: as found. Import Search Console data to put problems on your busiest pages first.",
    ""
  ];

  if (audit.repairOpportunities?.length) {
    lines.push("### AI Answer Readiness repair actions", "");
    for (const item of audit.repairOpportunities.slice(0, 8)) {
      lines.push(
        `${item.priority}. [${String(item.severity).replace(/^./, (first) => first.toUpperCase())}] ${item.title}`
      );
      lines.push(`   Proof: ${item.proof}`);
      lines.push(`   Fix: ${item.fix}`);
      lines.push(`   Done when: ${item.acceptance}`);
    }
    lines.push("");
  } else {
    lines.push("No AI Answer Readiness problems found in this audit.", "");
  }

  return lines;
}

/** @param {Partial<AiAnswerReadiness>} [audit] */
export function aiAnswerReadinessSummaryCopy(audit = {}) {
  if (audit.status !== "ready") return "";
  /** @type {Partial<NonNullable<typeof audit.summary>>} */
  const summary = audit.summary || {};
  const repairCount = summary.repairOpportunityCount || audit.repairOpportunities?.length || 0;
  const trafficNote = summary.trafficRanked
    ? " Problems are ordered by the Search Console clicks and impressions you imported."
    : " Import Search Console data to order problems by traffic.";
  if (!repairCount) {
    return `Your pages have enough readable text, clear canonical URLs and useful structure. This is not an AI visibility score.${trafficNote}`;
  }
  return `${repairCount} readiness ${repairCount === 1 ? "problem" : "problems"} found across ${summary.pagesChecked || 0} ${summary.pagesChecked === 1 ? "page" : "pages"}. This checks your pages, not AI answers. It is not live answer-engine sampling or citation monitoring.${trafficNote}`;
}

/** @param {ReadinessSourcePage[]} [pages] */
const pageEvidenceRows = (pages = []) =>
  pages.map((page) => {
    const rendered = page.rendered || {};
    const staticFacts = page.static || {};
    const url = rendered.finalUrl || page.finalUrl || page.url || "";
    const headings = rendered.headings || staticFacts.headings || [];
    const internalLinks = rendered.internalLinks || staticFacts.internalLinks || [];
    const schemaTypes = normalizeSchemaTypes(rendered.schemaTypes || staticFacts.schemaTypes || []);
    const status = Number(page.status ?? rendered.status ?? staticFacts.status ?? 0);
    const ok = page.ok !== false && rendered.ok !== false && staticFacts.ok !== false;
    return {
      url,
      pageUrl: page.url || url,
      pageLabel: safePathLabel(page.url || url),
      ok,
      status,
      title: cleanText(rendered.title || staticFacts.title || "", 180),
      description: cleanText(rendered.description || staticFacts.description || "", 220),
      h1s: rendered.h1s || staticFacts.h1s || [],
      headings,
      bodyText: cleanText(
        rendered.bodyText || staticFacts.bodyText || rendered.bodySample || staticFacts.bodySample || "",
        6000
      ),
      wordCount: Number(rendered.wordCount || staticFacts.wordCount || 0),
      staticWordCount: Number(staticFacts.wordCount || 0),
      canonical: rendered.canonical || staticFacts.canonical || "",
      robots: rendered.robots || staticFacts.robots || "",
      noindex: Boolean(page.indexability?.reasons?.some((reason) => reason.code === "noindex")),
      internalLinks,
      schemaTypes,
      staticSource: staticFacts.source || "",
      leadText: cleanText(rendered.leadText || staticFacts.leadText || "", 600),
      externalLinks: rendered.externalLinks || staticFacts.externalLinks || [],
      article: page.schemaArticle || articleMeta(schemaNodes(rendered.schemaJson || staticFacts.schemaJson || [])),
      entityNames:
        page.schemaFacts?.entityNames || entityNames(schemaNodes(rendered.schemaJson || staticFacts.schemaJson || [])),
      entityAliases:
        page.schemaFacts?.entityAliases ||
        entityAliases(schemaNodes(rendered.schemaJson || staticFacts.schemaJson || []))
    };
  });

/** @param {EvidenceRow[]} [pages] */
function contentDepthCheck(pages = []) {
  const indexablePages = pages.filter(isIndexable);
  const lowContentPages = indexablePages
    .filter((page) => page.wordCount < 250)
    .map(pageSummary)
    .slice(0, 10);
  const appShellPages = indexablePages
    .filter((page) => page.staticWordCount < 80 && page.wordCount < 160)
    .map(pageSummary)
    .slice(0, 10);

  return {
    status: lowContentPages.length ? "needs_repair" : "passed",
    pagesChecked: pages.length,
    lowContentPages,
    appShellPages,
    pagesWithEnoughText: indexablePages.filter((page) => page.wordCount >= 250).length
  };
}

/** @param {EvidenceRow[]} [pages] */
function structuredDataCheck(pages = []) {
  const indexablePages = pages.filter(isIndexable);
  const pagesWithHelpfulSchema = indexablePages.filter(hasHelpfulSchema);
  const missingPages = indexablePages
    .filter((page) => !hasHelpfulSchema(page))
    .map(pageSummary)
    .slice(0, 10);

  return {
    status: !indexablePages.length || pagesWithHelpfulSchema.length ? "passed" : "needs_review",
    pagesWithHelpfulSchema: pagesWithHelpfulSchema.length,
    missingPages,
    helpfulTypes: [...new Set(indexablePages.flatMap((page) => page.schemaTypes).filter(isHelpfulSchemaType))].sort()
  };
}

/** @param {EvidenceRow[]} [pages] */
function sourceClarityCheck(pages = []) {
  const indexablePages = pages.filter(isIndexable);
  const missingCanonicalPages = indexablePages
    .filter((page) => !page.canonical)
    .map(pageSummary)
    .slice(0, 10);
  const isolatedPages = indexablePages
    .filter((page) => page.internalLinks.length === 0)
    .map(pageSummary)
    .slice(0, 10);

  return {
    status: missingCanonicalPages.length || isolatedPages.length ? "needs_repair" : "passed",
    missingCanonicalPages,
    isolatedPages,
    pagesWithCanonical: indexablePages.filter((page) => Boolean(page.canonical)).length,
    pagesWithInternalLinks: indexablePages.filter((page) => page.internalLinks.length > 0).length
  };
}

/** @param {EvidenceRow[]} [pages] */
function answerStructureCheck(pages = []) {
  const indexablePages = pages.filter(isIndexable);
  const pagesWithQuestionStructure = indexablePages.filter(hasQuestionStructure);
  const sectionedPages = indexablePages.filter((page) => (page.headings || []).length >= 3);
  const missingPages = indexablePages
    .filter((page) => !hasQuestionStructure(page) && page.wordCount >= 250)
    .map(pageSummary)
    .slice(0, 10);

  return {
    status:
      !indexablePages.length || pagesWithQuestionStructure.length || sectionedPages.length ? "passed" : "needs_review",
    pagesWithQuestionStructure: pagesWithQuestionStructure.length,
    pagesWithSectionHeadings: sectionedPages.length,
    missingPages
  };
}

/** @param {InventorySummary | null} [inventory] @param {Partial<ReturnType<typeof normalizeDiscoveryFile>>} [llmsTxt] */
function discoveryFilesCheck(inventory = {}, llmsTxt = {}) {
  const summary = inventory?.summary || {};
  const sitemapReady =
    ["ready", "empty"].includes(String(inventory?.status)) && Number(summary.sitemapsFetched || 0) > 0;
  const llmsOk = Boolean(llmsTxt.ok && (Number(llmsTxt.contentLength) > 0 || llmsTxt.bodySample));
  return {
    status: sitemapReady && llmsOk ? "passed" : "advisory",
    sitemapReady,
    sitemapsFetched: Number(summary.sitemapsFetched || 0),
    sitemapUrlsDiscovered: Number(summary.urlsDiscovered || 0),
    llmsTxt: {
      ok: llmsOk,
      status: llmsTxt.status || null,
      url: llmsTxt.url || "",
      contentLength: llmsTxt.contentLength || 0,
      ...(llmsTxt.html ? { html: true } : {}),
      error: llmsTxt.error || ""
    }
  };
}

/** @param {CrawlerAccess | null | undefined} access */
function crawlerAccessCheck(access) {
  if (!access?.ai)
    return { status: "unknown", checked: 0, allowed: 0, blocked: [], sections: [], subdomains: [], firewall: [] };
  const blocked = access.ai.filter((bot) => !bot.allowed);
  const searchBlocked = (access.blockedSearch || []).length > 0;
  const answersBlocked = (access.blockedAnswerBots || []).length > 0;
  const sections = (access.sections || []).filter((row) => row?.blocked?.length);
  const subdomains = (access.subdomains || []).filter((row) => row?.blocked?.length);
  const firewall = access.firewall || [];
  return {
    status:
      searchBlocked || answersBlocked || sections.length || subdomains.length || firewall.length
        ? "needs_repair"
        : "passed",
    checked: access.ai.length,
    allowed: access.ai.length - blocked.length,
    searchBlocked,
    answersBlocked,
    blocked: blocked.map(({ agent, product, purpose, rule }) => ({ agent, product, purpose, rule })),
    sections,
    subdomains,
    firewall,
    firewallBaselineStatus: access.firewallBaselineStatus ?? null
  };
}

/** @param {EvidenceRow[]} [pages] @param {ReadinessReport} [report] @param {ReadinessOptions} [options] */
export function aeoChecks(pages = [], report = {}, options = {}) {
  const indexable = pages.filter(isIndexable);
  const now = Date.parse(options.now || report.scannedAt || "") || Date.now();
  const queryRows =
    options.keywordRows ||
    options.keywordRankRows ||
    report.keywordRankAudit?.rows ||
    report.keyword_rank_audit?.rows ||
    [];
  return {
    jsDependence: jsDependenceCheck(indexable),
    factDensity: factDensityCheck(indexable),
    answerFirst: answerFirstCheck(indexable, queryRows),
    queryCoverage: queryCoverageCheck(indexable, queryRows, report.url || pages[0]?.url || ""),
    entityConsistency: entityConsistencyCheck(indexable, report.url || pages[0]?.url || ""),
    trustSignals: trustSignalsCheck(indexable, now),
    sitemapDates: sitemapDatesCheck(report.crawlInventory || report.crawl_inventory),
    priceConsistency: priceConsistencyCheck(indexable),
    offerSchema: offerSchemaCheck(indexable)
  };
}

/** @param {string} [sentence] */
const quotable = (sentence = "") => cleanText(sentence, 160).replace(/[.!?]+$/, "");

/** @param {string} [url] */
function pathOf(url = "") {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return "/";
  }
}

/** @param {EvidenceRow} page */
const isPricingPage = (page) => /^\/(pricing|plans|prices)(\/|$)/i.test(pathOf(page.url));

/** @param {EvidenceRow[]} [pages] */
function jsDependenceCheck(pages = []) {
  const affected = pages
    .filter(
      (page) =>
        page.staticSource === "static-html" &&
        page.wordCount >= AEO_LIMITS.jsMinRenderedWords &&
        page.staticWordCount < page.wordCount * AEO_LIMITS.jsStaticShare
    )
    .map((page) => ({ ...pageSummary(page), staticWordCount: page.staticWordCount }));
  return { status: affected.length ? "needs_repair" : "passed", pages: affected.slice(0, 10), count: affected.length };
}

/** @param {EvidenceRow[]} [pages] */
function factDensityCheck(pages = []) {
  const affected = pages
    .filter((page) => !looksLikeArticle(pathOf(page.url), page.schemaTypes))
    .map((page) => ({ page, claims: unsupportedSuperlatives(page.bodyText) }))
    .filter((row) => row.claims.length >= AEO_LIMITS.minUnsupportedClaims)
    .map((row) => ({
      ...pageSummary(row.page),
      claims: row.claims.slice(0, 3).map(quotable),
      claimCount: row.claims.length,
      facts: factCount(row.page.bodyText)
    }));
  return { status: affected.length ? "needs_repair" : "passed", pages: affected.slice(0, 10), count: affected.length };
}

/** @param {EvidenceRow[]} [pages] @param {TrafficRow[]} [queryRows] */
function answerFirstCheck(pages = [], queryRows = []) {
  const topQuery = topQueriesByPage(queryRows, 1);
  /** @type {(PageSummary & { lead: string, query: string, missesSubject: boolean, missesQuery: boolean })[]} */
  const affected = [];
  for (const page of pages) {
    if (!page.leadText || page.wordCount < AEO_LIMITS.leadMinPageWords) continue;
    const lead = new Set(contentTokens(page.leadText));
    const subject = contentTokens(page.h1s?.[0] || page.title);
    const query = topQuery.get(normalizePageKey(page.url))?.[0]?.query || "";
    const missesSubject = subject.length > 0 && !subject.some((word) => lead.has(word)) && !/\d/.test(page.leadText);
    const missesQuery = Boolean(query) && queryCoverage(query, lead) === 0;
    if (missesSubject || missesQuery) {
      affected.push({ ...pageSummary(page), lead: clipAtWord(page.leadText, 160), query, missesSubject, missesQuery });
    }
  }
  return { status: affected.length ? "needs_review" : "passed", pages: affected.slice(0, 10), count: affected.length };
}

/** @param {EvidenceRow[]} [pages] @param {TrafficRow[]} [queryRows] @param {string} [siteUrl] */
function queryCoverageCheck(pages = [], queryRows = [], siteUrl = "") {
  if (!queryRows.length) return { status: "skipped", pages: [], count: 0 };
  const byPage = topQueriesByPage(queryRows, AEO_LIMITS.queryRowsPerPage);
  const brand = new Set(contentTokens(hostLabel(siteUrl)));
  /** @type {(PageSummary & { missingQueries: string[], missingImpressions: number })[]} */
  const affected = [];
  for (const page of pages) {
    const rows = byPage.get(normalizePageKey(page.url)) || [];
    if (!rows.length) continue;

    if (page.bodyText.split(/\s+/).length + 20 < page.wordCount) continue;
    const tokens = new Set(
      contentTokens(`${page.title} ${page.description} ${page.headings.map((h) => h.text).join(" ")} ${page.bodyText}`)
    );
    const missing = rows.filter(
      (row) =>
        contentTokens(row.query).filter((word) => !brand.has(word)).length >= 2 &&
        queryCoverage(row.query, tokens, brand) < AEO_LIMITS.queryMinCoverage
    );
    if (missing.length >= AEO_LIMITS.minMissingQueries) {
      affected.push({
        ...pageSummary(page),
        missingQueries: missing.slice(0, 5).map((row) => row.query),
        missingImpressions: missing.reduce((sum, row) => sum + row.impressions, 0)
      });
    }
  }
  affected.sort((a, b) => b.missingImpressions - a.missingImpressions);
  return { status: affected.length ? "needs_repair" : "passed", pages: affected.slice(0, 10), count: affected.length };
}

/** @param {EvidenceRow[]} [pages] @param {string} [siteUrl] */
function entityConsistencyCheck(pages = [], siteUrl = "") {
  const named = pages.map((page) => ({ page, names: brandNames({ ...page, isHome: pathOf(page.url) === "/" }) }));
  const schemaGroups = brandGroups(
    named.map(({ page, names }) => ({ url: page.url, names: names.schema })),
    1
  );
  const suffixGroups = brandGroups(
    named.filter(({ names }) => names.suffix).map(({ page, names }) => ({ url: page.url, names: [names.suffix] })),
    2
  );
  const host = brandKey(hostLabel(siteUrl));
  const aliasKeys = [...new Set(named.flatMap(({ names }) => names.aliases.map(brandKey)))].filter(Boolean);
  /** @param {string} key */
  const isAlias = (key) => aliasKeys.some((alias) => sameBrand(key, alias));
  /** @type {{ source: string, name: string, pages: number }[]} */
  const conflicts = [];
  const primary = schemaGroups.find((group) => !isAlias(group.key)) || schemaGroups[0];
  const ownSchemaGroups = schemaGroups.filter((group) => group === primary || !isAlias(group.key));
  if (ownSchemaGroups.length > 1) {
    conflicts.push(
      ...ownSchemaGroups.map((group) => ({ source: "schema", name: group.label, pages: group.pages.length }))
    );
  }
  const brand = primary?.key || host;
  const nonHome = named.filter(({ page }) => pathOf(page.url) !== "/").length;
  /** @param {{ pages: unknown[] }} group */
  const qualifies = (group) => group.pages.length >= 2 && group.pages.length * 4 >= nonHome;
  const offBrand = suffixGroups.filter(
    (group) => !sameBrand(group.key, brand) && !sameBrand(group.key, host) && !isAlias(group.key) && qualifies(group)
  );
  const ownName =
    schemaGroups.length > 0 ||
    suffixGroups.some(
      (group) => qualifies(group) && (sameBrand(group.key, brand) || sameBrand(group.key, host) || isAlias(group.key))
    );
  if (offBrand.length && brand && (ownName ? 1 : 0) + offBrand.length >= 2) {
    conflicts.push(...offBrand.map((group) => ({ source: "title", name: group.label, pages: group.pages.length })));
  }
  return {
    status: conflicts.length ? "needs_review" : "passed",
    brand: primary?.label || "",
    conflicts: conflicts.slice(0, 6),
    affectedPages: uniquePages(
      named
        .filter(({ names }) => names.schema.length || names.suffix)
        .filter(({ names }) =>
          [...names.schema, names.suffix].some((name) =>
            conflicts.some((conflict) => conflict.name === name && !sameBrand(brandKey(name), brand))
          )
        )
        .map(({ page }) => pageSummary(page))
    ).slice(0, 10)
  };
}

/** @param {EvidenceRow[]} [pages] @param {number} [now] */
function trustSignalsCheck(pages = [], now = Date.now()) {
  const articles = pages
    .filter(
      (page) => page.wordCount >= AEO_LIMITS.articleMinWords && looksLikeArticle(pathOf(page.url), page.schemaTypes)
    )
    .map((page) => ({ page, meta: page.article }));
  /** @type {PageSummary[]} */
  const noAuthor = [];
  /** @type {PageSummary[]} */
  const noDate = [];
  /** @type {(PageSummary & { lastDate: string })[]} */
  const stale = [];
  /** @type {(PageSummary & { claims: string[] })[]} */
  const noSources = [];
  for (const { page, meta } of articles) {
    const summary = pageSummary(page);
    if (!meta.author && !hasByline(page.bodyText)) noAuthor.push(summary);
    if (!meta.newestDate && !meta.unreadableDate && !hasVisibleDate(page.bodyText)) noDate.push(summary);
    if (meta.newestDate && now - meta.newestDate > AEO_LIMITS.staleArticleDays * DAY_MS) {
      stale.push({ ...summary, lastDate: new Date(meta.newestDate).toISOString().slice(0, 10) });
    }
    const claims = claimSentences(page.bodyText);
    if (claims.length >= AEO_LIMITS.minClaimsNeedingSources && !sourceLinks(page.externalLinks).length) {
      noSources.push({ ...summary, claims: claims.slice(0, 2).map(quotable) });
    }
  }
  const any = noAuthor.length || noDate.length || stale.length || noSources.length;
  return {
    status: any ? "needs_repair" : "passed",
    articlesChecked: articles.length,
    noAuthor: noAuthor.slice(0, 10),
    noDate: noDate.slice(0, 10),
    stale: stale.slice(0, 10),
    noSources: noSources.slice(0, 10)
  };
}

/** @param {InventorySummary | null} [inventory] */
function sitemapDatesCheck(inventory = {}) {
  const summary = inventory?.summary || {};
  const urls = Number(summary.urlsDiscovered || 0);
  const withDates = Number(summary.urlsWithLastmod || 0);
  if (urls < AEO_LIMITS.sitemapMinUrls || summary.urlsWithLastmod === undefined) {
    return { status: "skipped", urls, withDates };
  }
  const missing = withDates < urls * AEO_LIMITS.sitemapMinLastmodShare;
  const sameDate =
    !missing &&
    withDates >= AEO_LIMITS.sitemapMinUrls &&
    Number(summary.topLastmodShare || 0) >= AEO_LIMITS.sitemapSameDateShare;
  return {
    status: missing || sameDate ? "needs_repair" : "passed",
    urls,
    withDates,
    missing,
    sameDate,
    topDate: summary.topLastmodDate || "",
    topShare: Number(summary.topLastmodShare || 0)
  };
}

const COMPARISON_PATH =
  /\/(?:[^/]*-)?(?:vs|versus|alternatives?|compare|comparison|competitors?)(?:-[^/]*)?(?:\/|$|\?)/i;

/** @param {EvidenceRow[]} [pages] */
function priceConsistencyCheck(pages = []) {
  const pricing = pages.filter(isPricingPage);
  const official = new Set(pricing.flatMap((page) => planPrices(page.bodyText)));
  if (!official.size) return { status: "skipped", conflicts: [] };
  /** @param {string} price */
  const equivalent = (price) => {
    const match = price.match(/^(.*?)([\d.]+)\/(mo|yr)$/);
    if (!match) return false;
    const amount = Number(match[2]);
    const other =
      match[3] === "mo" ? `${match[1]}${amount * 12}/yr` : `${match[1]}${Math.round((amount / 12) * 100) / 100}/mo`;
    return official.has(other);
  };
  const conflicts = pages
    .filter((page) => !isPricingPage(page) && !COMPARISON_PATH.test(pageSummary(page).url || page.url || ""))
    .map((page) => ({
      ...pageSummary(page),
      prices: planPrices(page.bodyText).filter((price) => !official.has(price) && !equivalent(price))
    }))
    .filter((row) => row.prices.length);
  return {
    status: conflicts.length ? "needs_review" : "passed",
    pricingPage: pricing[0] ? pageSummary(pricing[0]) : null,
    official: [...official].slice(0, 8),
    conflicts: conflicts.slice(0, 10)
  };
}

/** @param {EvidenceRow[]} [pages] */
function offerSchemaCheck(pages = []) {
  const offerTypes = new Set(["product", "offer", "aggregateoffer", "softwareapplication", "service"]);
  const missing = pages
    .filter((page) => isPricingPage(page) && hasPriceText(page.bodyText))
    .filter((page) => !page.schemaTypes.some((type) => offerTypes.has(type)))
    .map(pageSummary);
  return { status: missing.length ? "needs_review" : "passed", pages: missing.slice(0, 5) };
}

/** @param {string} [url] */
function hostLabel(url = "") {
  try {
    const parts = new URL(url).hostname.replace(/^www\./i, "").split(".");
    return parts.length > 1 ? parts.slice(0, -1).join(" ") : parts[0];
  } catch {
    return "";
  }
}

/** @param {TrafficRow[]} rows @param {number} limit */
function topQueriesByPage(rows, limit) {
  /** @type {Map<string, { query: string, impressions: number, clicks: number }[]>} */
  const byPage = new Map();
  for (const row of rows) {
    const key = normalizePageKey(row.pageUrl || row.page_url || row.page || row.url || "");
    const query = cleanText(row.query || row.keyword || "", 200);
    if (!key || !query) continue;
    const list = byPage.get(key) || [];
    list.push({ query, impressions: positiveMetric(row.impressions), clicks: positiveMetric(row.clicks) });
    byPage.set(key, list);
  }
  for (const [key, list] of byPage) {
    byPage.set(
      key,
      list
        .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks || a.query.localeCompare(b.query))
        .slice(0, limit)
    );
  }
  return byPage;
}

/** @param {ReadinessChecks} checks @param {TrafficIndex} trafficIndex */
function aiReadinessRepairOpportunities(checks, trafficIndex) {
  /** @type {ReadinessRepair[]} */
  const items = [];
  /** @type {AddReadinessRepair} */
  const add = (item) => {
    const affectedPages = sortPagesByTraffic(item.affectedPages || [], trafficIndex);
    /** @type {RepairPageRef} */
    const lead = affectedPages[0] || {};
    items.push({
      priority: items.length + 1,
      confidence: item.confidence || "needs-review",
      estimatedEffort: item.estimatedEffort || "30-90 min",
      workType: item.workType || "content",
      source: "ai-answer-readiness-proof",
      ...item,
      affectedPages,
      pageUrl: item.pageUrl || lead.url || "",
      pageLabel: item.pageLabel || lead.label || ""
    });
  };

  if (checks.contentDepth?.lowContentPages?.length) {
    const pages = checks.contentDepth.lowContentPages;
    const lead = sortPagesByTraffic(pages, trafficIndex)[0];
    add({
      issueId: "ai-answer-readiness-content-depth",
      severity: "warning",
      title: "AI Answer Readiness: rendered pages lack extractable detail",
      affectedPages: pages,
      proof: `${pages.length} rendered ${pages.length === 1 ? "page has" : "pages have"} fewer than 250 words, led by ${lead.label} with ${lead.wordCount} ${forCount(lead.wordCount, "word", "words")}.`,
      why: "AI tools and search engines can only quote what the page says. Pages this short give them little to work with. This is a rule of thumb, not a ranking rule.",
      fix: "Add visible text that explains what the page offers, who it's for, answers to common questions (FAQs) and what to do next. Structured data and meta tags can't replace it.",
      acceptance: "Rerun the audit. The page shows at least 250 rendered words about its own topic.",
      estimatedEffort: "45-120 min"
    });
  }

  if (checks.structuredData?.status === "needs_review") {
    const pages = checks.structuredData.missingPages || [];
    add({
      issueId: "ai-answer-readiness-structured-data",
      severity: "notice",
      title: "AI Answer Readiness: helpful structured data was not proven",
      affectedPages: pages,
      proof:
        "No checked page has FAQPage, Article, Product, Service, Organization, LocalBusiness, SoftwareApplication, HowTo or BreadcrumbList schema.",
      why: "Schema tells search engines and AI tools in plain data what the page is: a business, a product, a service or a FAQ.",
      fix: "Add JSON-LD that matches what the page shows. Use Organization or Service on service pages, Product on product pages, FAQPage where a FAQ is visible, and BreadcrumbList on nested pages.",
      acceptance:
        "Rerun the audit. The page's JSON-LD includes one of the listed types and matches what the page shows.",
      workType: "code"
    });
  }

  if (checks.sourceClarity?.status === "needs_repair") {
    const pages = uniquePages([
      ...(checks.sourceClarity.missingCanonicalPages || []),
      ...(checks.sourceClarity.isolatedPages || [])
    ]);
    add({
      issueId: "ai-answer-readiness-source-clarity",
      severity: (checks.sourceClarity.missingCanonicalPages || []).length ? "warning" : "notice",
      title: "AI Answer Readiness: preferred source pages are unclear",
      affectedPages: pages,
      proof: [
        checks.sourceClarity.missingCanonicalPages?.length
          ? `${checks.sourceClarity.missingCanonicalPages.length} page${checks.sourceClarity.missingCanonicalPages.length === 1 ? "" : "s"} lacked ${forCount(checks.sourceClarity.missingCanonicalPages.length, "a rendered canonical URL", "rendered canonical URLs")}.`
          : "",
        checks.sourceClarity.isolatedPages?.length
          ? `${checks.sourceClarity.isolatedPages.length} page${checks.sourceClarity.isolatedPages.length === 1 ? "" : "s"} had no rendered internal links.`
          : ""
      ]
        .filter(Boolean)
        .join(" "),
      why: "Canonical tags and internal links tell search engines and AI tools which URL is the real page and what else on your site relates to it.",
      fix: "Give each page you want in search one canonical tag, and link to related pages with normal <a href> links.",
      acceptance: "Rerun the audit. Every indexable page has one canonical tag and at least one internal link.",
      workType: "technical"
    });
  }

  if (checks.answerStructure?.status === "needs_review") {
    add({
      issueId: "ai-answer-readiness-answer-structure",
      severity: "notice",
      title: "AI Answer Readiness: question-led sections are missing",
      affectedPages: checks.answerStructure.missingPages || [],
      proof:
        "No checked page has a FAQ, how-to steps, question headings or enough sections to pull a direct answer from.",
      why: "A heading that asks the question, followed by a short answer, is easy for visitors, search snippets and AI tools to quote.",
      fix: "Add sections that answer what buyers ask: price, fit, how it works, common doubts. Add FAQ schema only once the FAQ is on the page.",
      acceptance:
        "Rerun the audit. The page has question headings, a FAQ or how-to steps, or enough section headings to answer questions directly.",
      estimatedEffort: "30-90 min"
    });
  }

  if (checks.crawlerAccess?.answersBlocked && !checks.crawlerAccess.searchBlocked) {
    const answerBots = checks.crawlerAccess.blocked.filter((bot) => bot.purpose === "answers");
    add({
      issueId: "ai-answer-readiness-crawler-access",
      severity: "warning",
      title: "AI Answer Readiness: AI search crawlers blocked in robots.txt",
      affectedPages: [],
      proof: `robots.txt blocks ${answerBots
        .map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` by "${bot.rule}"` : ""}`)
        .join("; ")}.`,
      why: "ChatGPT, Claude and Perplexity can only quote and link to pages their crawlers may read. Blocking them keeps you out of AI answers.",
      fix: "If you want to appear in AI answers, allow these crawlers. You can still block the training-only crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot) if you prefer.",
      snippet: answerBots.map((bot) => `User-agent: ${bot.agent}\nAllow: /`).join("\n\n"),
      acceptance: "The robots.txt tester shows each crawler listed here allowed on your homepage.",
      estimatedEffort: "5-15 min",
      workType: "config"
    });
  }

  if (checks.discoveryFiles?.llmsTxt && !checks.discoveryFiles.llmsTxt.ok) {
    add({
      issueId: "ai-answer-readiness-llms-txt",
      severity: "notice",
      title: "AI Answer Readiness: optional llms.txt is not reachable",
      affectedPages: [],
      proof: `GET /llms.txt returned ${checks.discoveryFiles.llmsTxt.html ? "an HTML page, not a text file" : checks.discoveryFiles.llmsTxt.status || checks.discoveryFiles.llmsTxt.error || "no usable text"}. This is advisory only; it is not a ranking, visibility, or citation failure.`,
      why: "llms.txt is an optional file that points AI tools to your key pages. It is not required and does not make AI tools mention you.",
      fix: "If you want one, publish a short /llms.txt that links to your main product, pricing, support and docs pages and says what you don't offer.",
      acceptance:
        "GET /llms.txt returns 200 with a short summary of your public pages. Your copy still makes no promise of AI visibility or citations.",
      estimatedEffort: "15-30 min",
      workType: "content"
    });
  }

  addAeoRepairs(checks, add);
  addAgentReadinessRepairs(checks.agentReadiness, add);
  const insights = cloudflareInsightsNotice({
    onCloudflare: checks.agentReadiness?.cloudflare,
    homeUrl: checks.agentReadiness?.homeUrl
  });
  if (insights) add({ ...insights, severity: "notice", confidence: "verified" });
  addAgentToolQualityRepairs(checks.agentToolQuality, add);
  addAgentJobRepairs(checks.agentJobs, add);

  return prioritizeReadinessRepairs(items, trafficIndex);
}

/** @param {number} count @param {string} one @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** @param {{ label?: string }[]} [pages] @param {number} [limit] */
const pageList = (pages = [], limit = 3) =>
  pages
    .slice(0, limit)
    .map((page) => page.label)
    .join(", ");

/** @param {Partial<ReadinessChecks>} checks @param {AddReadinessRepair} add */
function addAeoRepairs(checks = {}, add) {
  /** @type {Partial<ReadinessChecks["crawlerAccess"]>} */
  const access = checks.crawlerAccess || {};
  if (access.sections?.length) {
    const rows = access.sections;
    add({
      issueId: "ai-answer-readiness-section-blocks",
      severity: rows.some((row) => row.blocked.some((bot) => bot.purpose === "search")) ? "critical" : "warning",
      title: "AI Answer Readiness: robots.txt blocks crawlers on key sections",
      affectedPages: rows.map((row) => ({ url: row.url, label: row.path })),
      proof: rows
        .slice(0, 4)
        .map(
          (row) =>
            `${row.path}: ${row.blocked.map((bot) => `${bot.agent}${bot.rule ? ` by "${bot.rule}"` : ""}`).join(", ")}`
        )
        .join("; "),
      why: "The homepage can be open while /blog/, /docs/ or /pricing is closed. Those are the pages AI answers quote most, and a blocked crawler can't read them.",
      fix: "Remove or narrow the Disallow rules that cover these sections for the crawlers listed. Keep training-only bots blocked if you prefer.",
      snippet: rows
        .flatMap((row) =>
          row.blocked.map((bot) => `User-agent: ${bot.agent}\nAllow: ${row.path.replace(/[^/]*$/, "")}`)
        )
        .filter((line, index, list) => list.indexOf(line) === index)
        .slice(0, 8)
        .join("\n\n"),
      acceptance: "The robots.txt tester shows each listed crawler allowed on each listed path.",
      estimatedEffort: "5-15 min",
      workType: "config"
    });
  }
  if (access.subdomains?.length) {
    add({
      issueId: "ai-answer-readiness-subdomain-robots",
      severity: "warning",
      title: "AI Answer Readiness: docs or blog subdomain blocks AI crawlers",
      affectedPages: access.subdomains.map((row) => ({ url: `${row.origin}/`, label: new URL(row.origin).hostname })),
      proof: access.subdomains
        .map((row) => `${row.origin}/robots.txt blocks ${row.blocked.map((bot) => bot.agent).join(", ")}`)
        .join("; "),
      why: "A subdomain has its own robots.txt. Docs and blog hosts are often left on a default that blocks every bot, so AI answers can't quote your most detailed pages.",
      fix: "Edit the robots.txt on each subdomain so search and AI answer crawlers are allowed, matching your main site.",
      snippet: "User-agent: *\nAllow: /",
      acceptance:
        "GET /robots.txt on each subdomain allows OAI-SearchBot, PerplexityBot, Claude-SearchBot, Googlebot and Bingbot.",
      estimatedEffort: "5-15 min",
      workType: "config"
    });
  }
  if (access.firewall?.length) {
    add({
      issueId: "ai-answer-readiness-firewall",
      severity: "notice",
      confidence: "needs-review",
      title: "AI Answer Readiness: CDN or firewall turns AI crawlers away",
      affectedPages: [{ url: access.firewall[0].url, label: "home" }],
      proof: `A normal request got ${access.firewallBaselineStatus ?? "a 2xx/3xx"}, but requests as ${access.firewall
        .map(firewallRowText)
        .join(", ")}. robots.txt allows them, so the block comes from the CDN or firewall.`,
      why: "Bot protection (Cloudflare's AI bot setting, a WAF rule, rate limiting) can block AI crawlers that robots.txt welcomes, so AI answers can't read the site at all.",
      fix: `${access.firewall.some((row) => row.status === 402) ? "A 402 means your CDN charges AI crawlers per page (for example Cloudflare's pay per crawl), and AI search engines that don't pay can't read or cite you. If you want to appear in AI answers, set those crawlers to Allow in the pay-per-crawl settings. " : ""}In your CDN or firewall bot settings, allow verified AI search crawlers (OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-SearchBot). Our probe sends their user agent from our own IP, and CDNs verify real bots by IP, so check the CDN's bot log before changing anything.`,
      acceptance: "The CDN's bot or firewall log shows the listed crawlers served 200, not blocked or challenged.",
      estimatedEffort: "15-30 min",
      workType: "config"
    });
  }
  const js = checks.jsDependence;
  if (js?.count) {
    const lead = js.pages[0];
    add({
      issueId: "ai-answer-readiness-js-content",
      severity: "warning",
      title: "AI Answer Readiness: page text needs JavaScript, so AI crawlers see an empty page",
      affectedPages: js.pages,
      proof: `${plural(js.count, "page")} ${js.count === 1 ? "shows most of its" : "show most of their"} text only after JavaScript runs, led by ${lead.label}: ${lead.staticWordCount} ${forCount(lead.staticWordCount, "word", "words")} in the raw HTML, ${lead.wordCount} after rendering.`,
      why: "Google renders JavaScript, but most AI crawlers (ChatGPT, Claude, Perplexity) read only the HTML your server sends. Text that appears later is invisible to them.",
      fix: "Serve the page's text in the HTML: server-side rendering, static generation or prerendering for marketing, pricing and docs pages. Keep JavaScript for interactivity only.",
      acceptance: `Fetching the page with JavaScript off (curl or view-source) shows at least ${Math.round(AEO_LIMITS.jsStaticShare * 100)}% of the rendered text.`,
      estimatedEffort: "2-8 h",
      workType: "technical"
    });
  }
  const facts = checks.factDensity;
  if (facts?.count) {
    const lead = facts.pages[0];
    add({
      issueId: "ai-answer-readiness-fact-density",
      severity: "notice",
      confidence: "needs-review",
      title: "AI Answer Readiness: claims with no facts behind them",
      affectedPages: facts.pages,
      proof: `${plural(facts.count, "page")} ${facts.count === 1 ? "makes" : "make"} claims like "best" or "leading" with no number in the sentence, led by ${lead.label}: "${lead.claims[0]}".`,
      why: 'AI answers quote specific, checkable facts. "We are the leading platform" could sit on any competitor\'s page, so it gives them nothing to cite.',
      fix: 'Replace each claim with the fact behind it: what it is, for whom, and a number ("fragrance-free, 15% vitamin C, tested on 120 people over 8 weeks"). Cut claims you can\'t back up.',
      acceptance: `A rerun finds fewer than ${AEO_LIMITS.minUnsupportedClaims} superlative claims without a number on each listed page.`,
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  }
  const lead = checks.answerFirst;
  if (lead?.count) {
    const first = lead.pages[0];
    add({
      issueId: "ai-answer-readiness-answer-first",
      severity: "notice",
      confidence: "needs-review",
      title: "AI Answer Readiness: first paragraph doesn't state the facts up front",
      affectedPages: lead.pages,
      proof: first.missesQuery
        ? `On ${first.label}, the first paragraph shares no words with the top search query "${first.query}": "${first.lead}".`
        : `On ${first.label}, the first paragraph never names the page's subject: "${first.lead}".`,
      why: "AI answers and snippets lift the first lines under the heading. If they don't name the subject and a fact, something else gets quoted.",
      fix: "Open with one or two sentences that answer the page's main question in the words people search: what it is, who it's for, and one concrete number.",
      acceptance: "The first paragraph of each listed page names its subject (and its top query) and states a fact.",
      estimatedEffort: "15-30 min",
      workType: "content"
    });
  }
  const coverage = checks.queryCoverage;
  if (coverage?.count) {
    const first = coverage.pages[0];
    add({
      issueId: "ai-answer-readiness-query-coverage",
      severity: "warning",
      title: "AI Answer Readiness: pages don't answer the questions people search",
      affectedPages: coverage.pages,
      proof: `${plural(coverage.count, "page")} ${coverage.count === 1 ? "ranks for searches it never answers" : "rank for searches they never answer"}. ${first.label} gets impressions for ${first.missingQueries
        .slice(0, 3)
        .map((query) => `"${query}"`)
        .join(", ")} but doesn't use those words.`,
      why: "AI search splits a question into related searches (fan-out) and quotes the pages that answer each one. These searches already reach you, so the page is a click away from being the answer.",
      fix: "Add a short section for each search listed: a heading in the searcher's words and a direct answer in the first sentence. Keep the page focused; send off-topic searches to a better page.",
      acceptance: `A rerun finds each listed search at least ${Math.round(AEO_LIMITS.queryMinCoverage * 100)}% covered by the page's words.`,
      estimatedEffort: "45-120 min",
      workType: "content"
    });
  }
  const entity = checks.entityConsistency;
  if (entity?.conflicts?.length) {
    add({
      issueId: "ai-answer-readiness-entity",
      severity: "notice",
      confidence: "needs-review",
      title: "AI Answer Readiness: the site names itself more than one way",
      affectedPages: entity.affectedPages,
      proof: `Names in use: ${entity.conflicts
        .map(
          (conflict) =>
            `"${conflict.name}" (${conflict.source === "schema" ? "schema" : "page titles"}, ${plural(conflict.pages, "page")})`
        )
        .join(", ")}.`,
      why: "AI tools build one picture of who you are from every page. Two names, or an old name, splits that picture or ties you to the wrong company.",
      fix: "Pick one brand name and one sentence for what you are, then use them in every title suffix, Organization schema name, About page and footer.",
      acceptance: "Every page's title suffix and Organization or WebSite schema use the same brand name.",
      estimatedEffort: "30-60 min",
      workType: "content"
    });
  }
  /** @type {Partial<ReadinessChecks["trustSignals"]>} */
  const trust = checks.trustSignals || {};
  if (trust.noAuthor?.length) {
    add({
      issueId: "ai-answer-readiness-author",
      severity: "notice",
      title: "AI Answer Readiness: articles have no named author",
      affectedPages: trust.noAuthor,
      proof: `${plural(trust.noAuthor.length, "article")} ${trust.noAuthor.length === 1 ? "shows" : "show"} no byline and no schema author, including ${pageList(trust.noAuthor)}.`,
      why: "A named author with real experience helps readers trust the page; anonymous articles look like they could be from anyone. There's no clear evidence yet that a byline on its own gets a page cited by AI answers, so do this for readers.",
      fix: "Add a visible byline linked to an author page that says why this person knows the subject, and set author in the Article JSON-LD.",
      snippet: '"author": { "@type": "Person", "name": "Full Name", "url": "https://example.com/authors/full-name" }',
      acceptance: "Each listed article shows a byline and its Article schema has author.name.",
      estimatedEffort: "15-45 min",
      workType: "content"
    });
  }
  if (trust.noDate?.length) {
    add({
      issueId: "ai-answer-readiness-dates",
      severity: "notice",
      title: "AI Answer Readiness: articles show no published or updated date",
      affectedPages: trust.noDate,
      proof: `${plural(trust.noDate.length, "article")} ${trust.noDate.length === 1 ? "has" : "have"} no visible date and no datePublished or dateModified, including ${pageList(trust.noDate)}.`,
      why: "Readers want to know a page is still true, and a date tells them. There's no clear evidence yet that a date stamp on its own gets a page cited, so keep the facts on the page current as well.",
      fix: "Show the published date and, when you change the facts, an updated date. Put the same dates in datePublished and dateModified.",
      acceptance: "Each listed article shows a date and its Article schema has datePublished.",
      estimatedEffort: "15-30 min",
      workType: "code"
    });
  }
  if (trust.stale?.length) {
    add({
      issueId: "ai-answer-readiness-stale",
      severity: "notice",
      confidence: "needs-review",
      title: "AI Answer Readiness: articles not updated in over two years",
      affectedPages: trust.stale,
      proof: `${plural(trust.stale.length, "article")} ${trust.stale.length === 1 ? "was" : "were"} last dated over ${Math.round(AEO_LIMITS.staleArticleDays / 365)} years ago, including ${trust.stale
        .slice(0, 3)
        .map((page) => `${page.label} (${page.lastDate})`)
        .join(", ")}.`,
      why: "Old facts get quoted as current, or the page is passed over for a fresher source.",
      fix: "Check the facts, prices and screenshots, update what changed, then update dateModified. Don't change the date without changing the content.",
      acceptance: "Each listed article was reviewed and its dateModified reflects a real update.",
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  }
  if (trust.noSources?.length) {
    const first = trust.noSources[0];
    add({
      issueId: "ai-answer-readiness-sources",
      severity: "notice",
      confidence: "needs-review",
      title: "AI Answer Readiness: articles state statistics without sources",
      affectedPages: trust.noSources,
      proof: `${plural(trust.noSources.length, "article")} ${trust.noSources.length === 1 ? "cites" : "cite"} numbers or research with no outbound source link, led by ${first.label}: "${first.claims[0]}".`,
      why: "A statistic with a source can be checked and cited. One without a source reads as made up.",
      fix: "Link each statistic to the study, dataset or official page it came from. Cut the ones you can't source.",
      acceptance: "Every statistic on the listed articles links to a source page that supports it.",
      estimatedEffort: "30-60 min",
      workType: "content"
    });
  }
  const dates = checks.sitemapDates;
  if (dates?.status === "needs_repair") {
    add({
      issueId: "ai-answer-readiness-sitemap-dates",
      severity: "notice",
      title: "AI Answer Readiness: sitemap dates can't be trusted",
      affectedPages: [],
      proof: dates.missing
        ? `Only ${dates.withDates} of ${dates.urls} sitemap ${forCount(dates.urls, "URL has", "URLs have")} a lastmod date.`
        : `${dates.topShare}% of dated sitemap URLs share one lastmod date (${dates.topDate}), so it shows when the sitemap was built, not when pages changed.`,
      why: "Crawlers use lastmod to decide what to recrawl. Missing dates or one date everywhere makes freshness useless.",
      fix: "Set each URL's lastmod to the date its content last changed. Most CMSs and sitemap plugins can do this from the page's updated date.",
      acceptance: "Most sitemap URLs have a lastmod, and the dates differ the way real edits do.",
      estimatedEffort: "15-60 min",
      workType: "technical"
    });
  }
  const prices = checks.priceConsistency;
  if (prices?.conflicts?.length) {
    add({
      issueId: "ai-answer-readiness-price-conflict",
      severity: "warning",
      confidence: "needs-review",
      title: "AI Answer Readiness: different prices on different pages",
      affectedPages: prices.conflicts,
      proof: `The pricing page lists ${prices.official?.join(", ")}, but ${prices.conflicts
        .slice(0, 3)
        .map((row) => `${row.label} says ${row.prices.join(", ")}`)
        .join("; ")}.`,
      why: "AI answers quote whichever price they read. An old price on a feature page or blog post becomes the price buyers are told.",
      fix: "Update or remove the old prices so every page matches the pricing page, or link to the pricing page instead of repeating the number.",
      acceptance: "Every plan price on the site matches the pricing page.",
      estimatedEffort: "15-45 min",
      workType: "content"
    });
  }
  const offer = checks.offerSchema;
  if (offer?.pages?.length) {
    add({
      issueId: "ai-answer-readiness-offer-schema",
      severity: "notice",
      title: "AI Answer Readiness: pricing page has no Offer schema",
      affectedPages: offer.pages,
      proof: `${offer.pages[0].label} shows prices but has no Product, Service, SoftwareApplication or Offer JSON-LD.`,
      why: "Offer schema states each price, currency and plan as data, so search engines and AI tools don't have to guess from the layout.",
      fix: "Add JSON-LD with one Offer per plan, using the same names and prices the page shows.",
      snippet:
        '<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  "@type": "Product",\n  "name": "Your product",\n  "offers": [\n    { "@type": "Offer", "name": "Starter", "price": "29", "priceCurrency": "USD" }\n  ]\n}\n</script>',
      acceptance: "The pricing page's JSON-LD has an Offer for each plan with price and priceCurrency.",
      estimatedEffort: "15-30 min",
      workType: "code"
    });
  }
}

/** @param {ReadinessRepairInput & { trafficRanked?: boolean, trafficClicks?: number, trafficImpressions?: number }} [item] @param {number} [index] */
const repairToFinding = (item = {}, index = 0) => ({
  id: item.issueId || `ai-answer-readiness-${index + 1}`,
  type: "ai-answer-readiness",
  severity: item.severity || "notice",
  title: item.title || "AI Answer Readiness repair",
  why: item.why || "Found by checking your pages. This is not live answer-engine monitoring.",
  evidence: item.proof || "",
  fix: item.fix || "",
  acceptance: item.acceptance || "",
  snippet: item.snippet || null,
  confidence: item.confidence || "needs-review",
  source: item.source || "ai-answer-readiness-proof",
  pageUrl: item.pageUrl || null,
  pageLabel: item.pageLabel || null,
  trafficRanked: Boolean(item.trafficRanked),
  trafficClicks: Number(item.trafficClicks || 0),
  trafficImpressions: Number(item.trafficImpressions || 0)
});

/** @param {EvidenceRow[]} pages @param {ReadinessChecks} checks @param {unknown[]} repairs @param {TrafficIndex} trafficIndex */
function aiReadinessSummary(pages, checks, repairs, trafficIndex) {
  const penalty =
    (checks.contentDepth?.lowContentPages?.length ? 28 : 0) +
    (checks.structuredData?.status === "needs_review" ? 16 : 0) +
    (checks.sourceClarity?.status === "needs_repair" ? 18 : 0) +
    (checks.answerStructure?.status === "needs_review" ? 10 : 0) +
    (checks.discoveryFiles?.llmsTxt && !checks.discoveryFiles.llmsTxt.ok ? 4 : 0) +
    (checks.crawlerAccess?.searchBlocked ? 40 : checks.crawlerAccess?.answersBlocked ? 24 : 0) +
    (checks.crawlerAccess?.sections?.length ? 12 : 0) +
    (checks.crawlerAccess?.subdomains?.length ? 8 : 0) +
    (checks.crawlerAccess?.firewall?.length ? 12 : 0) +
    (checks.jsDependence?.count ? 20 : 0) +
    (checks.factDensity?.count ? 6 : 0) +
    (checks.answerFirst?.count ? 6 : 0) +
    (checks.queryCoverage?.count ? 8 : 0) +
    (checks.entityConsistency?.conflicts?.length ? 6 : 0) +
    (checks.trustSignals?.status === "needs_repair" ? 8 : 0) +
    (checks.sitemapDates?.status === "needs_repair" ? 3 : 0) +
    (checks.priceConsistency?.conflicts?.length ? 8 : 0) +
    (checks.offerSchema?.pages?.length ? 3 : 0) +
    agentReadinessPenalty(checks.agentReadiness) +
    agentToolQualityPenalty(checks.agentToolQuality) +
    agentJobsPenalty(checks.agentJobs);
  const trafficRanked = Boolean(trafficIndex.rowCount);
  return {
    method: "proof-derived-readiness-v1",
    pagesChecked: pages.length,
    readinessScore: Math.max(0, 100 - penalty),
    repairOpportunityCount: repairs.length,
    pagesWithEnoughText: checks.contentDepth?.pagesWithEnoughText || 0,
    lowContentPages: checks.contentDepth?.lowContentPages?.length || 0,
    appShellPages: checks.contentDepth?.appShellPages?.length || 0,
    pagesWithHelpfulSchema: checks.structuredData?.pagesWithHelpfulSchema || 0,
    helpfulSchemaTypes: checks.structuredData?.helpfulTypes || [],
    pagesWithCanonical: checks.sourceClarity?.pagesWithCanonical || 0,
    pagesWithInternalLinks: checks.sourceClarity?.pagesWithInternalLinks || 0,
    pagesWithQuestionStructure: checks.answerStructure?.pagesWithQuestionStructure || 0,
    sitemapReady: Boolean(checks.discoveryFiles?.sitemapReady),
    sitemapUrlsDiscovered: checks.discoveryFiles?.sitemapUrlsDiscovered || 0,
    llmsTxtStatus: checks.discoveryFiles?.llmsTxt?.ok ? "reachable" : "not_reachable",
    aiCrawlersChecked: checks.crawlerAccess?.checked || 0,
    aiCrawlersAllowed: checks.crawlerAccess?.allowed || 0,
    jsDependentPages: checks.jsDependence?.count || 0,
    agentReadinessLevel: checks.agentReadiness?.steps ? checks.agentReadiness.level : null,
    agentSiteKind: checks.agentReadiness?.kind || null,
    markdownForAgents: checks.agentReadiness?.markdown?.served ?? null,
    agentTokenSavingsPercent: checks.agentReadiness?.tokenSavingsPercent ?? null,
    articlesChecked: checks.trustSignals?.articlesChecked || 0,
    trafficRanked,
    trafficRowsUsed: trafficIndex.rowCount || 0,
    prioritization: trafficRanked ? "imported-search-console-traffic" : "proof-order"
  };
}

/** @param {EvidenceRow} page */
const hasHelpfulSchema = (page) => page.schemaTypes.some(isHelpfulSchemaType);

/** @param {EvidenceRow} page */
function hasQuestionStructure(page) {
  if (page.schemaTypes.some((type) => ["faqpage", "howto"].includes(type))) return true;
  const headingText = page.headings.map((heading) => heading.text || "").filter(Boolean);
  if (headingText.some((text) => QUESTION_PATTERNS.some((pattern) => pattern.test(text)))) return true;
  const combined = `${page.title} ${page.description} ${page.bodyText}`;
  return QUESTION_PATTERNS.some((pattern) => pattern.test(combined));
}

/** @param {EvidenceRow} page */
function isIndexable(page) {
  if (!page.ok || (page.status && (page.status < 200 || page.status >= 300))) return false;
  return !page.noindex && !hasNoindex(page.robots);
}

/** @param {EvidenceRow} page */
const pageSummary = (page) => ({
  url: page.pageUrl,
  label: page.pageLabel,
  title: page.title,
  wordCount: page.wordCount || 0,
  schemaTypes: page.schemaTypes
});

/** @param {unknown[]} types */
const normalizeSchemaTypes = (types) =>
  types
    .flatMap((type) => String(type || "").split(","))
    .map((type) => type.trim().toLowerCase())
    .filter(Boolean);

/** @param {DiscoveryFileInput} [file] */
const normalizeDiscoveryFile = (file = {}) => ({
  ok: Boolean(file.ok),
  ...(file.html ? { html: true } : {}),
  status: file.status ?? null,
  url: cleanText(file.url || "", 600),
  contentType: cleanText(file.contentType || file.content_type || "", 120),
  contentLength: Number(
    file.contentLength ||
      file.content_length ||
      new TextEncoder().encode(file.body || file.bodySample || file.body_sample || "").length
  ),
  bodySample: cleanText(file.bodySample || file.body_sample || file.body || "", 500),
  error: cleanText(file.error || "", 300)
});

/** @param {string} [value] */
function safePathLabel(value = "") {
  try {
    const url = new URL(value);
    return url.pathname === "/" ? "home" : url.pathname || "page";
  } catch {
    return "page";
  }
}

/** @param {TrafficRow[]} rows */
function buildTrafficIndex(rows) {
  /** @type {Map<string, { clicks: number, impressions: number, rows: number }>} */
  const byUrl = new Map();
  let rowCount = 0;
  for (const row of rows) {
    const pageUrl = row.pageUrl || row.page_url || row.page || row.url || row.landingPage || row.landing_page || "";
    const key = normalizePageKey(pageUrl);
    if (!key) continue;
    const clicks = positiveMetric(row.clicks ?? row.currentClicks ?? row.current_clicks);
    const impressions = positiveMetric(row.impressions ?? row.currentImpressions ?? row.current_impressions);
    const current = byUrl.get(key) || { clicks: 0, impressions: 0, rows: 0 };
    current.clicks += clicks;
    current.impressions += impressions;
    current.rows += 1;
    byUrl.set(key, current);
    rowCount += 1;
  }
  return { rowCount, byUrl };
}

/** @param {TrafficPage} page @param {TrafficIndex} trafficIndex */
const pageTraffic = (page, trafficIndex) =>
  trafficIndex.byUrl.get(normalizePageKey(page.url || page.pageUrl || "")) || { clicks: 0, impressions: 0 };

/** @param {TrafficPage[]} pages @param {TrafficIndex} trafficIndex */
function sumPageTraffic(pages, trafficIndex) {
  const seen = new Set();
  const total = { clicks: 0, impressions: 0, rows: 0 };
  for (const page of pages) {
    const key = normalizePageKey(page.url || page.pageUrl || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const traffic = trafficIndex.byUrl.get(key);
    if (!traffic) continue;
    total.clicks += traffic.clicks;
    total.impressions += traffic.impressions;
    total.rows += traffic.rows;
  }
  return total;
}

/** @template {TrafficPage} T @param {T[]} pages @param {TrafficIndex} trafficIndex */
const sortPagesByTraffic = (pages, trafficIndex) =>
  [...pages].sort((left, right) => {
    const a = pageTraffic(left, trafficIndex);
    const b = pageTraffic(right, trafficIndex);
    return b.clicks - a.clicks || b.impressions - a.impressions;
  });

/** @template {TrafficPage & { label?: unknown }} T @param {T[]} pages */
function uniquePages(pages) {
  const seen = new Set();
  /** @type {T[]} */
  const unique = [];
  for (const page of pages) {
    const key = normalizePageKey(page.url || page.pageUrl || "") || `${page.label || ""}|${unique.length}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(page);
  }
  return unique;
}

/** @param {ReadinessRepair[]} items @param {TrafficIndex} trafficIndex */
function prioritizeReadinessRepairs(items, trafficIndex) {
  const trafficRanked = Boolean(trafficIndex.rowCount);
  const scored = items.map((item) => ({ item, traffic: sumPageTraffic(item.affectedPages, trafficIndex) }));
  if (trafficRanked) {
    scored.sort(
      (left, right) =>
        right.traffic.clicks - left.traffic.clicks || right.traffic.impressions - left.traffic.impressions
    );
  }
  return scored.map((entry, index) => {
    const { clicks, impressions } = entry.traffic;
    let proof = "";
    if (trafficRanked) {
      proof =
        clicks || impressions
          ? `Imported Search Console rows show ${formatCount(clicks)} ${forCount(clicks, "click", "clicks")} and ${formatCount(impressions)} ${forCount(impressions, "impression", "impressions")} on the affected pages.`
          : "No imported Search Console rows matched these pages.";
    }
    return {
      ...entry.item,
      priority: index + 1,
      trafficRanked,
      trafficClicks: entry.traffic.clicks,
      trafficImpressions: entry.traffic.impressions,
      proof: proof ? `${entry.item.proof} ${proof}` : entry.item.proof
    };
  });
}

/** @param {unknown} [value] */
export function normalizePageKey(value = "") {
  try {
    const url = new URL(String(value || "").trim());
    url.hash = "";
    url.hostname = url.hostname.replace(/^www\./i, "").toLowerCase();
    const defaultPort = (url.protocol === "http:" && "80") || (url.protocol === "https:" && "443") || "";
    if (url.port === defaultPort) url.port = "";
    let path = url.pathname || "/";
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
    const port = url.port ? `:${url.port}` : "";
    return `${url.hostname}${port}${path}`;
  } catch {
    const raw = String(value || "");
    const defaultPort = /^https:/i.test(raw) ? "443" : /^http:/i.test(raw) ? "80" : "";
    return raw
      .split("#")[0]
      .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i, "")
      .replace(/^www\./i, "")
      .replace(defaultPort ? new RegExp(`^([^/]+):${defaultPort}(?=/|$)`) : /^$/, "$1")
      .replace(/\/$/, "")
      .trim()
      .toLowerCase();
  }
}

/** @param {unknown} value */
function positiveMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** @param {number} value */
const formatCount = (value) => Math.round(value).toLocaleString("en-US");

/** @param {ReadinessReport} [report] @param {number} [limit] */
export function fanOutSeeds(report = {}, limit = FAN_OUT_LIMITS.pages) {
  const pages = pageEvidenceRows(report.pages || []).filter(isIndexable);
  const rows =
    report.keywordRankAudit?.rows || report.keyword_rank_audit?.rows || report.keywordRows || report.keyword_rows || [];
  const byPage = topQueriesByPage(rows, 1);
  const seeds = pages
    .map((page, index) => {
      const top = byPage.get(normalizePageKey(page.url))?.[0];
      const heading = cleanText(page.h1s?.[0] || String(page.title || "").split(/\s+[|\-–—·:]\s+/)[0], 160);
      return {
        url: page.url,
        label: page.pageLabel,
        seed: top?.query || heading,
        source: top ? "search-console" : "heading",
        impressions: top?.impressions || 0,
        index
      };
    })
    .filter((row) => contentTokens(row.seed).length >= 1);
  seeds.sort((a, b) => b.impressions - a.impressions || a.index - b.index);
  const seen = new Set();
  return seeds
    .filter((row) => {
      const key = contentTokens(row.seed).sort().join(" ");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, Math.max(0, limit))
    .map(({ url, label, seed, source }) => ({ url, label, seed, source }));
}

/** @param {ReadinessReport} [report] @param {FanOutAnswer[]} [answers] @param {{ engine?: string, method?: string, model?: string, askedFrom?: string, generatedAt?: string }} [meta] */
export function fanOutResult(report = {}, answers = [], meta = {}) {
  const pages = new Map(pageEvidenceRows(report.pages || []).map((page) => [normalizePageKey(page.url), page]));
  const brand = new Set(contentTokens(hostLabel(report.url || "")));
  const rows = answers.map((answer) => {
    const page = pages.get(normalizePageKey(answer.url));
    const tokens = new Set(
      page
        ? contentTokens(
            `${page.title} ${page.description} ${page.headings.map((heading) => heading.text).join(" ")} ${page.bodyText}`
          )
        : []
    );
    const questions = fanOutCoverage(answer.questions || [], tokens, brand);
    return {
      url: answer.url,
      label: answer.label,
      seed: answer.seed,
      source: answer.source,
      error: answer.error || "",
      ...(answer.onPage ? { onPage: answer.onPage } : {}),
      questions,
      missing: questions.filter((question) => !question.covered).length
    };
  });
  const asked = rows.filter((row) => row.questions.length);
  const gaps = asked.filter((row) => row.missing > 0).sort((a, b) => b.missing - a.missing);
  const totalQuestions = asked.reduce((sum, row) => sum + row.questions.length, 0);
  const totalMissing = asked.reduce((sum, row) => sum + row.missing, 0);
  const lead = gaps[0];
  const repair = lead
    ? {
        issueId: "ai-answer-readiness-fan-out",
        severity: "warning",
        priority: 1,
        confidence: "needs-review",
        source: "ai-answer-readiness-proof",
        title: "AI Answer Readiness: pages skip the follow-up searches AI runs",
        affectedPages: gaps.map((row) => ({ url: row.url, label: row.label })),
        pageUrl: lead.url,
        pageLabel: lead.label,
        proof: `${totalMissing} of ${totalQuestions} follow-up ${forCount(totalQuestions, "search", "searches")} an AI engine generated ${forCount(totalMissing, "is", "are")} not answered on the page. For "${lead.seed}" on ${lead.label} it would also search ${lead.questions
          .filter((question) => !question.covered)
          .slice(0, 3)
          .map((question) => `"${question.query}"`)
          .join(", ")}.`,
        why: "AI search answers one question by running several narrower searches and quoting the pages that answer each. A page that covers the follow-ups gets quoted more than once; one that skips them hands those quotes to someone else.",
        fix: "On each listed page, add a short section per missing search: a heading in the searcher's words and a direct, specific answer in its first sentence. Skip any that don't fit the page and answer them on a better page instead.",
        acceptance: `Rerun the fan-out check. At least ${Math.round(FAN_OUT_LIMITS.minCoverage * 100)}% of each missing search's words appear on the page.`,
        estimatedEffort: "45-120 min",
        workType: "content"
      }
    : null;
  return {
    status: asked.length ? "ready" : "empty",
    engine: meta.engine || "",
    method: meta.method || "suggested",
    model: meta.model || "",
    askedFrom: meta.askedFrom || "",
    generatedAt: meta.generatedAt || "",
    summary: { pagesAsked: asked.length, questions: totalQuestions, missing: totalMissing },
    pages: rows,
    repair
  };
}
