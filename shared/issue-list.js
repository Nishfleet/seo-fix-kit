import { issuePatternKey } from "./fix-patterns.js";
import { tableCsv } from "./table-csv.js";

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

export const ISSUE_SORTS = [
  { key: "priority", label: "Priority" },
  { key: "severity", label: "Severity" },
  { key: "pages", label: "Most pages" },
  { key: "points", label: "Most points" },
  { key: "title", label: "A to Z" }
];

const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };

export function issueCategory(finding = {}) {
  const text = issuePatternKey(finding.title);
  for (const rule of CATEGORY_RULES) if (rule.pattern.test(text)) return rule.key;
  return "other";
}

const pageOf = (finding) => finding.finalUrl || finding.pageUrl || "";

export function patternPageCounts(issues = []) {
  const pages = new Map();
  for (const issue of issues) {
    const key = issuePatternKey(issue.title);
    const set = pages.get(key) || new Set();
    set.add(pageOf(issue) || issue.id || issue.title);
    pages.set(key, set);
  }
  return new Map([...pages].map(([key, set]) => [key, set.size]));
}

/** @param {any[]} issues @param {{ query?: string, category?: string, severity?: string, sort?: string, plan?: any[] }} [options] */
export function visibleIssueList(
  issues = [],
  { query = "", category = "all", severity = "all", sort = "priority", plan = [] } = {}
) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (issue) => {
    if (severity !== "all" && issue.severity !== severity) return false;
    if (category !== "all" && issueCategory(issue) !== category) return false;
    if (!words.length) return true;
    const haystack = [issue.title, issue.evidence, issue.fix, issue.pageLabel, pageOf(issue)].join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  };
  const filtered = issues.filter(matches);
  if (sort === "priority") return filtered;
  const order = new Map(issues.map((issue, index) => [issue, index]));
  const counts = patternPageCounts(issues);
  const points = new Map(plan.map((item) => [item.title, Number(item.scoreGain || 0)]));
  const tie = (a, b) => order.get(a) - order.get(b);
  const by = {
    severity: (a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3),
    pages: (a, b) => (counts.get(issuePatternKey(b.title)) || 0) - (counts.get(issuePatternKey(a.title)) || 0),
    points: (a, b) => (points.get(b.title) || 0) - (points.get(a.title) || 0),
    title: (a, b) => String(a.title || "").localeCompare(String(b.title || ""))
  }[sort];
  return by ? [...filtered].sort((a, b) => by(a, b) || tie(a, b)) : filtered;
}

export function affectedUrls(finding, issues = []) {
  const key = issuePatternKey(finding.title);
  const urls = issues
    .filter((issue) => issuePatternKey(issue.title) === key)
    .map(pageOf)
    .filter(Boolean);
  return [...new Set(urls.length ? urls : [pageOf(finding)].filter(Boolean))];
}

const SEVERITY_LABEL = { critical: "Critical", warning: "Warning", notice: "Notice", good: "Passed" };

export const severityLabel = (severity) => SEVERITY_LABEL[severity] || severity || "";

export function pointsValue(value) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
}

export const POINTS_HEADER = "Points if fixed (whole problem)";

function pointsByProblem(plan = []) {
  const points = new Map();
  for (const item of plan) {
    const key = issuePatternKey(item.title);
    const value = pointsValue(item.scoreGain);
    const number = typeof value === "number" ? value : 0;
    points.set(key, Math.max(points.get(key) ?? 0, number));
  }
  return points;
}

function firstRowPoints(plan = []) {
  const points = pointsByProblem(plan);
  const seen = new Set();
  return (issue) => {
    const key = issuePatternKey(issue.title);
    if (seen.has(key) || !points.has(key)) return "";
    seen.add(key);
    return points.get(key);
  };
}

export function bySeverity(issues = []) {
  return issues
    .map((issue, index) => ({ issue, index }))
    .sort(
      (a, b) => (SEVERITY_RANK[a.issue.severity] ?? 3) - (SEVERITY_RANK[b.issue.severity] ?? 3) || a.index - b.index
    )
    .map(({ issue }) => issue);
}

export function issueRows(issues = [], plan = []) {
  const points = firstRowPoints(plan);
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

export function issuesCsv(issues = [], plan = []) {
  return tableCsv(issueRows(issues, plan));
}

export function issueSheets(issues = [], plan = [], { maxSheets = 150 } = {}) {
  const ordered = bySeverity(issues);
  const groups = new Map();
  for (const issue of ordered) {
    const key = issuePatternKey(issue.title);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(issue);
  }
  return [
    { name: "All issues", rows: issueRows(ordered, plan) },
    ...[...groups.entries()].slice(0, maxSheets).map(([key, group]) => {
      const points = firstRowPoints(plan);
      return {
        name: key || group[0].title,
        rows: [
          ["Severity", "Page", "Evidence", "Fix", POINTS_HEADER],
          ...group.map((issue) => [
            severityLabel(issue.severity),
            pageOf(issue),
            issue.evidence,
            issue.fix,
            points(issue)
          ])
        ]
      };
    })
  ];
}
