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

function teaserTitle(title) {
  const key = issuePatternKey(title);
  return PAGE_DETAIL.test(key) ? "" : key;
}

function teaserArea(title) {
  const text = String(title || "");
  return AREAS.find(([, pattern]) => pattern.test(text))?.[0] || "Other";
}

function teaserSummary(report = {}) {
  const findings = (Array.isArray(report.findings) ? report.findings : []).filter((finding) =>
    SEVERITIES.includes(String(finding?.severity || ""))
  );
  const points = problemPoints(report);
  const areas = new Map();
  const counts = { critical: 0, warning: 0, notice: 0 };
  const pages = new Set();
  const stake = clicksAtStake(findings, report.searchPerformance);
  const locked = findings.map((finding, index) => {
    const severity = String(finding.severity);
    const area = teaserArea(finding.title);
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
  const rank = (severity) => SEVERITIES.indexOf(severity);
  locked.sort((a, b) => rank(a.severity) - rank(b.severity) || b.scoreGain - a.scoreGain);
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
      area: teaserArea(finding.title),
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
    multiLocation: multiLocationTeaser(report.multiLocation),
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
