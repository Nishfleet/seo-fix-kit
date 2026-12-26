import { ISSUE_CATEGORIES, issueCategory } from "./issue-list.js";
import { competitorPlaybookTeaser } from "./competitor-playbook.js";
import { linkProfileTeaser } from "./link-graph.js";
import { linkOpportunitiesTeaser, reportLinkOpportunities } from "./link-opportunities.js";
import { localRankGridTeaser } from "./local-rank-grid.js";
import { cruxHistoryTeaser } from "./crux-history.js";
import { paidAdsTeaser } from "./paid-ads.js";
import { postStackTeaser } from "./post-stack.js";
import { localDepthTeaser } from "./local-depth.js";
import { multiLocationTeaser } from "./multi-location.js";
import { localSeoPackTeaser } from "./local-seo-pack.js";
import { rankTrackingTeaser } from "./rank-tracking.js";
import { clicksAtStake } from "./proof-forecast.js";
import { reportServedError } from "./served-error.js";
import { issuePatternKey, problemPoints } from "./fix-patterns.js";

/** @typedef {"critical" | "warning" | "notice"} Severity */
/** @typedef {{ id?: unknown, title?: unknown, severity?: unknown, pageUrl?: string, pages?: string[] }} TeaserFinding */
/** @typedef {import("./post-stack.js").PostStackReport} PostStackReport */
/** @typedef {NonNullable<Parameters<typeof rankTrackingTeaser>[0]> & NonNullable<PostStackReport["rankTracking"]>} TeaserRankTracking */
/** @typedef {{ id?: unknown, label?: unknown, pages?: unknown, open?: unknown }} TeaserVertical */
/** @typedef {{
 *   id?: string, url?: string, origin?: string, scannedAt?: string, score?: unknown, servedError?: unknown,
 *   findings?: TeaserFinding[], pages?: PostStackReport["pages"],
 *   searchPerformance?: Parameters<typeof clicksAtStake>[1],
 *   summary?: { pagesScanned?: unknown, critical?: unknown, warnings?: unknown, notices?: unknown, guardedFalsePositives?: unknown, totalFindings?: unknown } | null,
 *   projectedScore?: { from?: unknown, to?: unknown, fixes?: unknown } | null,
 *   renderCoverage?: { rendered?: unknown } | null,
 *   keywordIdeas?: { status?: string, ideas: { monthly: number }[] } | null,
 *   linkProfile?: Parameters<typeof linkProfileTeaser>[0],
 *   rankTracking?: TeaserRankTracking | null,
 *   brandAuthority?: { score?: unknown } | null,
 *   competitorPlaybook?: Parameters<typeof competitorPlaybookTeaser>[0],
 *   localRankGrid?: Parameters<typeof localRankGridTeaser>[0],
 *   cruxHistory?: Parameters<typeof cruxHistoryTeaser>[0],
 *   paidAds?: Parameters<typeof paidAdsTeaser>[0],
 *   storeMarkup?: { status?: string, score?: unknown, grade?: unknown, products?: unknown } | null,
 *   verticalAudit?: { status?: string, verticals?: TeaserVertical[] } | null,
 *   localSeoPack?: Parameters<typeof localSeoPackTeaser>[0],
 *   localDepth?: Parameters<typeof localDepthTeaser>[0],
 *   multiLocation?: Parameters<typeof multiLocationTeaser>[0],
 *   reportDelta?: { pageChanges?: { status?: string, criticalCount?: unknown, changesCount?: unknown } | null } | null
 * }} TeaserReport */

const CATEGORY_LABELS = new Map(ISSUE_CATEGORIES.map((category) => [category.key, category.label]));

/** @type {Array<[string, RegExp]>} */
const AREAS = [
  [
    "Paid ads",
    /\b(Google Ads|ad pixels?|ad click IDs|ad conversion tags?|consent mode|call to action|privacy policy link)\b/i
  ],
  [
    "Security",
    /\b(https|hsts|security|ssl|tls|certificate|spf|dmarc|cookies|vulnerabilit(y|ies)|private files|plain http|localhost|protocol-relative|noopener)\b/i
  ],
  [
    "Content quality",
    /\b(helpful content|template pages|best-of lists|third-party content|trust pages|verifiable author|stock photos|clickbait|google discover|lost clicks from their peak|earn no search clicks|merge, noindex or improve|noindexed pages still show)\b|affiliate links with no disclosure|newer year than the content|tl;dr or key takeaways|table of contents|<article> and <time>|authors show no credentials|hard for ai answers to quote|match what google shows|button in the first screen|value proposition above the fold|too many fields|testimonials or customer logos/i
  ],
  ["Google listings", /\b(Business Profile|Google Shopping|Google reviews?|Google rating)\b/],
  ["AI crawler access", /\b(gptbot|claudebot|perplexity|ai crawlers?|answer bot|llms\.txt)\b/i],
  ["AI answers", /\bAI Answer Readiness\b/],
  ["Indexing", /\b(robots\.txt|noindex|sitemap|canonical|hreflang|redirect|soft 404|trailing slash|404 page)/i],
  [
    "Speed",
    /\b(slow|pagespeed|contentful paint|blocking time|layout shift|large (html|image)|transfer|render-blocking|ttfb|http\/1\.1|compression|cached|fonts?|much larger|below the fold|dom|javascript errors)\b/i
  ],
  [
    "Search snippets",
    /\b(title|meta description|social|og:|share image|touch icon|snippets?|favicon|meta keywords|hard to read|spelling)\b/i
  ],
  [
    "Page structure",
    /\b(h1|heading|thin|content|alt attribute|language|doctype|encoding|viewport|alt text|placeholder|head or body|duplicate ids|plays sound|mobile visitors)\b/i
  ],
  ["Links", /\blinks?\b|\bimages?\b|\bmenu\b/i],
  ["Structured data", /\b(structured data|schema|json-ld)\b/i]
];

const SEVERITIES = ["critical", "warning", "notice"];

const TEASER_AREAS = [...AREAS.map(([name]) => name), "Other"];

const PAGE_DETAIL = /https?:\/\/|(?:^|[\s(])\/[\w%~-]|["“”«»]|\{[^}]*\}/;

/** @param {unknown} title */
function teaserTitle(title) {
  const key = issuePatternKey(title);
  return PAGE_DETAIL.test(key) ? "" : key;
}

/** @param {unknown} title @returns {string} */
function teaserArea(title) {
  const text = String(title || "");
  return AREAS.find(([, pattern]) => pattern.test(text))?.[0] || "Other";
}

/** @param {{ title?: unknown }} finding @returns {string} the area the unlocked report files this problem under */
function reportArea(finding) {
  return CATEGORY_LABELS.get(issueCategory({ title: String(finding.title || "") })) || "Other";
}

/** @param {TeaserReport} [report] */
function teaserSummary(report = {}) {
  const findings = (Array.isArray(report.findings) ? report.findings : []).filter((finding) =>
    SEVERITIES.includes(String(finding?.severity || ""))
  );
  const points = problemPoints(report);
  /** @type {Map<string, { area: string } & Record<Severity, number>>} */
  const areas = new Map();
  const counts = { critical: 0, warning: 0, notice: 0 };
  /** @type {Set<string>} */
  const pages = new Set();
  const stake = clicksAtStake(findings, report.searchPerformance);
  const locked = findings.map((finding, index) => {
    /** @description findings keeps only those whose severity is one of SEVERITIES */
    const severity = /** @type {Severity} */ (String(finding.severity));
    const area = reportArea(finding);
    const row = areas.get(area) || { area, critical: 0, warning: 0, notice: 0 };
    row[severity] += 1;
    counts[severity] += 1;
    areas.set(area, row);
    if (finding.pageUrl) pages.add(String(finding.pageUrl));
    return {
      id: String(finding.id || `issue-${index + 1}`),
      title: teaserTitle(finding.title),
      severity,
      area,
      scoreGain: points(finding),
      clicksAtStake: stake.byFinding.get(String(finding.id)) || 0
    };
  });
  /** @param {string} severity */
  const rank = (severity) => SEVERITIES.indexOf(severity);
  locked.sort((a, b) => rank(a.severity) - rank(b.severity) || b.scoreGain - a.scoreGain);
  /** @type {Map<string, { id: string, title: string, severity: string, area: string, pages: number, scoreGain: number }>} */
  const grouped = new Map();
  findings.forEach((finding) => {
    const key = issuePatternKey(finding.title);
    const row = grouped.get(key);
    const severity = String(finding.severity);
    if (row) {
      row.pages += 1;
      if (rank(severity) < rank(row.severity)) row.severity = severity;
      return;
    }
    grouped.set(key, {
      id: `problem-${grouped.size + 1}`,
      title: teaserTitle(finding.title),
      severity,
      area: reportArea(finding),
      pages: 1,
      scoreGain: points(finding)
    });
  });
  const problems = [...grouped.values()].sort(
    (a, b) => rank(a.severity) - rank(b.severity) || b.scoreGain - a.scoreGain
  );
  return {
    problems,
    total: findings.length,
    ...counts,
    pages: pages.size,
    clicksAtStake: stake.total,
    areas: [...areas.values()].sort(
      (a, b) => b.critical - a.critical || b.warning - a.warning || b.notice - a.notice || a.area.localeCompare(b.area)
    ),
    locked
  };
}

/** @param {TeaserReport} [report] @param {Record<string, unknown>} [extra] */
function teaseReport(report = {}, extra = {}) {
  const summary = report.summary || {};
  const served = reportServedError(report);
  return {
    teaser: true,
    id: report.id || "",
    url: report.url || "",
    origin: report.origin || "",
    scannedAt: report.scannedAt || "",
    score: typeof report.score === "number" ? report.score : null,
    ...(served ? { servedError: served } : {}),
    projectedScore: report.projectedScore
      ? { from: report.projectedScore.from, to: report.projectedScore.to, fixes: report.projectedScore.fixes }
      : null,
    summary: {
      pagesScanned: Number(summary.pagesScanned || 0),
      pagesRendered: Number(report.renderCoverage?.rendered ?? summary.pagesScanned ?? 0),
      critical: Number(summary.critical || 0),
      warnings: Number(summary.warnings || 0),
      notices: Number(summary.notices || 0),
      guardedFalsePositives: Number(summary.guardedFalsePositives || 0),
      totalFindings: Number(summary.totalFindings || 0)
    },
    locked: teaserSummary(report),
    keywordIdeas:
      report.keywordIdeas?.status === "ready"
        ? {
            status: "locked",
            count: report.keywordIdeas.ideas.length,
            monthly: report.keywordIdeas.ideas.reduce((sum, idea) => sum + idea.monthly, 0)
          }
        : null,
    linkProfile: linkProfileTeaser(report.linkProfile),
    linkOpportunities: linkOpportunitiesTeaser(reportLinkOpportunities(report)),
    postStacks: postStackTeaser(report),
    rankTracking: rankTrackingTeaser(report.rankTracking),
    brandAuthority: report.brandAuthority ? { score: Number(report.brandAuthority.score) || 0 } : null,
    competitorPlaybook: competitorPlaybookTeaser(report.competitorPlaybook),
    localRankGrid: localRankGridTeaser(report.localRankGrid),
    cruxHistory: cruxHistoryTeaser(report.cruxHistory),
    paidAds: paidAdsTeaser(report.paidAds),
    storeMarkup:
      report.storeMarkup?.status === "ready"
        ? {
            status: "locked",
            score: report.storeMarkup.score,
            grade: report.storeMarkup.grade,
            products: report.storeMarkup.products
          }
        : null,
    verticalAudit:
      report.verticalAudit?.status === "ready"
        ? {
            status: "locked",
            verticals: (report.verticalAudit.verticals || []).map((item) => ({
              id: item.id,
              label: item.label,
              pages: item.pages,
              open: item.open
            }))
          }
        : null,
    localSeoPack: localSeoPackTeaser(report.localSeoPack),
    localDepth: localDepthTeaser(report.localDepth),
    multiLocation: multiLocationTeaser(
      /** @description multiLocationTeaser checks !audit, so a report without the section (undefined) gets null too @type {Parameters<typeof multiLocationTeaser>[0]} */ (
        report.multiLocation
      )
    ),
    pageChanges:
      report.reportDelta?.pageChanges?.status === "ready"
        ? {
            status: "locked",
            critical: Number(report.reportDelta.pageChanges.criticalCount || 0),
            changes: Number(report.reportDelta.pageChanges.changesCount || 0)
          }
        : null,
    ...extra
  };
}

export { SEVERITIES, TEASER_AREAS, teaseReport, teaserArea, teaserSummary };
