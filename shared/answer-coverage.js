import { forCount } from "./for-count.js";

export const CONNECTION_LABELS = Object.freeze({
  google: "Google (Search Console, Analytics, Business Profile)",
  bing: "Bing Webmaster Tools"
});

const ACCOUNT = "Your SEO Fix Kit account data";
const AUDIT = "Your audit crawl";
const ENGINES = "AI answer engines checked by SEO Fix Kit";
const SERPS = "Stored search result checks";

/** @typedef {{ match: RegExp, sources: string[], needs: string[], rowsField?: string | false, stale?: boolean,
 *   crawlDated?: boolean }} CoverageRule */
/** @typedef {Record<string, unknown>} Body */

/** @type {ReadonlyArray<CoverageRule>} */
export const COVERAGE_RULES = Object.freeze([
  { match: /^\/v1\/search-console\//, sources: ["Google Search Console"], needs: ["google"] },
  { match: /^\/v1\/bing\/ai-citations$/, sources: ["Bing AI Performance export you uploaded"], needs: [] },
  { match: /^\/v1\/bing\//, sources: ["Bing Webmaster Tools"], needs: ["bing"] },
  { match: /\/ai-referrals$/, sources: ["Google Analytics 4"], needs: ["google"] },
  { match: /\/clarity$/, sources: ["Microsoft Clarity daily snapshots"], needs: [] },
  {
    match: /\/ai-search-performance$/,
    sources: ["Google Search Console generative AI import", "Bing AI Performance import"],
    needs: ["google", "bing"]
  },
  { match: /\/ai-crawlers$/, sources: ["SEO Fix Kit crawler beacon", "Server logs you uploaded"], needs: [] },
  {
    match: /^\/v1\/looker\/ai-traffic$/,
    sources: [
      "SEO Fix Kit real-visitor snippet",
      "SEO Fix Kit crawler beacon",
      "Google Search Console generative AI import",
      "Bing AI Performance import",
      "Microsoft Clarity daily snapshots"
    ],
    needs: []
  },
  { match: /\/(mentions|prompt-volumes)$/, sources: ["DataForSEO AI Optimization"], needs: [] },
  { match: /^\/v1\/ai-visibility\/sites$/, sources: [ENGINES], needs: [], rowsField: "sites" },
  { match: /^\/v1\/ai-visibility\/sites\/[^/]+$/, sources: [ENGINES], needs: [], rowsField: "site.trend" },
  { match: /^\/v1\/ai-visibility\/sites\/[^/]+\/trend$/, sources: [ENGINES], needs: [], rowsField: "trend" },
  {
    match: /^\/v1\/ai-visibility\/sites\/[^/]+\/topics$/,
    sources: [ENGINES, SERPS],
    needs: [],
    rowsField: "topics"
  },
  {
    match: /^\/v1\/ai-visibility\/sites\/[^/]+\/consensus$/,
    sources: [ENGINES, AUDIT, "Brand mentions found and backlinks you imported"],
    needs: [],
    rowsField: "claims"
  },
  { match: /^\/v1\/ai-visibility\/sites\/[^/]+\/sentiment$/, sources: [ENGINES], needs: [], rowsField: false },
  { match: /^\/v1\/ai-visibility\/sites\/[^/]+\/cited-sources$/, sources: [ENGINES], needs: [], rowsField: "sources" },
  { match: /^\/v1\/(ai-visibility|looker\/ai-visibility|content-ai-visibility)/, sources: [ENGINES], needs: [] },
  { match: /\/ai-fix-verdicts$/, sources: [ENGINES, "Your fix history and site notes"], needs: [] },
  { match: /\/keyword-(research|metrics|gap|trends)$/, sources: ["Keyword data providers (pay-per-call)"], needs: [] },
  { match: /^\/v1\/audits\/[^/]+\/competitors$/, sources: [SERPS, "Keyword data providers (pay-per-call)"], needs: [] },
  { match: /\/(rank-[a-z]+|serp-[a-z]+)$|^\/v1\/looker\/rankings$/, sources: [SERPS], needs: [] },
  {
    match: /\/(backlink-depth|link-opportunities)$|^\/v1\/links$/,
    sources: ["SEO Fix Kit link graph (Common Crawl and own crawler)"],
    needs: []
  },
  {
    match: /\/(reviews|review-[a-z-]+)(\/|$)|^\/v1\/looker\/review-themes$/,
    sources: ["Review sources you connected"],
    needs: []
  },
  {
    match: /\/(gbp-[a-z-]+|local-grid)(\/|$)|^\/v1\/looker\/(business-profile|local)$/,
    sources: ["Google Business Profile", "Local map rank checks"],
    needs: ["google"]
  },
  { match: /\/competitor-ads$/, sources: ["Public ad libraries"], needs: [] },
  { match: /\/(paid-ads|ads-changes|ad-copy|ad-drafts)$/, sources: ["Ad accounts you connected"], needs: [] },
  { match: /^\/v1\/(page-check|draft-check)$/, sources: ["Live page check"], needs: [] },
  { match: /^\/v1\/audits\/[^/]+\/(tag-rules|shares)$/, sources: [ACCOUNT], needs: [], stale: false },
  { match: /^\/v1\/(audits|large-crawls|looker\/audits)(\/|$)/, sources: [AUDIT], needs: [], crawlDated: true }
]);

const READ_POSTS =
  /^\/v1\/(search-console\/(query|inspect|opportunities|intent)|page-check|draft-check|ai-visibility\/(explore|mentions)|ai-visibility\/sites\/[^/]+\/prompt-volumes|audits\/[^/]+\/(keyword-[a-z]+|serp-results|competitor-ads|competitors|backlink-depth|ask)|audits\/[^/]+\/(post-stacks\/check|gbp-edits\/preview|cms-fixes\/preview)|bing\/(url-info|ai-citations)|content-briefs\/[^/]+\/score|agency\/leads|links|content-ai-visibility)$/;

export function isDataAnswer(method = "GET", path = "") {
  const verb = String(method).toUpperCase();
  return verb === "GET" || (verb === "POST" && READ_POSTS.test(path));
}

/** @param {string} [path]
 * @returns {Omit<CoverageRule, "match">} */
export function coverageRule(path = "") {
  return COVERAGE_RULES.find((rule) => rule.match.test(path)) || { sources: [ACCOUNT], needs: [], stale: false };
}

const DATE_KEYS = [
  ["startDate", "endDate"],
  ["start", "end"],
  ["from", "to"],
  ["since", "until"]
];
const STAMP_KEYS = [
  "date",
  "day",
  "at",
  "checkedAt",
  "checked_at",
  "lastRunAt",
  "generatedAt",
  "createdAt",
  "created_at",
  "finishedAt",
  "completedAt",
  "completed_at",
  "scannedAt",
  "auditedAt"
];
const CREATED_KEYS = new Set(["createdAt", "created_at"]);
const LAST_CHECK_KEYS = [
  "checkedAt",
  "finishedAt",
  "lastRunAt",
  "completedAt",
  "completed_at",
  "scannedAt",
  "auditedAt"
];
const ISO = /^\d{4}-\d{2}-\d{2}/;
const SCAN_ROWS = 500;

/** @param {unknown} value */
const day = (value) =>
  typeof value === "string" && ISO.test(value)
    ? /** @type {string} @description the check above proves a string */ (value).slice(0, 10)
    : "";

/** @param {Body | null | undefined} body */
function statedRange(body) {
  for (const holder of /** @type {Body[]} @description missing holders are filtered out */ (
    [body, body?.dateRange, body?.range, body?.period].filter(Boolean)
  )) {
    for (const [a, b] of DATE_KEYS) {
      const from = day(holder[a]);
      const to = day(holder[b]);
      if (from && to) return { from, to };
    }
  }
  return null;
}

/** @param {unknown} value
 * @param {string} path
 * @returns {unknown} */
const pick = (value, path) =>
  path
    .split(".")
    .reduce(
      (node, key) => (node == null ? undefined : /** @type {Body} @description a field of the answer */ (node)[key]),
      value
    );

/** @param {unknown} input
 * @returns {Body[]} */
const holders = (input) => {
  const value = /** @type {{ latest?: unknown, site?: { latest?: unknown }, audit?: unknown, report?: unknown } | null |
    undefined} @description only these fields are read */ (input);
  return /** @type {Body[]} @description only objects pass the filter */ (
    [
      value,
      value?.latest,
      value?.site,
      value?.site?.latest,
      value?.audit,
      value?.report,
      ...Object.values(value && typeof value === "object" && !Array.isArray(value) ? value : {})
    ].filter((node) => node && typeof node === "object" && !Array.isArray(node))
  );
};

/** @param {unknown} value */
function lastCheck(value) {
  for (const holder of holders(value))
    for (const key of LAST_CHECK_KEYS) {
      const stamp = day(holder[key]);
      if (stamp) return stamp;
    }
  return "";
}

/** @param {Body} body
 * @param {string | false} [field] */
function rowsOf(body, field) {
  if (field === false) return null;
  if (field) {
    const named = pick(body, field);
    if (Array.isArray(named)) return { key: field, rows: named };
  }
  /** @type {{ key: string, rows: unknown[] } | null} */
  let best = null;
  for (const [key, value] of Object.entries(body)) {
    if (Array.isArray(value) && (!best || value.length > best.rows.length)) best = { key, rows: value };
  }
  return best;
}

/** @param {unknown[]} rows */
function stampedRange(rows) {
  let from = "";
  let to = "";
  let dataTo = "";
  for (const item of rows.slice(0, SCAN_ROWS)) {
    if (!item || typeof item !== "object") continue;
    const row = /** @type {Body} @description checked to be an object */ (item);
    const dataKey = STAMP_KEYS.find((name) => !CREATED_KEYS.has(name) && day(row[name]));
    const dataStamp = dataKey ? day(row[dataKey]) : lastCheck(row);
    const stamp = STAMP_KEYS.map((name) => day(row[name])).find(Boolean) || dataStamp;
    if (!stamp) continue;
    if (!from || stamp < from) from = stamp;
    if (!to || stamp > to) to = stamp;
    if (dataStamp && (!dataTo || dataStamp > dataTo)) dataTo = dataStamp;
  }
  return from ? { range: { from, to }, dataTo } : null;
}

/** @param {{ path?: string, query?: { limit?: unknown }, body?: Body, connections?: Record<string, string>,
 *   auditedAt?: unknown, now?: number }} [input] */
export function answerCoverage({
  path = "",
  query = {},
  body = {},
  connections = {},
  auditedAt = "",
  now = Date.now()
} = {}) {
  const rule = coverageRule(path);
  const list = rowsOf(body, rule.rowsField);
  const checked = lastCheck(body) || (rule.crawlDated ? day(auditedAt) : "");
  const stated = statedRange(body);
  const stamped = !stated && list ? stampedRange(list.rows) : null;
  const dateRange = stated || stamped?.range || (checked ? { from: checked, to: checked } : null);
  const freshAsOf = stated?.to || stamped?.dataTo || checked || "";
  const cap = Number(query.limit || body.limit || body.rowLimit) || 0;
  const rows = list
    ? { field: list.key, returned: list.rows.length, ...(cap ? { cap, capped: list.rows.length >= cap } : {}) }
    : null;
  const sampled = Boolean(body.sampled || body.truncated || body.partial);
  const missing = rule.needs
    .map((key) => ({
      source:
        CONNECTION_LABELS[
          /** @type {keyof typeof CONNECTION_LABELS} @description rules only need listed connections */ (key)
        ],
      state:
        /** @type {Record<string, string>} @description defaults to no connections */ (connections)[key] ||
        "not_connected"
    }))
    .filter((row) => row.state !== "active");
  const staleDays =
    rule.stale !== false && freshAsOf ? Math.floor((now - Date.parse(`${freshAsOf}T23:59:59Z`)) / 86_400_000) : 0;
  const parts = [`Sources: ${rule.sources.join(", ")}.`];
  if (dateRange) parts.push(`Dates ${dateRange.from} to ${dateRange.to}.`);
  if (staleDays > 7) parts.push(`Newest data is ${staleDays} ${forCount(staleDays, "day", "days")} old.`);
  if (rows?.capped)
    parts.push(
      `${rows.returned} ${forCount(rows.returned, "row", "rows")}, the most this answer returns; more may exist.`
    );
  if (sampled) parts.push("This answer is a sample or was cut short.");
  for (const row of missing)
    parts.push(
      `${row.source} ${row.state === "needs_reconnect" ? "needs reconnecting" : "is not connected"}, so its data is missing.`
    );
  return {
    sources: rule.sources,
    dateRange,
    rows,
    sampled,
    missing,
    ...(staleDays > 7 ? { staleDays } : {}),
    note: parts.join(" ")
  };
}
