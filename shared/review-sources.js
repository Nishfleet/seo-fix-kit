import { cleanText } from "./text.js";

export const REVIEW_SOURCES = Object.freeze({
  facebook: "Facebook",
  tripadvisor: "Tripadvisor",
  trustpilot: "Trustpilot"
});
const HISTORY_POINTS = 26;
const SEEN_MAX = 300;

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

const clean = (review) => ({
  id: cleanText(String(review.id || ""), 200),
  stars: Math.max(1, Math.min(5, Math.round(Number(review.stars) || 0))) || null,
  reviewer: cleanText(review.reviewer || "", 80),
  comment: cleanText(review.comment || "", 1000),
  createTime: String(review.createTime || "")
});

export const tripadvisorReviews = (payload) =>
  (payload?.data || []).map((row) =>
    clean({
      id: row.id,
      stars: row.rating,
      reviewer: row.user?.username,
      comment: [row.title, row.text].filter(Boolean).join(". "),
      createTime: row.published_date
    })
  );

export const trustpilotReviews = (payload) =>
  (payload?.reviews || []).map((row) =>
    clean({
      id: row.id,
      stars: row.stars,
      reviewer: row.consumer?.displayName,
      comment: [row.title, row.text].filter(Boolean).join(". "),
      createTime: row.createdAt
    })
  );

export const facebookReviews = (payload) =>
  (payload?.data || []).map((row) =>
    clean({
      id: row.open_graph_story?.id || `${row.created_time}:${row.reviewer?.id || ""}`,
      stars:
        row.rating || (row.recommendation_type === "negative" ? 1 : row.recommendation_type === "positive" ? 5 : 0),
      reviewer: row.reviewer?.name,
      comment: row.review_text,
      createTime: row.created_time
    })
  );

export function newLowReviews(reviews, seenIds, { first = false } = {}) {
  const seen = new Set(seenIds || []);
  const fresh = reviews.filter((review) => review.id && !seen.has(review.id));
  const ids = [...fresh.map((review) => review.id), ...(seenIds || [])].slice(0, SEEN_MAX);
  return { low: first ? [] : fresh.filter((review) => review.stars && review.stars <= 2), ids };
}

export function addHistory(history, point) {
  const rows = Array.isArray(history) ? history : [];
  const day = String(point.at || "").slice(0, 10);
  const kept = rows.filter((row) => String(row.at || "").slice(0, 10) !== day);
  return [...kept, point].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-HISTORY_POINTS);
}

export function sourceVelocity(history, now = Date.now()) {
  const rows = (Array.isArray(history) ? history : []).filter((row) => Number.isFinite(Number(row.count)));
  if (rows.length < 2) return null;
  const latest = rows.at(-1);
  const oldest = rows.find((row) => now - Date.parse(row.at) <= 120 * 86_400_000) || rows[0];
  const days = (Date.parse(latest.at) - Date.parse(oldest.at)) / 86_400_000;
  if (!(days >= 14)) return null;
  return { perMonth: Number((((latest.count - oldest.count) / days) * 30).toFixed(1)), days: Math.round(days) };
}
