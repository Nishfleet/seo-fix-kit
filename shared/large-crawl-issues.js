/** @param {string} column */
const DUPLICATE = (column) =>
  `p.${column} IS NOT NULL AND p.${column} <> '' AND p.${column} IN (SELECT ${column} FROM large_crawl_url_proofs WHERE crawl_job_id = ?1 AND ${column} IS NOT NULL AND ${column} <> '' GROUP BY ${column} HAVING COUNT(*) > 1)`;

/** @typedef {{ id: string, severity: string, title: string, fix: string, where: string }} LargeCrawlIssue */

/** @type {LargeCrawlIssue[]} */
export const LARGE_CRAWL_ISSUES = [
  {
    id: "error-status",
    severity: "critical",
    title: "Pages that return an error",
    fix: "Restore these pages or redirect them to the closest live page, then update the links that point at them.",
    where: "p.status_code >= 400"
  },
  {
    id: "missing-title",
    severity: "critical",
    title: "Pages with no title",
    fix: "Give every page a unique title of about 50 to 60 characters that names what the page is about.",
    where: "p.status_code < 400 AND (p.title IS NULL OR p.title = '')"
  },
  {
    id: "noindex",
    severity: "warning",
    title: "Pages hidden from search with noindex",
    fix: "Remove noindex from pages you want found. Keep it only on pages that should stay out of search.",
    where: "lower(coalesce(p.robots, '')) LIKE '%noindex%'"
  },
  {
    id: "duplicate-title",
    severity: "warning",
    title: "Pages that share a title with another page",
    fix: "Rewrite each title so it says what makes that page different.",
    where: DUPLICATE("title")
  },
  {
    id: "missing-description",
    severity: "warning",
    title: "Pages with no meta description",
    fix: "Add a one or two sentence description that tells searchers why to click.",
    where: "p.status_code < 400 AND (p.description IS NULL OR p.description = '')"
  },
  {
    id: "missing-h1",
    severity: "warning",
    title: "Pages with no main heading",
    fix: "Add one H1 heading that matches the page's topic.",
    where: "p.status_code < 400 AND coalesce(p.h1s_json, '[]') = '[]'"
  },
  {
    id: "thin-content",
    severity: "warning",
    title: "Pages with under 200 words",
    fix: "Add useful detail to thin pages, or merge them into a stronger page and redirect.",
    where: "p.status_code < 400 AND coalesce(json_extract(p.issue_facts_json, '$.wordCount'), 0) < 200"
  },
  {
    id: "dead-end",
    severity: "warning",
    title: "Pages with no links to other pages on the site",
    fix: "Link each page to related pages so visitors and crawlers can keep going.",
    where: "p.status_code < 400 AND p.internal_links_count = 0"
  },
  {
    id: "duplicate-description",
    severity: "notice",
    title: "Pages that share a description with another page",
    fix: "Write a description for each page that matches its own content.",
    where: DUPLICATE("description")
  },
  {
    id: "multiple-h1",
    severity: "notice",
    title: "Pages with more than one main heading",
    fix: "Keep one H1 per page and turn the others into H2 headings.",
    where: "json_array_length(coalesce(p.h1s_json, '[]')) > 1"
  },
  {
    id: "long-title",
    severity: "notice",
    title: "Titles longer than 60 characters",
    fix: "Shorten long titles so search results don't cut them off.",
    where: "length(coalesce(p.title, '')) > 60"
  },
  {
    id: "canonical-elsewhere",
    severity: "notice",
    title: "Pages whose canonical points at a different page",
    fix: "Check these are true duplicates. If not, point the canonical at the page itself.",
    where:
      "p.canonical IS NOT NULL AND p.canonical <> '' AND rtrim(p.canonical, '/') <> rtrim(p.url, '/') AND rtrim(p.canonical, '/') <> rtrim(coalesce(p.final_url, ''), '/')"
  },
  {
    id: "redirected",
    severity: "notice",
    title: "Linked or listed URLs that redirect",
    fix: "Point links and sitemap entries at the final URL so crawlers skip the extra hop.",
    where: "p.final_url IS NOT NULL AND p.final_url <> '' AND rtrim(p.final_url, '/') <> rtrim(p.url, '/')"
  },
  {
    id: "no-structured-data",
    severity: "notice",
    title: "Pages with no structured data",
    fix: "Add schema.org markup that fits each page type, such as Article, Product or Organization.",
    where: "p.status_code < 400 AND coalesce(p.schema_types_json, '[]') = '[]'"
  }
];

/** @param {string} id */
export const largeCrawlIssue = (id) => LARGE_CRAWL_ISSUES.find((issue) => issue.id === id) || null;

export function largeCrawlSummarySql() {
  const columns = LARGE_CRAWL_ISSUES.map(
    (issue, index) => `SUM(CASE WHEN ${issue.where} THEN 1 ELSE 0 END) AS i${index}`
  );
  return `SELECT COUNT(*) AS pages, ${columns.join(", ")} FROM large_crawl_url_proofs AS p WHERE p.crawl_job_id = ?1`;
}

/** @param {Record<string, unknown> | null} [row] the largeCrawlSummarySql row: pages, then one count per issue as i0, i1 and so on */
export function largeCrawlSummaryFromRow(row = {}) {
  const pages = Number(row?.pages || 0);
  const issues = LARGE_CRAWL_ISSUES.map((issue, index) => ({
    id: issue.id,
    severity: issue.severity,
    title: issue.title,
    fix: issue.fix,
    count: Number(row?.[`i${index}`] || 0)
  })).filter((issue) => issue.count > 0);
  /** @param {string} severity */
  const bySeverity = (severity) =>
    issues.filter((issue) => issue.severity === severity).reduce((sum, issue) => sum + issue.count, 0);
  return {
    pagesChecked: pages,
    critical: bySeverity("critical"),
    warning: bySeverity("warning"),
    notice: bySeverity("notice"),
    issues
  };
}

/** @param {LargeCrawlIssue} issue */
export function largeCrawlIssueRowsSql(issue) {
  return `SELECT p.url, p.final_url, p.status_code, p.title, p.canonical, p.robots FROM large_crawl_url_proofs AS p WHERE p.crawl_job_id = ?1 AND (${issue.where}) ORDER BY p.url LIMIT 50000`;
}
