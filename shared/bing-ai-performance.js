export const MAX_BING_EXPORT_BYTES = 5_000_000;

/** @param {unknown} [text] */
export function parseCsv(text = "") {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let cell = "";
  let quoted = false;
  const input = String(text).replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === "," || char === "\t" || char === ";") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

/** @param {unknown} value */
const number = (value) => Number(String(value || "").replace(/[^0-9.-]/g, "")) || 0;
/** @param {string[]} header @param {RegExp[]} patterns */
const findColumn = (header, patterns) => header.findIndex((name) => patterns.some((pattern) => pattern.test(name)));
const NOT_A_COUNT =
  /share|rate|ratio|%|percent|avg|average|position|rank|change|trend|not cited|without|opportunit|\bgap/;

/** @param {string[]} header */
function countColumn(header) {
  const counts = header.map((name) => (NOT_A_COUNT.test(name) ? "" : name));
  const exact = findColumn(counts, [/^(total |number of )?citations?( count)?$/]);
  return exact !== -1 ? exact : findColumn(counts, [/citation/, /^count$/, /mentions?/]);
}

/** @param {unknown} [text] @param {{ host?: string }} [options] */
export function analyzeBingAiPerformance(text = "", { host = "" } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { status: "empty" };
  const header = rows[0].map((name) => name.trim().toLowerCase());
  const citationsAt = countColumn(header);
  const queryAt = findColumn(header, [/grounding/, /quer/, /prompt/]);
  const pageAt = findColumn(header, [/^url$/, /page/, /^link/]);
  const dateAt = findColumn(header, [/^date$/, /day/]);
  const intentAt = findColumn(header, [/intent/]);
  const topicAt = findColumn(header, [/topic/]);
  const gapAt = findColumn(header, GAP_COLUMNS);
  const youAt = findColumn(header, YOU_COLUMNS);
  const sitesAt = findColumn(header, SITE_COLUMNS);
  const portfolio = topicAt !== -1 && queryAt !== -1 && (citationsAt !== -1 || gapAt !== -1 || youAt !== -1);
  if (!portfolio && (citationsAt === -1 || (queryAt === -1 && pageAt === -1 && dateAt === -1)))
    return { status: "unrecognized", header };
  const gaps = portfolio ? topicGaps(rows.slice(1), { topicAt, queryAt, citationsAt, gapAt, youAt, sitesAt }) : null;
  const queries = new Map();
  const pages = new Map();
  const days = new Map();
  const intents = new Map();
  const topics = new Map();
  let total = 0;
  /** @param {Map<string, number>} map @param {string} key @param {number} citations */
  const add = (map, key, citations) => key && map.set(key, (map.get(key) || 0) + citations);
  for (const cells of citationsAt === -1 ? [] : rows.slice(1)) {
    const citations = number(cells[citationsAt]);
    if (!citations) continue;
    total += citations;
    if (queryAt !== -1) add(queries, cells[queryAt].trim().toLowerCase(), citations);
    if (pageAt !== -1) add(pages, cells[pageAt].trim(), citations);
    if (dateAt !== -1) add(days, cells[dateAt].trim(), citations);
    if (intentAt !== -1) add(intents, cells[intentAt].trim(), citations);
    if (topicAt !== -1) add(topics, cells[topicAt].trim(), citations);
  }
  /** @param {Map<string, number>} map @param {number} [limit] */
  const top = (map, limit = 20) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([key, citations]) => ({ key, citations }));
  const wanted = String(host || "")
    .replace(/^www\./, "")
    .toLowerCase();
  const offSite = wanted
    ? [...pages.keys()].filter((url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "").toLowerCase() !== wanted;
        } catch {
          return false;
        }
      }).length
    : 0;
  return {
    status: total || gaps?.queryCount ? "ready" : "empty",
    source: "bing-webmaster-ai-performance",
    totalCitations: total,
    rows: rows.length - 1,
    queries: top(queries),
    queryCount: queries.size,
    pages: top(pages),
    pageCount: pages.size,
    daily: [...days.entries()].map(([day, citations]) => ({ day, citations })).slice(-120),
    intents: top(intents, 10),
    topics: top(topics, 10),
    offSitePages: offSite,
    portfolio: gaps
  };
}

const GAP_COLUMNS = [/opportunit/, /not cited/, /missing/, /\bgap/];
const YOU_COLUMNS = [/cited.*\byou\b/, /^you(r site)?$/, /your (site|domain).*cited/];
const SITE_COLUMNS = [/(other|competing|competitor|cited) (sites?|domains?|sources?)/, /^competitors?$/, /^sites?$/];
const NO = /^(no|false|n|0|-|—|none|n\/a)$/i;

/** @param {unknown} value */
const flagged = (value) => {
  const text = String(value || "").trim();
  return Boolean(text) && !NO.test(text);
};

/** @param {unknown} value */
const siteList = (value) =>
  [
    ...new Set(
      String(value || "")
        .split(/[|;,\s]+/)
        .map((item) =>
          item
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, "")
            .replace(/^www\./, "")
            .replace(/\/.*$/, "")
        )
        .filter((item) => item.includes("."))
    )
  ].slice(0, 5);

/** @param {string[][]} rows
 * @param {{ topicAt: number, queryAt: number, citationsAt: number, gapAt: number, youAt: number, sitesAt: number }} columns
 */
function topicGaps(rows, { topicAt, queryAt, citationsAt, gapAt, youAt, sitesAt }) {
  /** @type {Map<string, { topic: string, cited: number, citedQueries: number, gapQueries: number, rivals: Map<string, number> }>} */
  const topics = new Map();
  /** @type {{ query: string, topic: string, rivals: string[] }[]} */
  const gaps = [];
  for (const cells of rows) {
    const topic = String(cells[topicAt] || "").trim() || "Other";
    const query = String(cells[queryAt] || "")
      .trim()
      .toLowerCase();
    if (!query) continue;
    const citations = citationsAt === -1 ? 0 : number(cells[citationsAt]);
    const rivals = sitesAt === -1 ? [] : siteList(cells[sitesAt]);
    const gap =
      gapAt !== -1
        ? flagged(cells[gapAt])
        : youAt !== -1
          ? !flagged(cells[youAt])
          : citationsAt !== -1 && citations === 0 && rivals.length > 0;
    const entry = topics.get(topic) || { topic, cited: 0, citedQueries: 0, gapQueries: 0, rivals: new Map() };
    if (citations > 0 && !gap) {
      entry.cited += citations;
      entry.citedQueries += 1;
    }
    if (gap) {
      entry.gapQueries += 1;
      for (const rival of rivals) entry.rivals.set(rival, (entry.rivals.get(rival) || 0) + 1);
      gaps.push({ query, topic, rivals });
    }
    topics.set(topic, entry);
  }
  return {
    queryCount: gaps.length,
    topics: [...topics.values()]
      .map(({ rivals, ...entry }) => ({
        ...entry,
        rivals: [...rivals.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([site]) => site)
      }))
      .sort((a, b) => b.gapQueries - a.gapQueries || b.cited - a.cited)
      .slice(0, 20),
    gaps: gaps.slice(0, 50)
  };
}
