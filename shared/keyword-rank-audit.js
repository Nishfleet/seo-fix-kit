import { isPrivateHost, normalizeHttpUrl } from "./url-safety.js";
import { cleanText, positiveNumber, splitDelimitedLine } from "./text.js";
import { bareHost, withoutHash } from "./url.js";
import { normalizeKeyword, volumeIndex, volumeLabel } from "./keyword-volume.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./keyword-volume.js").KeywordVolumes} KeywordVolumes */
/** @typedef {import("./keyword-volume.js").SkippedKeywordVolumes} SkippedKeywordVolumes */
/** @typedef {import("./keyword-volume.js").KeywordVolumeRow} KeywordVolumeRow */
/** @typedef {Record<string, unknown>} RawKeywordRow */
/** @typedef {{ keywordRows?: unknown, keyword_rows?: unknown, keywordRankRows?: unknown, keyword_rank_rows?: unknown, keywordCsv?: unknown, keyword_csv?: unknown, searchConsoleRows?: unknown, search_console_rows?: unknown, gscRows?: unknown, gsc_rows?: unknown, [field: string]: unknown }} KeywordInput */
/** @typedef {{ id: string, query: string, normalizedQuery: string, pageUrl: string, clicks: number, impressions: number, ctr: number, position: number, previousClicks: number, previousImpressions: number, previousCtr: number, previousPosition: number, source: string }} KeywordRow */
/** @typedef {{ ok: false, error: string, rows?: undefined } | { ok: true, rows: KeywordRow[], error?: undefined }} ParsedKeywordRows */
/** @typedef {ReturnType<typeof enrichKeywordRow> & { searchVolume?: number, searchVolumeLow?: number, searchVolumeHigh?: number, searchVolumeConfidence?: string }} AuditKeywordRow */
/** @typedef {ReturnType<typeof buildKeywordChecks>} KeywordChecks */
/** @typedef {{ severity: string, title: string, proof: string, fix: string, acceptance?: string, estimatedEffort?: string, workType?: string }} KeywordRepairInput */
/** @typedef {{ url?: string, pages?: AuditPage[], summary?: { crawlLimitHit?: boolean } | null }} KeywordReport */
/** @typedef {{ allowPrivate?: boolean, limit?: number, volumes?: KeywordVolumes | SkippedKeywordVolumes | null, supersededRepairs?: string[] }} KeywordAuditOptions */
/** @typedef {ReturnType<typeof buildKeywordRankAudit>} KeywordRankAudit */

const MAX_KEYWORD_ROWS = 250;
const LOW_CTR_THRESHOLD = 0.02;
const LOW_CTR_MIN_IMPRESSIONS = 100;
const PAGE_TWO_MIN_POSITION = 10;
const PAGE_TWO_MAX_POSITION = 20;
const DECLINE_MIN_PREVIOUS_CLICKS = 10;

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "best",
  "by",
  "for",
  "from",
  "how",
  "in",
  "is",
  "near",
  "of",
  "on",
  "or",
  "the",
  "to",
  "vs",
  "with"
]);

/** @param {KeywordInput} [input] @param {string} [targetUrl] @param {{ allowPrivate?: boolean, limit?: number }} [options] @returns {ParsedKeywordRows} */
export function parseKeywordRows(input = {}, targetUrl = "", options = {}) {
  const raw =
    input.keywordRows ??
    input.keyword_rows ??
    input.keywordRankRows ??
    input.keyword_rank_rows ??
    input.keywordCsv ??
    input.keyword_csv ??
    input.searchConsoleRows ??
    input.search_console_rows ??
    input.gscRows ??
    input.gsc_rows ??
    "";
  /** @type {RawKeywordRow[]} */
  const rows = (Array.isArray(raw) ? raw : parseKeywordText(raw)).filter(
    (row) => row !== null && typeof row === "object" && !Array.isArray(row)
  );
  const ctrLooksFractional = ctrValuesLookFractional(rows);
  /** @type {KeywordRow[]} */
  const normalized = [];
  /** @type {Set<string>} */
  const seen = new Set();
  const targetHost = bareHost(targetUrl);
  const limit = Math.min(Math.max(Number(options.limit || MAX_KEYWORD_ROWS), 1), MAX_KEYWORD_ROWS);

  for (const row of rows) {
    if (normalized.length >= limit) break;
    const query = cleanText(row.query || row.keyword || row.searchTerm || row.search_term || row.term || "", 180);
    if (!query) continue;

    const pageUrl = normalizeHttpUrl(
      row.pageUrl || row.page_url || row.page || row.url || row.landingPage || row.landing_page || row.destination || ""
    );
    if (pageUrl && !options.allowPrivate && isPrivateHost(pageUrl)) {
      return {
        ok: false,
        error: "Keyword landing page URLs must be public. Remove private or local URLs and try again."
      };
    }
    if (pageUrl && targetHost && bareHost(pageUrl) !== targetHost && !bareHost(pageUrl).endsWith(`.${targetHost}`))
      continue;

    const clicks = parseMetric(row.clicks || row.currentClicks || row.current_clicks);
    const impressions = parseMetric(row.impressions || row.currentImpressions || row.current_impressions);
    const ctr = parseCtr(row.ctr || row.currentCtr || row.current_ctr, clicks, impressions, ctrLooksFractional);
    const position = parseMetric(row.position || row.avgPosition || row.averagePosition || row.avg_position);
    const previousClicks = parseMetric(
      row.previousClicks || row.previous_clicks || row.clicksPrevious || row.clicks_previous
    );
    const previousImpressions = parseMetric(
      row.previousImpressions || row.previous_impressions || row.impressionsPrevious || row.impressions_previous
    );
    const previousCtr = parseCtr(
      row.previousCtr || row.previous_ctr,
      previousClicks,
      previousImpressions,
      ctrLooksFractional
    );
    const previousPosition = parseMetric(
      row.previousPosition || row.previous_position || row.positionPrevious || row.position_previous
    );
    const key = `${normalizeQuery(query)}|${pageUrl || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    normalized.push({
      id: `keyword-${normalized.length + 1}`,
      query,
      normalizedQuery: normalizeQuery(query),
      pageUrl,
      clicks,
      impressions,
      ctr,
      position,
      previousClicks,
      previousImpressions,
      previousCtr,
      previousPosition,
      source: cleanText(row.source || row.dataSource || row.data_source || "import", 80)
    });
  }

  return { ok: true, rows: normalized };
}

/** @param {Partial<KeywordRow>[] | null} [rows] */
export function keywordRowsKey(rows = []) {
  return (rows || [])
    .map((row) =>
      [
        row.query || "",
        row.pageUrl || "",
        metricKey(row.clicks),
        metricKey(row.impressions),
        metricKey(row.ctr),
        metricKey(row.position),
        metricKey(row.previousClicks),
        metricKey(row.previousPosition)
      ].join("|")
    )
    .sort()
    .join("\n");
}

/** @param {Partial<KeywordRow>[] | null} [rows] */
export function keywordRowsSummary(rows = []) {
  return {
    keyword_rows_count: (rows || []).length,
    keyword_queries_count: new Set(
      (rows || []).map((row) => row.normalizedQuery || normalizeQuery(row.query || "")).filter(Boolean)
    ).size,
    keyword_pages_count: new Set((rows || []).map((row) => withoutHash(row.pageUrl || "")).filter(Boolean)).size
  };
}

/** @param {KeywordReport} [report] @param {unknown[]} [input] @param {KeywordAuditOptions} [options] */
export function buildKeywordRankAudit(report = {}, input = [], options = {}) {
  const parsed = parseKeywordRows({ keywordRows: input }, report.url || "", {
    allowPrivate: options.allowPrivate,
    limit: options.limit || MAX_KEYWORD_ROWS
  });
  if (!parsed.ok || !parsed.rows.length) {
    return {
      status: /** @type {const} */ ("skipped"),
      source: "self-serve-keyword-import",
      summary: { imported: 0 },
      rows: [],
      repairOpportunities: []
    };
  }

  const pageMap = renderedPageMap(report.pages || []);
  const volumes = volumeIndex(options.volumes);
  const rows = parsed.rows.map((row) => withVolume(enrichKeywordRow(row, pageMap), volumes));
  const checks = buildKeywordChecks(rows);
  const repairOpportunities = keywordRepairOpportunities(checks, new Set(options.supersededRepairs || []), {
    crawlComplete: report.summary?.crawlLimitHit === false
  });
  const summary = keywordSummary(rows, checks, repairOpportunities);

  return {
    status: /** @type {const} */ ("ready"),
    source: "self-serve-keyword-import",
    note: "The keyword audit uses the Search Console or rank-tracker data you import, checked against your loaded pages. It is not a keyword volume, rank-tracking, or backlink database.",
    summary,
    rows,
    checks,
    repairOpportunities
  };
}

/** @param {Partial<KeywordRankAudit>} [audit] */
export function keywordRankAuditBriefLines(audit = {}) {
  if (audit.status !== "ready" || !audit.rows?.length) return [];
  const lines = [
    "## Keyword/rank audit",
    "",
    `Imported keyword rows: ${audit.summary?.imported || audit.rows.length}`,
    `Unique queries: ${audit.summary?.queries || 0}`,
    `Landing pages supplied: ${audit.summary?.landingPages || 0}`,
    `Landing pages matched in rendered crawl: ${audit.summary?.matchedLandingPages || 0}/${audit.summary?.landingPages || 0}`,
    `Total clicks: ${audit.summary?.totalClicks || 0}`,
    `Total impressions: ${audit.summary?.totalImpressions || 0}`,
    `Average CTR: ${formatPercent(audit.summary?.averageCtr || 0)}`,
    `Average position: ${formatPosition(audit.summary?.averagePosition || 0)}`,
    ""
  ];

  if (audit.repairOpportunities?.length) {
    lines.push("### Keyword repair actions", "");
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
    lines.push("No problems found in the imported keywords.", "");
  }

  return lines;
}

/** @param {Partial<KeywordRankAudit>} [audit] */
export function keywordRankAuditSummaryCopy(audit = {}) {
  if (audit.status !== "ready") return "";
  /** @type {Partial<NonNullable<typeof audit.summary>>} */
  const summary = audit.summary || {};
  return [
    `Imported ${summary.imported || 0} keyword ${forCount(summary.imported, "row", "rows")} across ${summary.queries || 0} ${forCount(summary.queries, "query", "queries")}.`,
    `${summary.pageTwoOpportunities || 0} page-two ${forCount(summary.pageTwoOpportunities, "opportunity", "opportunities")}, ${summary.lowCtrOpportunities || 0} low-CTR ${forCount(summary.lowCtrOpportunities, "opportunity", "opportunities")}, and ${summary.cannibalizationGroups || 0} cannibalization ${forCount(summary.cannibalizationGroups, "group", "groups")} were found.`
  ].join(" ");
}

/** @param {unknown} [input] @returns {RawKeywordRow[]} */
function parseKeywordText(input = "") {
  const text = String(input || "").trim();
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const first = splitDelimitedLine(lines[0]);
  const hasHeader = first.some((cell) =>
    /^(query|keyword|search_term|page|page_url|landing_page|clicks|impressions|ctr|position|avg_position)$/i.test(cell)
  );
  const headers = hasHeader
    ? first.map(normalizeHeader)
    : ["query", "pageUrl", "clicks", "impressions", "ctr", "position", "previousClicks", "previousPosition"];
  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line) => {
    const cells = splitDelimitedLine(line);
    return headers.reduce((row, header, index) => {
      row[header] = cells[index] || "";
      return row;
    }, /** @type {Record<string, string>} */ ({}));
  });
}

/** @param {string} [value] */
function normalizeHeader(value = "") {
  const key = String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  /** @type {Record<string, string>} */
  const aliases = {
    query: "query",
    keyword: "query",
    search_query: "query",
    search_term: "query",
    term: "query",
    page: "pageUrl",
    page_url: "pageUrl",
    url: "pageUrl",
    landing_page: "pageUrl",
    landing_url: "pageUrl",
    clicks: "clicks",
    impressions: "impressions",
    ctr: "ctr",
    position: "position",
    avg_position: "position",
    average_position: "position",
    previous_clicks: "previousClicks",
    clicks_previous: "previousClicks",
    previous_impressions: "previousImpressions",
    impressions_previous: "previousImpressions",
    previous_ctr: "previousCtr",
    previous_position: "previousPosition",
    position_previous: "previousPosition"
  };
  return aliases[key] || key;
}

/** @param {KeywordRow} row @param {Map<string, AuditPage>} pageMap */
function enrichKeywordRow(row, pageMap) {
  const key = withoutHash(row.pageUrl || "");
  const page = key ? pageMap.get(key) : null;
  const rendered = page?.rendered || page?.static || {};
  const title = cleanText(rendered.title || "", 180);
  const h1 = cleanText((rendered.h1s || [])[0] || "", 180);
  const description = cleanText(rendered.description || "", 220);
  const bodyText = cleanText(rendered.bodyText || "", 1500);
  const queryTokens = meaningfulTokens(row.query);
  const titleCoverage = tokenCoverage(queryTokens, `${title} ${h1} ${description}`);
  const bodyCoverage = tokenCoverage(queryTokens, bodyText);

  return {
    ...row,
    pageLabel: row.pageUrl ? safePathLabel(row.pageUrl) : "query-only row",
    pageMatched: Boolean(page),
    renderedTitle: title,
    renderedH1: h1,
    renderedDescription: description,
    queryIntentTokens: queryTokens,
    titleIntentCoverage: titleCoverage,
    bodyIntentCoverage: bodyCoverage,
    queryInTitleOrH1: titleCoverage >= 0.6,
    queryInBody: bodyCoverage >= 0.6
  };
}

/** @param {ReturnType<typeof enrichKeywordRow>} row @param {Map<string, KeywordVolumeRow>} volumes @returns {AuditKeywordRow} */
function withVolume(row, volumes) {
  const volume = volumes.get(normalizeKeyword(row.query));
  if (!volume) return row;
  return {
    ...row,
    searchVolume: volume.monthly,
    searchVolumeLow: volume.low,
    searchVolumeHigh: volume.high,
    searchVolumeConfidence: volume.confidence
  };
}

/** @param {AuditKeywordRow} row */
function volumeProof(row) {
  if (!row.searchVolume) return "";
  return ` Estimated Google searches: ${volumeLabel({ monthly: row.searchVolume, low: row.searchVolumeLow, high: row.searchVolumeHigh, confidence: row.searchVolumeConfidence })}.`;
}

/** @param {AuditKeywordRow[]} rows */
function buildKeywordChecks(rows) {
  const lowCtrRows = rows
    .filter(
      (row) =>
        row.impressions >= LOW_CTR_MIN_IMPRESSIONS &&
        row.position > 0 &&
        row.position <= PAGE_TWO_MIN_POSITION &&
        row.ctr >= 0 &&
        row.ctr < LOW_CTR_THRESHOLD
    )
    .sort(opportunitySort);
  const pageTwoRows = rows
    .filter(
      (row) => row.impressions >= 50 && row.position > PAGE_TWO_MIN_POSITION && row.position <= PAGE_TWO_MAX_POSITION
    )
    .sort(
      (left, right) =>
        positiveNumber(right.searchVolume) - positiveNumber(left.searchVolume) || opportunitySort(left, right)
    );
  const zeroClickRows = rows
    .filter(
      (row) =>
        row.impressions >= LOW_CTR_MIN_IMPRESSIONS &&
        row.clicks === 0 &&
        row.position > 0 &&
        row.position <= PAGE_TWO_MAX_POSITION
    )
    .sort(opportunitySort);
  const decliningRows = rows
    .filter((row) => {
      const clickDrop = row.previousClicks >= DECLINE_MIN_PREVIOUS_CLICKS && row.clicks <= row.previousClicks * 0.7;
      const positionDrop = row.previousPosition > 0 && row.position > 0 && row.position - row.previousPosition >= 3;
      return clickDrop || positionDrop;
    })
    .sort(opportunitySort);
  const cannibalizationGroups = [
    ...groupBy(
      rows.filter((row) => row.pageUrl),
      (row) => row.normalizedQuery
    ).values()
  ]
    .map((group) => {
      const pages = [...new Map(group.map((row) => [withoutHash(row.pageUrl), row])).values()];
      return { keyword: group[0]?.query || "", normalizedKeyword: group[0]?.normalizedQuery || "", rows: group, pages };
    })
    .filter((group) => group.pages.length > 1)
    .sort((a, b) => sumImpressions(b.rows) - sumImpressions(a.rows));
  const landingMismatchRows = rows
    .filter(
      (row) =>
        row.pageMatched && row.impressions >= 50 && row.queryIntentTokens.length >= 2 && row.titleIntentCoverage < 0.5
    )
    .sort(opportunitySort);
  const missingLandingPageRows = rows.filter((row) => row.pageUrl && !row.pageMatched).sort(opportunitySort);
  const targetKeywordRows = rows.filter(
    (row) =>
      row.pageMatched &&
      !row.impressions &&
      !row.clicks &&
      !row.position &&
      row.queryIntentTokens.length >= 1 &&
      (!row.queryInTitleOrH1 || !row.queryInBody)
  );
  const queryOnlyRows = rows.filter((row) => !row.pageUrl).sort(opportunitySort);

  return {
    lowCtrRows: lowCtrRows.slice(0, 12),
    pageTwoRows: pageTwoRows.slice(0, 12),
    zeroClickRows: zeroClickRows.slice(0, 12),
    decliningRows: decliningRows.slice(0, 12),
    cannibalizationGroups: cannibalizationGroups.slice(0, 8),
    landingMismatchRows: landingMismatchRows.slice(0, 12),
    missingLandingPageRows: missingLandingPageRows.slice(0, 12),
    targetKeywordRows: targetKeywordRows.slice(0, 12),
    queryOnlyRows: queryOnlyRows.slice(0, 12)
  };
}

/** @param {KeywordChecks} checks @param {Set<string>} [superseded] @param {{ crawlComplete?: boolean }} [options] */
function keywordRepairOpportunities(checks, superseded = new Set(), { crawlComplete = false } = {}) {
  /** @type {(KeywordRepairInput & { priority: number, confidence: string, estimatedEffort: string, workType: string, acceptance: string, source: string })[]} */
  const repairs = [];
  /** @param {KeywordRepairInput} item */
  const addRepair = (item) => {
    repairs.push({
      priority: repairs.length + 1,
      confidence: "needs-review",
      estimatedEffort: item.estimatedEffort || "30-90 min",
      workType: item.workType || "content",
      acceptance: item.acceptance || "Import fresh keyword data, rerun, and check this problem no longer shows.",
      source: "keyword-rank-audit",
      ...item
    });
  };

  if (checks.lowCtrRows.length && !superseded.has("lowCtr")) {
    const row = checks.lowCtrRows[0];
    addRepair({
      severity: "warning",
      title: "High-impression keywords have low CTR",
      proof: `${checks.lowCtrRows.length} imported keyword ${forCount(checks.lowCtrRows.length, "row ranks", "rows rank")} in the top 10 with CTR below ${formatPercent(LOW_CTR_THRESHOLD)}, led by "${row.query}" on ${row.pageLabel} at ${formatPercent(row.ctr)} CTR.`,
      fix: "Rewrite the title and meta description around what people searched for, then make the H1 and first paragraph match.",
      acceptance: "Fresh Search Console data shows these top-10 queries getting at least your site's usual click rate."
    });
  }

  if (checks.pageTwoRows.length && !superseded.has("pageTwo")) {
    const row = checks.pageTwoRows[0];
    addRepair({
      severity: "notice",
      title: "Page-two keywords are close to traffic",
      proof: `${checks.pageTwoRows.length} keyword ${forCount(checks.pageTwoRows.length, "row sits", "rows sit")} in positions 11-20, led by "${row.query}" at position ${formatPosition(row.position)} with ${formatCount(row.impressions)} ${forCount(row.impressions, "impression", "impressions")}.${volumeProof(row)}`,
      fix: "Improve the matching page: cover the subtopics it misses, add internal links to it from related hub pages, and use the search phrase in the title and H1.",
      acceptance: "Fresh keyword data shows these queries in the top 10 or getting clearly more clicks."
    });
  }

  if (checks.zeroClickRows.length) {
    const row = checks.zeroClickRows[0];
    addRepair({
      severity: "notice",
      title: "High-impression keywords get zero clicks",
      proof: `${checks.zeroClickRows.length} imported keyword ${forCount(checks.zeroClickRows.length, "row has", "rows have")} impressions but no clicks, led by "${row.query}" with ${formatCount(row.impressions)} ${forCount(row.impressions, "impression", "impressions")} at position ${formatPosition(row.position)}.`,
      fix: "Check that the page matches what the searcher wants, that its title and snippet make them want to click, and that it answers them near the top.",
      acceptance: "Fresh keyword data shows clicks, or you decide to drop this query."
    });
  }

  if (checks.decliningRows.length) {
    const row = checks.decliningRows[0];
    addRepair({
      severity: "warning",
      title: "Imported keywords show ranking or click declines",
      proof: `${checks.decliningRows.length} keyword ${forCount(checks.decliningRows.length, "row", "rows")} declined versus the previous period, led by "${row.query}" from ${formatCount(row.previousClicks)} to ${formatCount(row.clicks)} ${forCount(row.clicks, "click", "clicks")}.`,
      fix: "Update the affected pages: check what now ranks for the query, put back internal links you removed, and refresh outdated claims or examples.",
      acceptance: "Fresh keyword data shows clicks or average position coming back for these queries."
    });
  }

  if (checks.cannibalizationGroups.length && !superseded.has("cannibalization")) {
    const group = checks.cannibalizationGroups[0];
    addRepair({
      severity: "warning",
      title: "Multiple landing pages compete for the same query",
      proof: `${checks.cannibalizationGroups.length} query ${forCount(checks.cannibalizationGroups.length, "group maps", "groups map")} to multiple landing pages, led by "${group.keyword}" across ${group.pages.length} ${forCount(group.pages.length, "page", "pages")}.`,
      fix: "Pick one main page per search topic. Merge overlapping pages or make them clearly different, and link the others to the main page.",
      acceptance:
        "Fresh keyword data shows one main page for the query, or the pages now target clearly different searches."
    });
  }

  if (checks.landingMismatchRows.length) {
    const row = checks.landingMismatchRows[0];
    addRepair({
      severity: "notice",
      title: "Ranking pages do not clearly reflect query intent",
      proof: `${checks.landingMismatchRows.length} matched landing ${forCount(checks.landingMismatchRows.length, "page does", "pages do")} not cover the imported query in the rendered title/H1/description, led by "${row.query}" on ${row.pageLabel}.`,
      fix: "Update the title, H1, first paragraph and sections so the page clearly answers the search it already ranks for.",
      acceptance: "Rerun the audit. The title, H1 or description now covers the search phrase."
    });
  }

  if (checks.targetKeywordRows?.length) {
    const row = checks.targetKeywordRows[0];
    const missing = [!row.queryInTitleOrH1 && "title, H1 or description", !row.queryInBody && "body text"]
      .filter(Boolean)
      .join(" and ");
    addRepair({
      severity: "notice",
      title: "Pages don't use the keyword you're targeting",
      proof: `${checks.targetKeywordRows.length} of your target keywords are missing from their page, led by "${row.query}" on ${row.pageLabel}, which is missing from the ${missing}.`,
      fix: "Put the target phrase, or its main words, in the page's title, H1 and opening paragraph, and answer it in the body. Write for the reader; one natural use in each place is enough.",
      acceptance:
        "Rerun the audit with the same target keywords. Each page's title or H1 and its body now cover its keyword."
    });
  }

  const orphanRows = crawlComplete
    ? [
        ...new Map(
          checks.missingLandingPageRows
            .filter((row) => row.impressions > 0)
            .map((row) => [withoutHash(row.pageUrl), row])
        ).values()
      ]
    : [];
  if (orphanRows.length) {
    const row = orphanRows[0];
    addRepair({
      severity: "warning",
      title: "Pages that get search traffic have no internal links",
      proof: `${orphanRows.length} page${orphanRows.length === 1 ? "" : "s"} with Search Console impressions ${orphanRows.length === 1 ? "was" : "were"} not reached by a full crawl of your links, including ${row.pageUrl} (${row.impressions} ${forCount(row.impressions, "impression", "impressions")} for "${row.query}").`,
      fix: "Link to each page from two or three related pages with anchor text that says what it is about. If a page is out of date, redirect it to its closest current page.",
      acceptance: "Each listed page is linked from another page and shows up in the next audit's crawl.",
      workType: "content"
    });
  } else if (checks.missingLandingPageRows.length) {
    const row = checks.missingLandingPageRows[0];
    addRepair({
      severity: "notice",
      title: "Keyword landing pages were not crawled in this proof run",
      proof: `${checks.missingLandingPageRows.length} imported keyword landing ${forCount(checks.missingLandingPageRows.length, "page was", "pages were")} not present in the rendered crawl, including ${row.pageUrl}.`,
      fix: "Raise the page limit, audit the ranking page directly, or check the URL still loads and is linked from your site.",
      acceptance: "The ranking page is included in an audit, so it can be checked against the keyword data.",
      workType: "technical"
    });
  }

  return repairs;
}

/** @param {AuditKeywordRow[]} rows @param {KeywordChecks} checks @param {unknown[]} repairOpportunities */
function keywordSummary(rows, checks, repairOpportunities) {
  const landingPages = new Set(rows.map((row) => withoutHash(row.pageUrl || "")).filter(Boolean));
  const matchedLandingPages = new Set(
    rows
      .filter((row) => row.pageMatched)
      .map((row) => withoutHash(row.pageUrl || ""))
      .filter(Boolean)
  );
  const totalClicks = rows.reduce((sum, row) => sum + positiveNumber(row.clicks), 0);
  const totalImpressions = rows.reduce((sum, row) => sum + positiveNumber(row.impressions), 0);
  const weightedPositionNumerator = rows.reduce(
    (sum, row) => sum + positiveNumber(row.position) * Math.max(positiveNumber(row.impressions), 1),
    0
  );
  const weightedPositionDenominator = rows.reduce((sum, row) => sum + Math.max(positiveNumber(row.impressions), 1), 0);

  return {
    imported: rows.length,
    queries: new Set(rows.map((row) => row.normalizedQuery).filter(Boolean)).size,
    landingPages: landingPages.size,
    matchedLandingPages: matchedLandingPages.size,
    totalClicks,
    totalImpressions,
    averageCtr: totalImpressions ? totalClicks / totalImpressions : 0,
    averagePosition: weightedPositionDenominator ? weightedPositionNumerator / weightedPositionDenominator : 0,
    lowCtrOpportunities: checks.lowCtrRows.length,
    pageTwoOpportunities: checks.pageTwoRows.length,
    zeroClickOpportunities: checks.zeroClickRows.length,
    decliningRows: checks.decliningRows.length,
    cannibalizationGroups: checks.cannibalizationGroups.length,
    landingMismatchRows: checks.landingMismatchRows.length,
    missingLandingPageRows: checks.missingLandingPageRows.length,
    targetKeywordRows: checks.targetKeywordRows.length,
    queryOnlyRows: checks.queryOnlyRows.length,
    repairOpportunityCount: repairOpportunities.length
  };
}

/** @param {AuditPage[] | null} [pages] */
function renderedPageMap(pages = []) {
  /** @type {Map<string, AuditPage>} */
  const map = new Map();
  for (const page of pages || []) {
    for (const value of [page.url, page.finalUrl, page.rendered?.finalUrl, page.static?.finalUrl]) {
      const key = withoutHash(value || "");
      if (key && !map.has(key)) map.set(key, page);
    }
  }
  return map;
}

/** @param {{ impressions?: number, position?: number }} left @param {{ impressions?: number, position?: number }} right */
const opportunitySort = (left, right) =>
  positiveNumber(right.impressions) - positiveNumber(left.impressions) ||
  positiveNumber(left.position) - positiveNumber(right.position);

/** @template T @param {T[] | null | undefined} items @param {(item: T) => unknown} keyFn */
function groupBy(items, keyFn) {
  /** @type {Map<unknown, T[]>} */
  const grouped = new Map();
  for (const item of items || []) {
    const key = keyFn(item);
    if (!key) continue;
    const group = grouped.get(key) || [];
    group.push(item);
    grouped.set(key, group);
  }
  return grouped;
}

/** @param {{ impressions?: number }[]} [rows] */
const sumImpressions = (rows = []) => rows.reduce((sum, row) => sum + positiveNumber(row.impressions), 0);

/** @param {string} [value] */
const meaningfulTokens = (value = "") =>
  normalizeSearchText(value)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
    .slice(0, 8);

/** @param {string[]} [tokens] @param {string} [text] */
function tokenCoverage(tokens = [], text = "") {
  if (!tokens.length) return 0;
  const haystack = normalizeSearchText(text);
  if (!haystack) return 0;
  const matched = tokens.filter((token) => haystack.includes(token)).length;
  return matched / tokens.length;
}

/** @param {unknown} [value] */
const normalizeQuery = (value = "") => normalizeSearchText(value).slice(0, 180);

/** @param {unknown} [value] */
const normalizeSearchText = (value = "") =>
  String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} value */
function parseMetric(value) {
  if (value === null || value === undefined || value === "") return 0;
  const cleaned = String(value).replace(/,/g, "").replace(/%/g, "").trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** @param {unknown} value @param {number} clicks @param {number} impressions @param {boolean} [looksFractional] */
function parseCtr(value, clicks, impressions, looksFractional = false) {
  if (value !== null && value !== undefined && value !== "") {
    const text = String(value).trim();
    const parsed = parseMetric(text);
    if (text.includes("%") || parsed > 1) return parsed / 100;
    if (parsed === 1) return looksFractional ? 1 : 0.01;
    return parsed;
  }
  return impressions > 0 ? clicks / impressions : 0;
}

/** @param {RawKeywordRow[]} [rows] */
const ctrValuesLookFractional = (rows = []) =>
  rows.some((row) => {
    const values = [row.ctr || row.currentCtr || row.current_ctr, row.previousCtr || row.previous_ctr];
    return values.some((value) => {
      if (value === null || value === undefined || value === "") return false;
      const text = String(value).trim();
      if (text.includes("%")) return false;
      const parsed = parseMetric(text);
      return parsed > 0 && parsed < 1;
    });
  });

/** @param {unknown} value */
const metricKey = (value) => (Number.isFinite(Number(value)) ? String(Number(value)) : "");

/** @param {string} [value] */
function safePathLabel(value = "") {
  try {
    const url = new URL(value);
    return `${url.pathname || "/"}${url.search || ""}`;
  } catch {
    return value || "";
  }
}

/** @param {unknown} value */
const formatCount = (value) => Math.round(positiveNumber(value)).toLocaleString("en-US");

/** @param {unknown} value */
const formatPercent = (value) => `${Math.round(positiveNumber(value) * 1000) / 10}%`;

/** @param {unknown} value */
function formatPosition(value) {
  const number = positiveNumber(value);
  return number ? (Math.round(number * 10) / 10).toString() : "n/a";
}
