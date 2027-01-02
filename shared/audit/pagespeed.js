/** @description Reads Google PageSpeed Insights results for the audit: when to ask for them, turning the raw response into lab and field metrics and the top opportunities, and the rendered performance summary for the home page. */
import { PERFORMANCE_LIMITS } from "./limits.js";
import { formatBytes, isLocalhost } from "./page-helpers.js";

/** @typedef {{ id?: string, title?: string, description?: string, numericValue?: number, displayValue?: string, score?: number | null, scoreDisplayMode?: string, details?: { overallSavingsMs?: number, overallSavingsBytes?: number, debugData?: { wastedBytes?: number } }, metricSavings?: Record<string, number> }} LighthouseAudit */
/** @typedef {{ score?: number | null, auditRefs?: { id: string }[] }} LighthouseCategory */
/** @typedef {{ audits?: Record<string, LighthouseAudit>, categories?: Record<string, LighthouseCategory> }} LighthouseResult */
/** @typedef {{ percentile?: number, category?: string }} FieldMetric */
/** @typedef {{ lighthouseResult?: LighthouseResult, loadingExperience?: { metrics?: Record<string, FieldMetric>, overall_category?: string, origin_fallback?: boolean }, analysisUTCTimestamp?: string, id?: string }} PageSpeedResponse */

/** @param {string} startUrl
 * @param {{ pageSpeed?: boolean, disabled?: boolean }} [options]
 * @returns {boolean}
 */
export function shouldRunPageSpeed(startUrl, options = {}) {
  if (options.pageSpeed === false || options.disabled) return false;
  if (options.pageSpeed === true) return true;
  const parsed = new URL(startUrl);
  return ["http:", "https:"].includes(parsed.protocol) && !isLocalhost(parsed.hostname);
}

/** @param {PageSpeedResponse} [raw] */
export function parsePageSpeedResult(raw = {}) {
  const lighthouse = raw.lighthouseResult || {};
  const audits = lighthouse.audits || {};
  const rawScore = lighthouse.categories?.performance?.score;
  const performanceScore =
    typeof rawScore === "number" && Number.isFinite(rawScore) ? Math.round(rawScore * 100) : null;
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

/** @param {LighthouseResult} [lighthouse] */
export function agenticBrowsingOf(lighthouse = {}) {
  const category = lighthouse.categories?.["agentic-browsing"] || lighthouse.categories?.agenticBrowsing;
  if (!category?.auditRefs?.length) return null;
  const audits = category.auditRefs.flatMap((ref) => {
    const audit = lighthouse.audits?.[ref.id];
    if (!audit) return [];
    const result =
      typeof audit.score !== "number" ||
      ["notApplicable", "manual", "informative"].includes(String(audit.scoreDisplayMode))
        ? "n/a"
        : audit.score >= 1
          ? "pass"
          : "fail";
    return [{ id: ref.id, title: String(audit.title || ref.id).slice(0, 120), result }];
  });
  const scored = audits.filter((audit) => audit.result !== "n/a");
  return { passed: scored.filter((audit) => audit.result === "pass").length, total: scored.length, audits };
}

/** @param {LighthouseAudit} [audit] */
function metricFromAudit(audit = {}) {
  return {
    title: audit.title || "",
    value: Number(audit.numericValue || 0),
    display: audit.displayValue || formatMetricValue(audit.numericValue),
    score: typeof audit.score === "number" ? Math.round(audit.score * 100) : null
  };
}

/** @param {FieldMetric | undefined} metric
 * @param {"ms" | "ratio"} unit
 */
function fieldMetric(metric, unit) {
  if (!metric) return null;
  const percentile = unit === "ratio" ? Number(metric.percentile || 0) / 100 : Number(metric.percentile || 0);
  return {
    percentile,
    display: unit === "ratio" ? percentile.toFixed(2) : `${Math.round(percentile)}ms`,
    category: metric.category || ""
  };
}

/** @description What /checks calls each opportunity. A report words it as PageSpeed does. */
export const PAGESPEED_OPPORTUNITY_CHECKS = {
  "render-blocking-insight": "Lighthouse: files block the first paint",
  "unused-javascript": "Lighthouse: unused JavaScript is downloaded",
  "unused-css-rules": "Lighthouse: unused CSS is downloaded",
  "unminified-javascript": "Lighthouse: JavaScript is not minified",
  "unminified-css": "Lighthouse: CSS is not minified",
  "image-delivery-insight": "Lighthouse: images are heavier than they need to be",
  "offscreen-images": "Lighthouse: offscreen images load too early",
  "total-byte-weight": "Lighthouse: the page downloads too much",
  "document-latency-insight": "Lighthouse: the page itself arrives slowly",
  "lcp-breakdown-insight": "Lighthouse: the largest element paints late",
  "lcp-discovery-insight": "Lighthouse: the largest image is found late",
  "cache-insight": "Lighthouse: files are cached too briefly",
  "cls-culprits-insight": "Lighthouse: elements shift while loading",
  "network-dependency-tree-insight": "Lighthouse: requests wait on each other",
  "font-display-insight": "Lighthouse: fonts hide text while loading",
  "third-parties-insight": "Lighthouse: third-party code slows the page",
  "legacy-javascript-insight": "Lighthouse: old JavaScript is sent to new browsers",
  "duplicated-javascript-insight": "Lighthouse: the same JavaScript is sent twice",
  "dom-size-insight": "Lighthouse: the page has too many elements",
  "forced-reflow-insight": "Lighthouse: scripts force the layout to be worked out again",
  "viewport-insight": "Lighthouse: the viewport is not set up for phones"
};

/** @type {[string, string[]][]} */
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

/** @param {Record<string, LighthouseAudit>} [audits]
 * @returns {string[]}
 */
export function pageSpeedOpportunityIds(audits = {}) {
  return PAGESPEED_OPPORTUNITIES.map(
    ([current, legacy]) =>
      [current, ...legacy].find((id) => audits[id] && audits[id].scoreDisplayMode !== "notApplicable") || ""
  ).filter(Boolean);
}

/** @param {LighthouseAudit} [audit]
 * @returns {number}
 */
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

/** @param {Record<string, LighthouseAudit>} [audits] */
function topPageSpeedOpportunities(audits = {}) {
  return pageSpeedOpportunityIds(audits)
    .flatMap((id) => {
      const audit = audits[id];
      const savingsMs = auditSavingsMs(audit);
      const savingsBytes = Number(audit.details?.overallSavingsBytes || audit.details?.debugData?.wastedBytes || 0);
      const score = typeof audit.score === "number" ? audit.score : null;
      const hasSavings = savingsMs > 0 || savingsBytes > 0;
      const failed = score !== null && score < 0.9;
      if (!hasSavings && !failed) return [];
      return [
        {
          id,
          title: audit.title || id,
          description: audit.description || "",
          displayValue: audit.displayValue || "",
          score: score === null ? null : Math.round(score * 100),
          savingsMs,
          savingsBytes
        }
      ];
    })
    .sort((a, b) => b.savingsMs - a.savingsMs || b.savingsBytes - a.savingsBytes)
    .slice(0, 5);
}

/** @param {import("./types").AuditPage | null | undefined} homePage */
export function buildRenderedPerformanceSummary(homePage) {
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

/** @param {number | null} score
 * @returns {string}
 */
function scoreCategory(score) {
  if (score === null || !Number.isFinite(score)) return "";
  if (score >= 90) return "fast";
  if (score >= PERFORMANCE_LIMITS.needsImprovementScore) return "good";
  if (score >= PERFORMANCE_LIMITS.poorScore) return "needs-improvement";
  return "poor";
}

/** @param {unknown} value
 * @returns {string}
 */
function formatMetricValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  return number >= 1000 ? `${(number / 1000).toFixed(1)}s` : `${Math.round(number)}ms`;
}
