import { normalizeKeyword } from "./keyword-volume.js";
import { searchTerm } from "./quoted-value.js";

/** @typedef {{ keyword?: unknown, monthly?: unknown, difficulty?: unknown, cpc?: unknown, position?: unknown,
 *   yourPosition?: unknown, searchConsole?: { impressions?: unknown } | null, intent?: unknown, tracked?: unknown }} KeywordRow */

/** @type {Readonly<Record<string, (row: KeywordRow) => unknown>>} */
export const KEYWORD_SORTS = Object.freeze({
  keyword: (row) => String(row.keyword || "").toLowerCase(),
  monthly: (row) => row.monthly,
  difficulty: (row) => row.difficulty,
  cpc: (row) => row.cpc,
  position: (row) => row.position,
  yourPosition: (row) => row.yourPosition,
  impressions: (row) => row.searchConsole?.impressions
});

/** @param {unknown} value */
const words = (value) =>
  String(value || "")
    .toLowerCase()
    .split(/[,\n]+/)
    .map(searchTerm)
    .filter(Boolean);

/** @param {unknown} value */
const numberOrNull = (value) => {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** @template T
 * @param {T[]} [rows]
 * @param {{ include?: unknown, exclude?: unknown, minVolume?: unknown, maxDifficulty?: unknown, intent?: unknown,
 *   hideTracked?: unknown }} [filters] */
export function filterKeywordRows(rows = [], filters = {}) {
  const include = words(filters.include);
  const exclude = words(filters.exclude);
  const minVolume = numberOrNull(filters.minVolume);
  const maxDifficulty = numberOrNull(filters.maxDifficulty);
  const intent = String(filters.intent || "");
  return rows.filter((item) => {
    const row = /** @type {KeywordRow} @description the fields read here */ (item);
    const keyword = String(row.keyword || "").toLowerCase();
    if (include.length && !include.every((word) => keyword.includes(word))) return false;
    if (exclude.some((word) => keyword.includes(word))) return false;
    if (minVolume !== null && !(Number(row.monthly) >= minVolume)) return false;
    if (
      maxDifficulty !== null &&
      !(
        row.difficulty !== null &&
        row.difficulty !== undefined &&
        /** @type {number} @description checked against null and undefined */ (row.difficulty) <= maxDifficulty
      )
    )
      return false;
    if (intent && row.intent !== intent) return false;
    if (filters.hideTracked && row.tracked) return false;
    return true;
  });
}

/** @template T
 * @param {T[]} [rows]
 * @param {string} [key]
 * @param {string} [direction] */
export function sortKeywordRows(rows = [], key = "", direction = "desc") {
  const pick = KEYWORD_SORTS[key];
  if (!pick) return rows;
  const sign = direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({
      row,
      index,
      value: pick(/** @type {KeywordRow} @description the fields read here */ (row))
    }))
    .sort((a, b) => {
      const missingA = a.value === null || a.value === undefined || a.value === "";
      const missingB = b.value === null || b.value === undefined || b.value === "";
      if (missingA !== missingB) return missingA ? 1 : -1;
      if (missingA || a.value === b.value) return a.index - b.index;
      const left = /** @type {number | string} @description sort values are numbers or strings */ (a.value);
      const right = /** @type {number | string} @description sort values are numbers or strings */ (b.value);
      return (left < right ? -1 : 1) * sign;
    })
    .map(({ row }) => row);
}

/** @param {string} key */
export const defaultDirection = (key) =>
  ["keyword", "difficulty", "position", "yourPosition"].includes(key) ? "asc" : "desc";

/** @param {unknown} value */
const keywordOf = (value) =>
  normalizeKeyword(
    typeof value === "object" && value
      ? (/** @type {{ keyword?: unknown, query?: unknown }} @description a saved row */ (value).keyword ??
          /** @type {{ query?: unknown }} @description a Search Console row */ (value).query)
      : value
  );

/** @param {unknown} [saved] */
export function trackedKeywordSet(saved = []) {
  return new Set((Array.isArray(saved) ? saved : []).map(keywordOf).filter(Boolean));
}

/** @param {Set<string>} tracked
 * @param {unknown} keyword */
export const isTracked = (tracked, keyword) => tracked.has(normalizeKeyword(keyword));

/** @template T
 * @param {T[]} [rows]
 * @param {Set<string>} [tracked] */
export function markTrackedRows(rows = [], tracked = new Set()) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    .../** @type {object} @description each row is an object */ (row),
    tracked: isTracked(tracked, /** @type {KeywordRow} @description the fields read here */ (row)?.keyword)
  }));
}

/** @param {unknown[]} [picked]
 * @param {unknown} [saved]
 * @param {unknown} [cap] */
export function planTrackSelection(picked = [], saved = [], cap = 0) {
  const tracked = trackedKeywordSet(saved);
  const room = Math.max(0, Math.floor(Number(cap) || 0) - tracked.size);
  const seen = new Set();
  const fresh = [];
  let already = 0;
  for (const value of picked) {
    const keyword = keywordOf(value);
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    if (tracked.has(keyword)) already += 1;
    else fresh.push(keyword);
  }
  return { add: fresh.slice(0, room), skipped: fresh.slice(room), already, room };
}

/** @param {number} count */
const keywords = (count) => `${count} keyword${count === 1 ? "" : "s"}`;

/** @param {{ added?: number, skipped?: number, already?: number, cap?: number }} input */
export function trackSelectionMessage({ added = 0, skipped = 0, already = 0, cap = 0 }) {
  const parts = [];
  if (added) parts.push(`Added ${keywords(added)} to tracking, checked from your next audit.`);
  if (already) parts.push(`${keywords(already)} ${already === 1 ? "was" : "were"} already tracked.`);
  if (skipped)
    parts.push(
      `Your plan tracks up to ${cap} keywords for this site, so ${keywords(skipped)} ${skipped === 1 ? "wasn’t" : "weren’t"} added. Remove some under Your keywords in the Google rankings panel to make room.`
    );
  return parts.join(" ");
}
