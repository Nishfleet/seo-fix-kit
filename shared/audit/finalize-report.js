import { scoreBreakdown, scoreFindings } from "../fix-patterns.js";
import { labelPlatformLimits } from "../platform-limits.js";
import { projectedScore, withScoreGains } from "../score-gains.js";
import { rankRepairPlanByBuyingPages, rankRepairPlanBySearchValue } from "../search-data.js";
import { severityRank } from "../text.js";
import { isBrokenResource, pathLabel } from "./page-helpers.js";

/** @description Sets the report's findings and everything derived from them, in one place: score, summary, page
 * summaries and the repair plan built from the findings followed by every extra repair list in the order it was added.
 * @template {object} R
 * @param {R} report
 * @param {import("./types").AuditFinding[]} findings
 * A served-error report is `unscored`: its score stays 0, because the site itself never loaded.
 * @param {{ pages: import("./types").CrawledPage[], startUrl: string, maxPages: number, extraRepairs?: import("./types").RepairPlanItem[][], unscored?: boolean }} context
 */
export function scoreReport(report, findings, { pages, startUrl, maxPages, extraRepairs = [], unscored = false }) {
  const repairPlan = extraRepairs.reduce((plan, extra) => mergeRepairPlans(plan, extra), buildRepairPlan(findings));
  return Object.assign(report, {
    findings,
    score: unscored ? 0 : scoreFindings(findings),
    summary: summarize(findings, pages, maxPages),
    pageSummaries: buildPageSummaries(pages, findings, startUrl),
    repairPlan
  });
}

/** @description Scores the report from its final findings, then adds score gains, ranks the plan by search value,
 * labels platform limits and sets the projected score. Nothing scores the report after this.
 * @template {{ searchPerformance?: import("../search-data.js").SearchPerformance | null, pages?: import("./types").AuditPage[] }} R
 * @param {R} report
 * @param {import("./types").AuditFinding[]} findings
 * @param {{ pages: import("./types").CrawledPage[], startUrl: string, maxPages: number, extraRepairs?: import("./types").RepairPlanItem[][] }} context
 */
export function finalizeReport(report, findings, context) {
  const scored = scoreReport(report, findings, context);
  scored.repairPlan = rankRepairPlanByBuyingPages(
    rankRepairPlanBySearchValue(withScoreGains(scored.repairPlan, findings), scored.searchPerformance),
    scored.searchPerformance
  );
  Object.assign(scored, labelPlatformLimits(scored));
  return Object.assign(scored, { projectedScore: projectedScore(scored.repairPlan, scored.findings, scored.score) });
}

/** @description The repair plan built from the findings: every problem, most severe first, with its effort, kind of work and how to check it is fixed.
 * @param {import("./types").AuditFinding[]} findings
 * @returns {import("./types").RepairPlanItem[]}
 */
export function buildRepairPlan(findings) {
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

/** @description Appends extra repair steps to a plan and renumbers the priorities.
 * @param {import("./types").RepairPlanItem[]} [basePlan]
 * @param {import("./types").RepairPlanItem[] | null} [extraItems]
 */
export function mergeRepairPlans(basePlan = [], extraItems = []) {
  return [...basePlan, ...(extraItems || [])].map((item, index) => ({ ...item, priority: index + 1 }));
}

const PAGESPEED_WORDS = ["pagespeed", "largest contentful paint", "total blocking time", "layout shift"];

/** @type {[(string | string[])[], string][]} */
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

/** @type {[(string | string[])[], string][]} */
const WORK_TYPE_RULES = [
  [["title", "description", "thin", "alt"], "content"],
  [["schema", "canonical", "viewport", "social"], "code"],
  [["broken link", "broken image"], "content"],
  [["robots", "sitemap", "redirect", "hreflang", "https", "security", "slow", "large", ...PAGESPEED_WORDS], "technical"]
];

/** @type {[(string | string[])[], string][]} */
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

/** @param {[(string | string[])[], string][]} rules
 * @param {import("./types").AuditFinding} finding
 * @param {string} fallback
 */
function titleMatch(rules, finding, fallback) {
  const title = (finding.title || "").toLowerCase();
  /** @param {string | string[]} word @returns {boolean} */
  const has = (word) => (Array.isArray(word) ? word.every(has) : title.includes(word));
  return rules.find(([words]) => words.some(has))?.[1] ?? fallback;
}

/** @description One summary row per crawled page: its status, score, counts, content facts and link scores.
 * @param {import("./types").CrawledPage[]} pages
 * @param {import("./types").AuditFinding[]} findings
 * @param {string} startUrl
 */
export function buildPageSummaries(pages, findings, startUrl) {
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

/** @description The report summary: pages scanned, counts by severity and the score breakdown.
 * @param {import("./types").AuditFinding[]} findings
 * @param {import("./types").AuditPage[]} pages
 * @param {number} maxPages
 */
export function summarize(findings, pages, maxPages) {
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
