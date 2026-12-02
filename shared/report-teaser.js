import { linkProfileTeaser } from "./link-graph.js";
import { rankTrackingTeaser } from "./rank-tracking.js";

const AREAS = [
  ["AI crawler access", /\b(gptbot|claudebot|perplexity|ai crawlers?|answer bot|llms\.txt)\b/i],
  ["AI answers", /\bAI Answer Readiness\b/],
  ["Indexing", /\b(robots\.txt|noindex|sitemap|canonical|hreflang|redirect|soft 404)/i],
  [
    "Speed",
    /\b(slow|pagespeed|contentful paint|blocking time|layout shift|large (html|image)|transfer|render-blocking)\b/i
  ],
  ["Search snippets", /\b(title|meta description|social|og:|share image|touch icon)\b/i],
  ["Page structure", /\b(h1|heading|thin|content|alt attribute|language|doctype|encoding|viewport)\b/i],
  ["Links", /\blinks?\b|\bimages?\b|\bmenu\b/i],
  ["Structured data", /\b(structured data|schema|json-ld)\b/i],
  ["Security", /\b(https|hsts|security)\b/i]
];

const SEVERITIES = ["critical", "warning", "notice"];

/** @param {unknown} title
 * @returns {string}
 */
function teaserArea(title) {
  const text = String(title || "");
  return AREAS.find(([, pattern]) => pattern.test(text))?.[0] || "Other";
}

/** @param {Record<string, any>} report
 * @returns {{ total: number, critical: number, warning: number, notice: number, pages: number, areas: { area: string, critical: number, warning: number, notice: number }[], locked: { id: string, severity: string, area: string, scoreGain: number }[] }}
 */
function teaserSummary(report = {}) {
  const findings = (Array.isArray(report.findings) ? report.findings : []).filter((finding) =>
    SEVERITIES.includes(String(finding?.severity || ""))
  );
  const plan = Array.isArray(report.repairPlan) ? report.repairPlan : [];
  /** @type {Map<string, { area: string, critical: number, warning: number, notice: number }>} */
  const areas = new Map();
  const counts = { critical: 0, warning: 0, notice: 0 };
  const pages = new Set();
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
      severity,
      area,
      scoreGain: Number(plan.find((item) => item.title === finding.title)?.scoreGain || 0)
    };
  });
  const rank = (severity) => SEVERITIES.indexOf(severity);
  locked.sort((a, b) => rank(a.severity) - rank(b.severity) || b.scoreGain - a.scoreGain);
  return {
    total: findings.length,
    ...counts,
    pages: pages.size,
    areas: [...areas.values()].sort(
      (a, b) => b.critical - a.critical || b.warning - a.warning || b.notice - a.notice || a.area.localeCompare(b.area)
    ),
    locked
  };
}

/** @param {Record<string, any>} report
 * @param {Record<string, unknown>} [extra]
 * @returns {Record<string, unknown>}
 */
function teaseReport(report = {}, extra = {}) {
  const summary = report.summary || {};
  return {
    teaser: true,
    id: report.id || "",
    url: report.url || "",
    origin: report.origin || "",
    scannedAt: report.scannedAt || "",
    score: typeof report.score === "number" ? report.score : null,
    projectedScore: report.projectedScore
      ? { from: report.projectedScore.from, to: report.projectedScore.to, fixes: report.projectedScore.fixes }
      : null,
    summary: {
      pagesScanned: Number(summary.pagesScanned || 0),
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
    rankTracking: rankTrackingTeaser(report.rankTracking),
    ...extra
  };
}

export { SEVERITIES, teaseReport, teaserArea, teaserSummary };
