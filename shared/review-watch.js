export const REVIEW_WATCH_MODES = Object.freeze({
  off: "Off",
  alerts: "Alert me about 1 and 2 star reviews",
  auto_positive: "Alert me, and reply to 4 and 5 star reviews automatically"
});
export const AUTO_REPLY_DAILY_CAP = 20;
export const SEEN_LIMIT = 300;
/** @type {Record<string, number | undefined>} */
const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

/** @typedef {{ id?: string, starRating?: string, stars?: unknown, source?: string, comment?: unknown, reviewer?: unknown }} WatchedReview */

/** @param {WatchedReview | null | undefined} review @returns {number} */
export const starsOf = (review) => STARS[String(review?.starRating)] || Number(review?.stars) || 0;

/** @param {unknown} plan @returns {number} */
export function watchInterval(plan) {
  return plan === "agency_workspace" ? 60 * 60_000 : 24 * 60 * 60_000;
}

/** @template {WatchedReview} R
 * @param {R[]} [reviews] @param {string[]} [seen] @param {{ first?: boolean }} [options] */
export function sortNewReviews(reviews = [], seen = [], { first = false } = {}) {
  const known = new Set(seen);
  const fresh = reviews.filter((review) => review?.id && !known.has(review.id));
  const ids = [...new Set([...reviews.map((review) => review?.id).filter(Boolean), ...seen])].slice(0, SEEN_LIMIT);
  if (first) return { low: [], positive: [], ids };
  return {
    low: fresh.filter((review) => starsOf(review) > 0 && starsOf(review) <= 2),
    positive: fresh.filter((review) => starsOf(review) >= 4),
    ids
  };
}

/** @param {{ auto_day?: unknown, auto_count?: unknown }} watch @param {string} day @returns {number} */
export function autoReplyBudget(watch, day) {
  const used = watch.auto_day === day ? Number(watch.auto_count || 0) : 0;
  return Math.max(0, AUTO_REPLY_DAILY_CAP - used);
}

/** @param {unknown} source @returns {string} */
export const reviewSourceName = (source) =>
  ({ facebook: "Facebook", tripadvisor: "Tripadvisor", trustpilot: "Trustpilot" })[String(source || "")] || "Google";

/** @param {string} site @param {WatchedReview[]} reviews @returns {{ subject: string, lines: string[] }} */
export function lowStarAlertText(site, reviews) {
  const where = reviewSourceName(reviews[0]?.source);
  const lines = reviews.slice(0, 5).map((review) => {
    const words = String(review.comment || "No text, rating only.").replace(/\s+/g, " ");
    return `${starsOf(review)}★ ${review.reviewer || "A customer"}: ${words.length > 200 ? `${words.slice(0, 200)}…` : words}`;
  });
  return {
    subject: `${reviews.length === 1 ? "A new" : reviews.length} ${reviews.length === 1 ? `low-star ${where} review` : `new low-star ${where} reviews`} for ${site}`,
    lines
  };
}
