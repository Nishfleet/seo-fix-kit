import { cleanText } from "./text.js";
import { forCount } from "./for-count.js";

/** @typedef {ReturnType<typeof cleanThemeReviews>[number]} ThemeReview */
/** @typedef {{ name: string, own?: boolean, reviews: ThemeReview[] }} ReviewGroup A business and its recent reviews */
/** @typedef {{ theme: string, polarity: string }} ThemeTag */
/** @typedef {{ mentions: number, share: number, praise: number, complaints: number, praiseQuote: string, complaintQuote: string }} ThemeStats */
/** @typedef {ReturnType<typeof themeProfile>} ThemeProfile */
/** @typedef {{ theme: string, label: string, you: ThemeStats | null, rivals: { praise: number | null, complaints: number | null } }} ThemeRow */
/** @typedef {{ you?: ThemeProfile | null, rivals?: unknown[], rows?: ThemeRow[], checkedAt?: string }} ThemeComparisonLike A theme comparison as built, or as stored with the day it was checked */

export const REVIEW_THEMES = Object.freeze({
  staff: "Staff and friendliness",
  speed: "Speed and wait time",
  price: "Price and value",
  quality: "Quality of the work or product",
  communication: "Communication",
  reliability: "Reliability and punctuality",
  expertise: "Knowledge and advice",
  cleanliness: "Cleanliness",
  booking: "Booking and availability",
  location: "Location and parking"
});
export const REVIEW_THEMES_COST_USD = 0.4;
export const REVIEW_THEME_LIMITS = Object.freeze({ own: 150, perRival: 40, rivals: 3, text: 400, quote: 160 });
const POLARITIES = new Set(["positive", "negative"]);
const MIN_REVIEWS = 5;
const MIN_MENTIONS = 3;

export const REVIEW_THEMES_SCHEMA = {
  type: "object",
  properties: {
    reviews: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          themes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                theme: { type: "string", enum: Object.keys(REVIEW_THEMES) },
                polarity: { type: "string", enum: ["positive", "negative"] }
              },
              required: ["theme", "polarity"],
              additionalProperties: false
            }
          }
        },
        required: ["id", "themes"],
        additionalProperties: false
      }
    }
  },
  required: ["reviews"],
  additionalProperties: false
};

/** @param {unknown} list @param {number} limit */
export function cleanThemeReviews(list, limit) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map((review, index) => ({
      id: cleanText(review?.id || `r${index + 1}`, 120),
      stars: Math.min(5, Math.max(0, Number(review?.stars) || 0)),
      text: cleanText(review?.text || "", REVIEW_THEME_LIMITS.text)
    }))
    .filter((review) => review.text.length >= 15 && !seen.has(review.id) && seen.add(review.id))
    .slice(0, limit);
}

/** @param {ReviewGroup[]} groups */
export function reviewThemesPrompt(groups) {
  return [
    "You sort customer reviews of local businesses into themes. For each review, list every theme the reviewer clearly praises or complains about, with polarity positive or negative.",
    `Themes: ${Object.entries(REVIEW_THEMES)
      .map(([key, label]) => `${key} (${label})`)
      .join(", ")}.`,
    "Only use a theme when the review says something about it. A review can have no themes. Read reviews in any language.",
    'Return JSON {"reviews":[{"id","themes":[{"theme","polarity"}]}]} with one entry per review id.',
    "",
    JSON.stringify(groups.flatMap((group) => group.reviews.map(({ id, stars, text }) => ({ id, stars, text }))))
  ].join("\n");
}

/** @param {{ reviews?: unknown } | null | undefined} payload @param {Set<string>} ids */
export function parseThemeTags(payload, ids) {
  /** @type {Map<string, ThemeTag[]>} */
  const tags = new Map();
  for (const row of Array.isArray(payload?.reviews) ? payload.reviews : []) {
    if (!ids.has(row?.id)) continue;
    /** @type {ThemeTag[]} */
    const list = [];
    for (const item of Array.isArray(row.themes) ? row.themes : []) {
      if (!Object.hasOwn(REVIEW_THEMES, item?.theme) || !POLARITIES.has(item?.polarity)) continue;
      if (list.some((seen) => seen.theme === item.theme)) continue;
      list.push({ theme: item.theme, polarity: item.polarity });
    }
    tags.set(row.id, list);
  }
  return tags;
}

/** @param {number} part @param {number} whole */
const share = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** @param {ReviewGroup} group @param {Map<string, ThemeTag[]>} tags */
export function themeProfile(group, tags) {
  const reviews = group.reviews.filter((review) => tags.has(review.id));
  /** @type {Record<string, ThemeStats>} */
  const themes = {};
  for (const key of Object.keys(REVIEW_THEMES)) {
    const hits = reviews.filter((review) => tags.get(review.id)?.some((tag) => tag.theme === key));
    const positive = hits.filter(
      (review) => tags.get(review.id)?.find((tag) => tag.theme === key)?.polarity === "positive"
    );
    const negative = hits.filter(
      (review) => tags.get(review.id)?.find((tag) => tag.theme === key)?.polarity === "negative"
    );
    /** @param {ThemeReview[]} rows */
    const quote = (rows) => (rows[0] ? cleanText(rows[0].text, REVIEW_THEME_LIMITS.quote) : "");
    themes[key] = {
      mentions: hits.length,
      share: share(hits.length, reviews.length),
      praise: share(positive.length, reviews.length),
      complaints: share(negative.length, reviews.length),
      praiseQuote: quote(positive),
      complaintQuote: quote(negative.sort((a, b) => a.stars - b.stars))
    };
  }
  return { name: group.name, own: Boolean(group.own), reviews: reviews.length, themes };
}

/** @param {ThemeProfile[]} profiles */
export function compareThemes(profiles) {
  const you = profiles.find((row) => row.own) || null;
  const rivals = profiles.filter((row) => !row.own && row.reviews >= MIN_REVIEWS);
  /** @param {string} key @param {"praise" | "complaints"} field */
  const average = (key, field) =>
    rivals.length
      ? Math.round((rivals.reduce((sum, row) => sum + row.themes[key][field], 0) / rivals.length) * 10) / 10
      : null;
  /** @type {ThemeRow[]} */
  const rows = Object.entries(REVIEW_THEMES).map(([key, label]) => ({
    theme: key,
    label,
    you: you ? { ...you.themes[key] } : null,
    rivals: { praise: average(key, "praise"), complaints: average(key, "complaints") }
  }));
  return { you, rivals, rows };
}

/** @param {ThemeComparisonLike | null | undefined} result */
export function reviewThemeFindings(result) {
  const you = result?.you;
  if (!you || you.reviews < MIN_REVIEWS) return [];
  const findings = [];
  const rivalCount = result.rivals?.length || 0;
  for (const row of result.rows || []) {
    const mine = row.you;
    if (!mine) continue;
    const complaints = Math.round((mine.complaints * you.reviews) / 100);
    if (
      complaints >= MIN_MENTIONS &&
      mine.complaints >= 8 &&
      (row.rivals.complaints === null || mine.complaints >= row.rivals.complaints * 2)
    ) {
      findings.push({
        type: "issue",
        severity: "warning",
        title:
          row.rivals.complaints === null
            ? `Reviewers often complain about ${row.label.toLowerCase()}`
            : `Reviewers complain about ${row.label.toLowerCase()} more than at nearby rivals`,
        why: "What reviewers repeat is what the next customer reads first, and Google's answers about your business draw on review text. A complaint that comes up again and again costs you calls and clicks.",
        evidence: `${row.label}: ${mine.complaints}% of your last ${you.reviews} ${forCount(you.reviews, "review complains", "reviews complain")}${
          row.rivals.complaints === null
            ? ""
            : `, against ${row.rivals.complaints}% on average for ${rivalCount} map-pack ${rivalCount === 1 ? "rival" : "rivals"}`
        }.${mine.complaintQuote ? ` For example: "${mine.complaintQuote}"` : ""}`,
        fix: "Fix the cause in the business first, then reply to each of these reviews saying what changed. Keep asking every customer for an honest review, and never suggest what they should write.",
        acceptance: "The share of reviews that complain about this falls on the next run.",
        source: "https://support.google.com/business/answer/3474122",
        workType: "listing",
        effort: "ongoing"
      });
    }
  }
  return findings.slice(0, 3);
}

export const REVIEW_THEMES_REPORT_DAYS = 45;

/** @param {ThemeComparisonLike | null | undefined} result @param {number} [now] */
export function reportReviewThemes(result, now = Date.now()) {
  if (!result?.you || result.you.reviews < MIN_REVIEWS) return null;
  const checked = Date.parse(result.checkedAt || "");
  if (!Number.isFinite(checked) || now - checked > REVIEW_THEMES_REPORT_DAYS * 86_400_000) return null;
  const rows = (result.rows || [])
    .filter(
      /** @type {(row: ThemeRow) => row is ThemeRow & { you: ThemeStats }} */ (
        (row) => Boolean(row.you && row.you.mentions > 0)
      )
    )
    .sort((a, b) => b.you.mentions - a.you.mentions)
    .slice(0, 6);
  if (!rows.length) return null;
  return { checkedAt: result.checkedAt, reviews: result.you.reviews, rivals: (result.rivals || []).length, rows };
}

/** @param {{ rows?: (ThemeRow & { you: ThemeStats })[], reviews: number } | null | undefined} themes a report's review themes */
export function reviewThemesHeadline(themes) {
  const rows = themes?.rows || [];
  /** @param {"complaints" | "praise"} field */
  const top = (field) =>
    rows
      .filter((row) => row.you[field] > 0)
      .sort((a, b) => b.you[field] - a.you[field] || b.you.mentions - a.you.mentions)[0] || null;
  const complaint = top("complaints");
  if (
    complaint &&
    themes &&
    complaint.you.complaints >= 5 &&
    complaint.you.complaints * themes.reviews >= MIN_MENTIONS * 100
  )
    return { kind: "complaint", theme: complaint.theme, share: complaint.you.complaints };
  const praise = top("praise");
  return praise ? { kind: "praise", theme: praise.theme, share: praise.you.praise } : null;
}

/** @param {unknown} value */
const fraction = (value) => (value === null || value === undefined ? null : Number(value) / 100);

/** @param {{ site?: string, checkedAt?: string, result?: ThemeComparisonLike | null }} [input] */
export function reviewThemeRows({ site = "", checkedAt = "", result = null } = {}) {
  const you = result?.you;
  if (!you) return [];
  return (result.rows || [])
    .filter(/** @type {(item: ThemeRow) => item is ThemeRow & { you: ThemeStats }} */ ((item) => Boolean(item.you)))
    .map((item) => ({
      checked_at: String(checkedAt),
      site: String(site || "").replace(/^www\./, ""),
      theme: String(item.label || item.theme || ""),
      reviews: you.reviews,
      mentions: item.you.mentions,
      praise: fraction(item.you.praise),
      complaints: fraction(item.you.complaints),
      rivals_praise: fraction(item.rivals?.praise),
      rivals_complaints: fraction(item.rivals?.complaints)
    }));
}
