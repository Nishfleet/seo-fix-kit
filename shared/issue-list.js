import { issuePatternKey } from "./fix-patterns.js";
import { tableCsv } from "./table-csv.js";
import { holdsTerm, searchTerm } from "./quoted-value.js";

const CATEGORY_RULES = [
  {
    key: "quality",
    label: "Content quality",
    pattern:
      /helpful content|template pages|best-of lists|third-party content|trust pages|verifiable author|stock photos|clickbait|google discover|lost clicks from their peak|earn no search clicks|merge, noindex or improve|affiliate links with no disclosure|newer year than the content|tl;dr or key takeaways|table of contents|<article> and <time>|authors show no credentials|hard for ai answers to quote|match what google shows|button in the first screen|value proposition above the fold|too many fields|testimonials or customer logos/i
  },
  {
    key: "privacy",
    label: "Privacy & consent",
    pattern:
      /trackers? (?:load|run|still)|cookie banner|consent tool|global privacy control|do not sell|publisher ads|chat widget loads|tcf\b/i
  },
  {
    key: "ai",
    label: "AI search",
    pattern: /\b(llms\.txt|ai (?:crawler|answer|overview|bot)|gptbot|claudebot|perplexity|chatgpt)\b/i
  },
  {
    key: "links",
    label: "Links",
    pattern: /(?:broken|redirected|internal|external) links?|anchor text|orphan|nofollow/i
  },
  {
    key: "indexing",
    label: "Indexing",
    pattern: /noindex|canonical|robots|sitemap|index|crawl|redirect|status|404|soft 404|5\d\d|hreflang/i
  },
  { key: "structured", label: "Structured data", pattern: /schema|structured data|json-ld|rich result|breadcrumb/i },
  {
    key: "speed",
    label: "Speed",
    pattern: /\b(lcp|cls|inp|ttfb|fcp)\b|slow|load|speed|performance|render-blocking|oversized|\bmb\b|\bkb\b|cache/i
  },
  { key: "images", label: "Images", pattern: /image|\balt\b|webp|avif/i },
  { key: "links", label: "Links", pattern: /link|anchor|orphan|nofollow/i },
  { key: "security", label: "Security", pattern: /https|http:|mixed content|security|header|tls|certificate|hsts/i },
  {
    key: "mobile",
    label: "Mobile & accessibility",
    pattern: /viewport|mobile|tap target|contrast|aria|\blang\b|accessib|font size/i
  },
  {
    key: "content",
    label: "Content",
    pattern: /title|description|h1|heading|content|thin|duplicate|word|text|readab|spelling|open graph|og:/i
  }
];

export const ISSUE_CATEGORIES = [
  ...new Map(CATEGORY_RULES.map(({ key, label }) => [key, { key, label }])).values(),
  { key: "other", label: "Other" }
];

/** @description Groups that cut across areas: a problem keeps its one area and can also sit in a group. "Lens-ready"
 * holds what stops Google Lens, Circle to Search and Google Images from finding and matching a site's images. */
export const ISSUE_GROUPS = [
  {
    key: "lens",
    label: "Lens-ready images",
    pattern:
      /images missing alt|image alt text is too long|file names and alt text|not in an image sitemap|images load only as css backgrounds|lazy-loaded images have no real src|noimageindex|broken images|licensable image markup|image rights metadata|product images are smaller/i
  }
];

const GROUP_KEYS = new Set(ISSUE_GROUPS.map((group) => group.key));

/** @param {{ title?: string }} finding
 * @param {string} key an area key from ISSUE_CATEGORIES or a group key from ISSUE_GROUPS
 * @returns {boolean} whether the problem belongs under that choice in the Area filter */
export function issueInArea(finding = {}, key = "all") {
  if (key === "all") return true;
  if (!GROUP_KEYS.has(key)) return issueCategory(finding) === key;
  const group = ISSUE_GROUPS.find((item) => item.key === key);
  return Boolean(group?.pattern.test(issuePatternKey(finding.title)));
}

export const ISSUE_SORTS = [
  { key: "priority", label: "Priority" },
  { key: "severity", label: "Severity" },
  { key: "pages", label: "Most pages" },
  { key: "points", label: "Most points" },
  { key: "title", label: "A to Z" }
];

/** @type {Record<string, number>} */
const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };

/** @param {any} [finding] @returns {string} */
export function issueCategory(finding = {}) {
  const text = issuePatternKey(finding.title);
  for (const rule of CATEGORY_RULES) if (rule.pattern.test(text)) return rule.key;
  return "other";
}

/** @param {any} finding @returns {string} */
const pageOf = (finding) => finding.finalUrl || finding.pageUrl || "";

/** @param {any[]} [issues] @returns {Map<string, number>} */
export function patternPageCounts(issues = []) {
  /** @type {Map<string, Set<unknown>>} */
  const pages = new Map();
  for (const issue of issues) {
    const key = issuePatternKey(issue.title);
    const set = pages.get(key) || new Set();
    set.add(pageOf(issue) || issue.id || issue.title);
    pages.set(key, set);
  }
  return new Map([...pages].map(([key, set]) => [key, set.size]));
}

/** @typedef {(finding: any) => number} PointsOf a problem's points, from problemPoints(report) */

/** @param {any[]} issues
 * @param {{ query?: string, category?: string, severity?: string, sort?: string, points?: PointsOf }} [options] */
export function visibleIssueList(
  issues = [],
  { query = "", category = "all", severity = "all", sort = "priority", points = NO_POINTS } = {}
) {
  const words = searchTerm(query).toLowerCase().split(/\s+/).filter(Boolean);
  /** @param {any} issue */
  const matches = (issue) => {
    if (severity !== "all" && issue.severity !== severity) return false;
    if (!issueInArea(issue, category)) return false;
    if (!words.length) return true;
    const haystack = [issue.title, issue.evidence, issue.fix, issue.pageLabel, pageOf(issue)].join(" ").toLowerCase();
    return words.every((word) => holdsTerm(haystack, word));
  };
  const filtered = issues.filter(matches);
  if (sort === "priority") return filtered;
  const order = new Map(issues.map((issue, index) => [issue, index]));
  const counts = patternPageCounts(issues);
  /** @param {any} a @param {any} b */
  const tie = (a, b) => /** @type {number} */ (order.get(a)) - /** @type {number} */ (order.get(b));
  const by = /** @type {Record<string, (a: any, b: any) => number>} */ ({
    severity: (a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3),
    pages: (a, b) => (counts.get(issuePatternKey(b.title)) || 0) - (counts.get(issuePatternKey(a.title)) || 0),
    points: (a, b) => points(b) - points(a),
    title: (a, b) => String(a.title || "").localeCompare(String(b.title || ""))
  })[sort];
  return by ? [...filtered].sort((a, b) => by(a, b) || tie(a, b)) : filtered;
}

/** @param {any} finding @param {any[]} [issues] @returns {string[]} */
export function affectedUrls(finding, issues = []) {
  const key = issuePatternKey(finding.title);
  const urls = issues
    .filter((issue) => issuePatternKey(issue.title) === key)
    .map(pageOf)
    .filter(Boolean);
  return [...new Set(urls.length ? urls : [pageOf(finding)].filter(Boolean))];
}

/** @type {Record<string, string>} */
const SEVERITY_LABEL = { critical: "Critical", warning: "Warning", notice: "Notice", good: "Passed" };

/** @param {string} severity @returns {string} */
export const severityLabel = (severity) => SEVERITY_LABEL[severity] || severity || "";

export const POINTS_HEADER = "Points if fixed (whole problem)";

const NO_POINTS = () => 0;

/** @param {PointsOf} points @returns {(issue: any) => number | ""} each problem's points on its first row only, so
 * the column never adds up past what fixing everything could give. */
function firstRowPoints(points) {
  const seen = new Set();
  return (issue) => {
    const key = issuePatternKey(issue.title);
    if (seen.has(key)) return "";
    seen.add(key);
    return points(issue) || "";
  };
}

/** @param {any[]} [issues] @returns {any[]} */
export function bySeverity(issues = []) {
  return issues
    .map((issue, index) => ({ issue, index }))
    .sort(
      (a, b) => (SEVERITY_RANK[a.issue.severity] ?? 3) - (SEVERITY_RANK[b.issue.severity] ?? 3) || a.index - b.index
    )
    .map(({ issue }) => issue);
}

/** @param {any[]} [issues] @param {PointsOf} [pointsOf] */
export function issueRows(issues = [], pointsOf = NO_POINTS) {
  const points = firstRowPoints(pointsOf);
  const categories = new Map(ISSUE_CATEGORIES.map((item) => [item.key, item.label]));
  return [
    ["Severity", "Category", "Problem", "Page", "Evidence", "Fix", POINTS_HEADER, "Guidance"],
    ...issues.map((issue) => [
      severityLabel(issue.severity),
      categories.get(issueCategory(issue)),
      issue.title,
      pageOf(issue),
      issue.evidence,
      issue.fix,
      points(issue),
      issue.source
    ])
  ];
}

/** @param {any[]} [issues] @param {PointsOf} [points] */
export function issuesCsv(issues = [], points = NO_POINTS) {
  return tableCsv(issueRows(issues, points));
}

/** @param {any[]} [issues] @param {PointsOf} [points] @param {{ maxSheets?: number }} [options] */
export function issueSheets(issues = [], points = NO_POINTS, { maxSheets = 150 } = {}) {
  const ordered = bySeverity(issues);
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const issue of ordered) {
    const key = issuePatternKey(issue.title);
    if (!groups.has(key)) groups.set(key, []);
    /** @type {any[]} */ (groups.get(key)).push(issue);
  }
  return [
    { name: "Problems", rows: issueRows(ordered, points) },
    ...[...groups.entries()].slice(0, maxSheets).map(([key, group]) => {
      const pointsOn = firstRowPoints(points);
      return {
        name: key || group[0].title,
        rows: [
          ["Severity", "Page", "Evidence", "Fix", POINTS_HEADER],
          ...group.map((issue) => [
            severityLabel(issue.severity),
            pageOf(issue),
            issue.evidence,
            issue.fix,
            pointsOn(issue)
          ])
        ]
      };
    })
  ];
}
