import { parseDelimited } from "./competitor-playbook.js";
import { splitTagCell } from "./rank-tag-rules.js";
import { cleanText } from "./text.js";

export const RANK_IMPORT_MAX_BYTES = 8_000_000;
export const RANK_IMPORT_MAX_ROWS = 60_000;
export const RANK_IMPORT_MAX_KEYWORDS = 2000;
export const RANK_IMPORT_MAX_YEARS = 5;

const KEYWORD_HEADERS = /^(keywords?|search terms?|search queries|query|queries|phrase|kw)$/;
const DATE_HEADERS = /^(date|day|checked|check date|tracked on|date checked|ranking date|timestamp)$/;
const RANK_HEADERS = /^(position|positions|rank|ranking|google rank|google position|pos|current position|rank google)$/;
const URL_HEADERS = /^(url|urls|landing|landing page|ranking url|ranking page|page|found url|result url)$/;

const TAG_HEADERS = /^(tags?|groups?|labels?|keyword tags?|keyword groups?|keyword labels?|folder|folders)$/;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** @param {number} value @returns {string} */
const pad = (value) => String(value).padStart(2, "0");
/** @param {unknown} header @returns {string} */
const normal = (header) =>
  String(header || "")
    .toLowerCase()
    .replace(/[_\s]+/g, " ")
    .trim();

/** @param {string | number} year @param {string | number} month @param {string | number} day @returns {string} */
function isoDay(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return "";
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : "";
}

const SLASH_DATE = /(?:^|\D)(\d{1,2})\/(\d{1,2})\/(20\d{2})(?!\d)/;

/** @param {unknown[]} cells
 * @returns {boolean} */
export function slashDatesDayFirst(cells) {
  let dayFirst = false;
  for (const cell of cells) {
    const match = String(cell || "").match(SLASH_DATE);
    if (!match) continue;
    if (Number(match[2]) > 12) return false;
    if (Number(match[1]) > 12) dayFirst = true;
  }
  return dayFirst;
}

/** @param {unknown} value
 * @param {{ dayFirst?: boolean }} [options] */
export function parseRankDate(value, { dayFirst = false } = {}) {
  const text = String(value || "").trim();
  let match = text.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/);
  if (match) return isoDay(match[1], match[2], match[3]);
  match = text.match(/(?:^|\D)(20\d{2})(\d{2})(\d{2})(?!\d)/);
  if (match) return isoDay(match[1], match[2], match[3]);
  match = text.match(/(?:^|\D)(\d{1,2})\.(\d{1,2})\.(20\d{2})(?!\d)/);
  if (match) return isoDay(match[3], match[2], match[1]);
  match = text.match(SLASH_DATE);
  if (match) {
    const [first, second] = [Number(match[1]), Number(match[2])];
    const dayLeads = first > 12 || (dayFirst && second <= 12);
    return dayLeads ? isoDay(match[3], second, first) : isoDay(match[3], first, second);
  }
  match = text.toLowerCase().match(/([a-z]{3})[a-z]*\.? (\d{1,2}),? (20\d{2})/);
  if (match && MONTHS.includes(match[1])) return isoDay(match[3], MONTHS.indexOf(match[1]) + 1, match[2]);
  match = text.toLowerCase().match(/(\d{1,2}) ([a-z]{3})[a-z]*\.? (20\d{2})/);
  if (match && MONTHS.includes(match[2])) return isoDay(match[3], MONTHS.indexOf(match[2]) + 1, match[1]);
  return "";
}

/** @param {unknown} value @returns {number | null} 1 to 100, 0 for not ranking, null when unreadable */
export function parseRankValue(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!text) return null;
  if (/^(-|–|—|n\/a|na|none|not ranking|not found|not in top.*|>\s*\d+|\d+\s*\+|out|lost|0)$/.test(text)) return 0;
  const match = text.match(/^#?(\d{1,3})(?:\.0+)?(?:\s|\(|$)/);
  if (!match) return null;
  const rank = Number(match[1]);
  return rank >= 1 && rank <= 100 ? rank : rank > 100 ? 0 : null;
}

/** @param {string[][]} rows @returns {number} */
function headerRow(rows) {
  const at = rows.slice(0, 15).findIndex((row) => row.some((cell) => KEYWORD_HEADERS.test(normal(cell))));
  return at;
}

/** @param {string[]} header @returns {[string, { rank: number, url: number }][]} */
function wideColumns(header) {
  /** @type {Map<string, { rank: number, url: number }>} */
  const dates = new Map();
  const dayFirst = slashDatesDayFirst(header);
  header.forEach((cell, index) => {
    const name = normal(cell);
    if (KEYWORD_HEADERS.test(name)) return;
    const date = parseRankDate(cell, { dayFirst });
    if (!date) return;
    const entry = dates.get(date) || { rank: -1, url: -1 };
    if (/landing|url|page/.test(name)) entry.url = index;
    else if (/type|diff|change|volume|cpc|visib|traffic|estimat|compet|serp|feature/.test(name)) return;
    else if (entry.rank < 0) entry.rank = index;
    dates.set(date, entry);
  });
  return [...dates.entries()].filter(([, entry]) => entry.rank >= 0);
}

/** @param {string} text @param {{ now?: number }} [options] */
export function parseRankHistoryCsv(text, { now = Date.now() } = {}) {
  const rows = parseDelimited(String(text || "").slice(0, RANK_IMPORT_MAX_BYTES), RANK_IMPORT_MAX_ROWS + 20);
  const at = headerRow(rows);
  if (at < 0) return { ok: false, error: "No Keyword column was found in the first 15 rows." };
  const header = rows[at].map(normal);
  const body = rows.slice(at + 1);
  const keywordAt = header.findIndex((name) => KEYWORD_HEADERS.test(name));
  const dateAt = header.findIndex((name) => DATE_HEADERS.test(name));
  const rankAt = header.findIndex((name) => RANK_HEADERS.test(name));
  const urlAt = header.findIndex((name) => URL_HEADERS.test(name));
  const tagAt = header.findIndex((name) => TAG_HEADERS.test(name));
  /** @type {Map<string, string[]>} */
  const tagsByKeyword = new Map();
  /** @param {string | undefined} rawKeyword @param {string | undefined} rawTags */
  const keepTags = (rawKeyword, rawTags) => {
    if (tagAt < 0) return;
    const keyword = cleanText(rawKeyword, 200).toLowerCase();
    if (!keyword || !keywords.has(keyword)) return;
    const tags = splitTagCell(rawTags);
    if (!tags.length) return;
    tagsByKeyword.set(keyword, [...new Set([...(tagsByKeyword.get(keyword) || []), ...tags])].slice(0, 5));
  };
  const latest = new Date(now).toISOString().slice(0, 10);
  const earliest = new Date(now - RANK_IMPORT_MAX_YEARS * 366 * 86_400_000).toISOString().slice(0, 10);
  /** @type {Map<string, { keyword: string, date: string, position: number, url: string }>} */
  const seen = new Map();
  /** @type {Set<string>} */
  const keywords = new Set();
  let skipped = 0;
  /** @param {string | undefined} rawKeyword @param {string} date @param {string | undefined} rawRank
   * @param {string | undefined} rawUrl */
  const add = (rawKeyword, date, rawRank, rawUrl) => {
    const keyword = cleanText(rawKeyword, 200).toLowerCase();
    const position = parseRankValue(rawRank);
    if (!keyword || !date || position === null || date > latest || date < earliest) {
      skipped += 1;
      return;
    }
    if (!keywords.has(keyword)) {
      if (keywords.size >= RANK_IMPORT_MAX_KEYWORDS) {
        skipped += 1;
        return;
      }
      keywords.add(keyword);
    }
    const key = `${keyword}\n${date}`;
    const old = seen.get(key);
    if (old && old.position > 0 && (position === 0 || old.position <= position)) return;
    seen.set(key, { keyword, date, position, url: /^https?:\/\//i.test(rawUrl || "") ? cleanText(rawUrl, 500) : "" });
  };
  let format = "long";
  if (dateAt >= 0 && rankAt >= 0) {
    const dayFirst = slashDatesDayFirst(body.map((row) => row[dateAt]));
    for (const row of body) {
      add(row[keywordAt], parseRankDate(row[dateAt], { dayFirst }), row[rankAt], row[urlAt]);
      keepTags(row[keywordAt], row[tagAt]);
    }
  } else {
    const columns = wideColumns(rows[at]);
    if (!columns.length)
      return {
        ok: false,
        error: "Found a Keyword column but no dates: add a Date and Position column, or one column per date."
      };
    format = "wide";
    for (const row of body) {
      for (const [date, entry] of columns)
        add(row[keywordAt], date, row[entry.rank], entry.url >= 0 ? row[entry.url] : "");
      keepTags(row[keywordAt], row[tagAt]);
    }
  }
  const parsed = [...seen.values()].sort((a, b) => a.keyword.localeCompare(b.keyword) || a.date.localeCompare(b.date));
  if (!parsed.length) return { ok: false, error: "No rows had a keyword, a date and a position we could read." };
  const dates = parsed.map((row) => row.date).sort();
  return {
    ok: true,
    format,
    rows: parsed,
    keywords: keywords.size,
    from: dates[0],
    to: dates.at(-1),
    skipped,
    tags: [...tagsByKeyword.entries()].map(([keyword, tags]) => ({ keyword, tags }))
  };
}
