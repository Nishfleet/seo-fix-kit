import { forCount } from "./for-count.js";

export const ETSY_LISTING_LIMIT = 100;
export const ETSY_TAG_SLOTS = 13;
const TITLE_SOFT_MAX = 70;
const TITLE_WORDS_MAX = 15;
const FRONT_CHARS = 40;
const PENALTY = { critical: 25, warning: 10, notice: 4 };

/** @description An Etsy Open API listing; no field is guaranteed.
 * @typedef {{ listing_id?: unknown, title?: unknown, url?: unknown, tags?: unknown, images?: unknown, image_count?: unknown, videos?: unknown, description?: unknown }} EtsyListing
 */

/** @param {unknown} text */
const words = (text) =>
  String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/** @param {EtsyListing} [listing] @param {{ properties?: number | null }} [options] */
export function auditEtsyListing(listing = {}, { properties = null } = {}) {
  const title = String(listing.title || "").trim();
  const tags = (Array.isArray(listing.tags) ? listing.tags : []).map((tag) => String(tag).trim()).filter(Boolean);
  const photos = Array.isArray(listing.images) ? listing.images.length : Number(listing.image_count || 0);
  const videos = Array.isArray(listing.videos) ? listing.videos.length : 0;
  /** @type {{ severity: keyof typeof PENALTY, title: string, detail: string }[]} */
  const findings = [];
  /** @param {keyof typeof PENALTY} severity @param {string} heading @param {string} detail */
  const add = (severity, heading, detail) => findings.push({ severity, title: heading, detail });

  const titleWords = words(title);
  if (!title) add("critical", "Missing title", "Write a short title that says what the item is.");
  else if (title.length > TITLE_SOFT_MAX || titleWords.length > TITLE_WORDS_MAX)
    add(
      "warning",
      "Title is long",
      `${title.length} ${forCount(title.length, "character", "characters")}, ${titleWords.length} ${forCount(titleWords.length, "word", "words")}. Etsy recommends short, clear titles that say what the item is first; put extra keywords in tags and attributes.`
    );
  else if (title.length < 20) add("notice", "Title is very short", "Say what the item is plus one key detail.");
  if (title && tags.length) {
    const front = title.slice(0, FRONT_CHARS).toLowerCase();
    const frontLoaded = tags.some(
      (tag) => front.includes(tag.toLowerCase()) || words(tag).some((word) => word.length > 3 && front.includes(word))
    );
    if (!frontLoaded)
      add(
        "notice",
        "Key words aren’t at the start",
        `None of your tags appear in the first ${FRONT_CHARS} characters of the title, which is what shoppers see on mobile.`
      );
  }
  const titleCounts = new Map();
  for (const word of titleWords) if (word.length > 2) titleCounts.set(word, (titleCounts.get(word) || 0) + 1);
  const stuffed = [...titleCounts].filter(([, count]) => count > 2).map(([word]) => word);
  if (stuffed.length)
    add(
      "notice",
      "Repeated words in the title",
      `Repeated: ${stuffed.join(", ")}. Repetition doesn’t help Etsy search.`
    );

  if (tags.length < ETSY_TAG_SLOTS)
    add(
      "warning",
      `Uses ${tags.length} of ${ETSY_TAG_SLOTS} tags`,
      "Fill every tag slot with phrases shoppers search for."
    );
  const oneWord = tags.filter((tag) => !/\s/.test(tag));
  if (oneWord.length)
    add(
      "notice",
      "One-word tags",
      `${oneWord.slice(0, 6).join(", ")}. Multi-word phrases (up to 20 characters) match more searches.`
    );
  const seen = new Set();
  const duplicates = tags.filter((tag) => {
    const key = tag.toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  if (duplicates.length)
    add("notice", "Duplicate tags", `${[...new Set(duplicates)].join(", ")}. Use the slot for a different phrase.`);

  if (properties !== null && properties === 0)
    add(
      "warning",
      "No attributes filled in",
      "Attributes such as colour, material and occasion work like extra tags in Etsy search."
    );
  if (photos < 5)
    add(
      "warning",
      `Only ${photos} ${photos === 1 ? "photo" : "photos"}`,
      "Etsy recommends using every photo slot. Show scale, detail, colour and the item in use."
    );
  else if (photos < 10)
    add(
      "notice",
      `${photos} ${forCount(photos, "photo", "photos")}`,
      "Add more photos: Etsy lets you show up to 20, and more angles help shoppers decide."
    );
  if (!videos) add("notice", "No video", "A 5 to 15 second listing video plays in search results and on the listing.");
  if (String(listing.description || "").trim().length < 160)
    add(
      "notice",
      "Short description",
      "Open the description with what the item is and who it’s for, then list size, materials and care."
    );

  const score = Math.max(0, 100 - findings.reduce((total, finding) => total + PENALTY[finding.severity], 0));
  return {
    id: String(listing.listing_id || ""),
    title,
    url: String(listing.url || ""),
    tags: tags.length,
    photos,
    videos,
    score,
    findings
  };
}

/** @param {ReturnType<typeof auditEtsyListing>[]} [listings] */
export function summarizeEtsyAudit(listings = []) {
  const count = listings.length;
  return {
    listings: count,
    averageScore: count ? Math.round(listings.reduce((total, listing) => total + listing.score, 0) / count) : 0,
    missingTags: listings.filter((listing) => listing.tags < ETSY_TAG_SLOTS).length,
    fewPhotos: listings.filter((listing) => listing.photos < 5).length,
    noVideo: listings.filter((listing) => !listing.videos).length
  };
}
