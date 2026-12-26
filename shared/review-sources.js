import { cleanText } from "./text.js";

export const REVIEW_SOURCES = Object.freeze({
  facebook: "Facebook",
  tripadvisor: "Tripadvisor",
  trustpilot: "Trustpilot"
});
const HISTORY_POINTS = 26;
const SEEN_MAX = 300;

/** @param {unknown} value */
export function tripadvisorLocationId(value) {
  const text = String(value || "").trim();
  if (/^\d{3,12}$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (!/(^|\.)tripadvisor\.[a-z.]+$/i.test(url.hostname)) return "";
    return url.pathname.match(/-d(\d{3,12})(?:-|\.|$)/)?.[1] || "";
  } catch {
    return "";
  }
}

/** @param {unknown} value @param {unknown} [fallback] */
export function trustpilotDomain(value, fallback = "") {
  const text = String(value || "").trim();
  if (!text) return String(fallback || "").replace(/^www\./, "");
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    if (/(^|\.)trustpilot\.com$/i.test(url.hostname)) {
      return (url.pathname.match(/^\/review\/([^/?#]+)/)?.[1] || "").toLowerCase().replace(/^www\./, "");
    }
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @typedef {{ id?: unknown, stars?: unknown, reviewer?: unknown, comment?: unknown, createTime?: unknown }} RawReview */
/** @description One review as any of the three providers sends it; no field is guaranteed.
 * @typedef {{
 *   id?: unknown, rating?: unknown, stars?: unknown, title?: unknown, text?: unknown, published_date?: unknown,
 *   createdAt?: unknown, user?: { username?: unknown } | null, consumer?: { displayName?: unknown } | null,
 *   open_graph_story?: { id?: unknown } | null, created_time?: unknown, recommendation_type?: unknown,
 *   review_text?: unknown, reviewer?: { id?: unknown, name?: unknown } | null
 * }} ProviderReview
 */
/** @typedef {{ data?: (ProviderReview | null)[] | null, reviews?: (ProviderReview | null)[] | null } | null | undefined} ReviewPayload */
/** @typedef {{ at?: unknown, count?: unknown }} HistoryPoint */

/** @param {RawReview} review */
const clean = (review) => ({
  id: cleanText(String(review.id || ""), 200),
  stars: /** @type {number} @description clamped to 1 to 5, so the null arm is never taken */ (
    Math.max(1, Math.min(5, Math.round(Number(review.stars) || 0))) || null
  ),
  reviewer: cleanText(review.reviewer || "", 80),
  comment: cleanText(review.comment || "", 1000),
  createTime: String(review.createTime || "")
});

/** @param {ReviewPayload} payload */
export const tripadvisorReviews = (payload) =>
  (payload?.data || [])
    .filter((row) => !!row)
    .map((row) =>
      clean({
        id: row.id,
        stars: row.rating,
        reviewer: row.user?.username,
        comment: [row.title, row.text].filter(Boolean).join(". "),
        createTime: row.published_date
      })
    );

/** @param {ReviewPayload} payload */
export const trustpilotReviews = (payload) =>
  (payload?.reviews || [])
    .filter((row) => !!row)
    .map((row) =>
      clean({
        id: row.id,
        stars: row.stars,
        reviewer: row.consumer?.displayName,
        comment: [row.title, row.text].filter(Boolean).join(". "),
        createTime: row.createdAt
      })
    );

/** @param {ReviewPayload} payload */
export const facebookReviews = (payload) =>
  (payload?.data || [])
    .filter((row) => !!row)
    .map((row) =>
      clean({
        id: row.open_graph_story?.id || `${row.created_time}:${row.reviewer?.id || ""}`,
        stars:
          row.rating || (row.recommendation_type === "negative" ? 1 : row.recommendation_type === "positive" ? 5 : 0),
        reviewer: row.reviewer?.name,
        comment: row.review_text,
        createTime: row.created_time
      })
    );

/** @param {ReturnType<typeof clean>[]} reviews
 * @param {string[] | null | undefined} seenIds
 * @param {{ first?: boolean }} [options]
 */
export function newLowReviews(reviews, seenIds, { first = false } = {}) {
  const seen = new Set(seenIds || []);
  const fresh = reviews.filter((review) => review.id && !seen.has(review.id));
  const ids = [...fresh.map((review) => review.id), ...(seenIds || [])].slice(0, SEEN_MAX);
  return { low: first ? [] : fresh.filter((review) => review.stars && review.stars <= 2), ids };
}

/** @template {HistoryPoint} T
 * @param {T[] | null | undefined} history
 * @param {T} point
 * @returns {T[]}
 */
export function addHistory(history, point) {
  const rows = Array.isArray(history) ? history : [];
  const day = String(point.at || "").slice(0, 10);
  const kept = rows.filter((row) => String(row.at || "").slice(0, 10) !== day);
  return [...kept, point].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-HISTORY_POINTS);
}

/** @param {HistoryPoint[] | null | undefined} history @param {number} [now] */
export function sourceVelocity(history, now = Date.now()) {
  const rows = (Array.isArray(history) ? history : []).filter((row) => Number.isFinite(Number(row.count)));
  if (rows.length < 2) return null;
  const latest = rows.at(-1);
  /** @param {HistoryPoint | undefined} row */
  const time = (row) =>
    Date.parse(/** @type {string} @description Date.parse stringifies whatever was stored */ (row?.at));
  const oldest = rows.find((row) => now - time(row) <= 120 * 86_400_000) || rows[0];
  const days = (time(latest) - time(oldest)) / 86_400_000;
  if (!(days >= 14)) return null;
  const gained =
    /** @type {number} @description rows with a non-numeric count were filtered out */ (latest?.count) -
    /** @type {number} @description rows with a non-numeric count were filtered out */ (oldest.count);
  return { perMonth: Number(((gained / days) * 30).toFixed(1)), days: Math.round(days) };
}
