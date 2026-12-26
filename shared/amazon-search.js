export const AMAZON_SEARCH_COST_USD = 0.004;
export const AMAZON_SEARCH_DEPTH = 100;
export const AMAZON_PAGE_ONE = 48;
export const AMAZON_SEARCH_CACHE_MS = 20 * 3_600_000;
export const AMAZON_SEARCH_WEEK_MS = 7 * 86_400_000;
export const AMAZON_SEARCH_KEYWORD_LIMITS = Object.freeze({
  fix_pack: 10,
  proof_monitoring: 25,
  agency_workspace: 100,
  founder: 100
});
export const AMAZON_SEARCH_ASIN_LIMIT = 200;
export const AMAZON_SEARCH_BRAND_LIMIT = 10;

export const DATAFORSEO_AMAZON_LANGUAGES = Object.freeze([
  "ar_SA",
  "ar_AE",
  "zh_CN",
  "zh_TW",
  "cs_CZ",
  "nl_NL",
  "en_AU",
  "en_CA",
  "en_IN",
  "en_AE",
  "en_GB",
  "en_US",
  "fr_CA",
  "fr_FR",
  "de_DE",
  "he_IL",
  "hi_IN",
  "it_IT",
  "ja_JP",
  "ko_KR",
  "pl_PL",
  "pt_BR",
  "es_MX",
  "es_ES",
  "es_US",
  "sv_SE",
  "tr_TR"
]);

export const AMAZON_SEARCH_MARKETS = Object.freeze({
  US: { location: 2840, language: "en_US", domain: "amazon.com" },
  CA: { location: 2124, language: "en_CA", domain: "amazon.ca" },
  MX: { location: 2484, language: "es_MX", domain: "amazon.com.mx" },
  UK: { location: 2826, language: "en_GB", domain: "amazon.co.uk" },
  DE: { location: 2276, language: "de_DE", domain: "amazon.de" },
  FR: { location: 2250, language: "fr_FR", domain: "amazon.fr" },
  IT: { location: 2380, language: "it_IT", domain: "amazon.it" },
  ES: { location: 2724, language: "es_ES", domain: "amazon.es" },
  IN: { location: 2356, language: "en_IN", domain: "amazon.in" },
  JP: { location: 2392, language: "ja_JP", domain: "amazon.co.jp" },
  AU: { location: 2036, language: "en_AU", domain: "amazon.com.au" }
});

const list = (/** @type {unknown} */ value) => (Array.isArray(value) ? value : []);
const words = (/** @type {unknown} */ text) =>
  String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1);

/** @typedef {keyof typeof AMAZON_SEARCH_MARKETS} MarketCode */

/** @param {unknown} code @returns {MarketCode} */
export const amazonMarket = (code) =>
  /** @type {MarketCode} */ (
    Object.hasOwn(AMAZON_SEARCH_MARKETS, String(code || "").toUpperCase()) ? String(code).toUpperCase() : "US"
  );

/** @param {unknown} values @param {number} [limit] */
export function cleanAmazonKeywords(values, limit = 100) {
  const seen = new Set();
  const out = [];
  for (const raw of list(values)) {
    const keyword = String(raw || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    const key = keyword.toLowerCase();
    if (keyword.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(keyword);
    if (out.length >= limit) break;
  }
  return out;
}

/** @param {unknown} values */
export function cleanAsins(values) {
  const seen = new Set();
  for (const raw of list(values)) {
    const asin = String(raw || "")
      .trim()
      .toUpperCase();
    if (/^[A-Z0-9]{10}$/.test(asin)) seen.add(asin);
    if (seen.size >= AMAZON_SEARCH_ASIN_LIMIT) break;
  }
  return [...seen];
}

/** @param {unknown} values */
export function cleanBrands(values) {
  const seen = new Map();
  for (const raw of list(values)) {
    const brand = String(raw || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (brand.length >= 2 && !seen.has(brand.toLowerCase())) seen.set(brand.toLowerCase(), brand);
    if (seen.size >= AMAZON_SEARCH_BRAND_LIMIT) break;
  }
  return [...seen.values()];
}

/** @param {unknown} keyword @param {unknown} marketplace */
export function amazonSearchTask(keyword, marketplace) {
  const market = AMAZON_SEARCH_MARKETS[amazonMarket(marketplace)];
  return {
    keyword: String(keyword || "").slice(0, 700),
    location_code: market.location,
    language_code: market.language,
    depth: AMAZON_SEARCH_DEPTH
  };
}

const brandText = (/** @type {any} */ value) => (typeof value === "string" ? value : value?.name || value?.brand || "");

/** @param {{ brand?: unknown, title?: unknown }} [item] @param {string[]} [knownBrands] */
export function amazonBrandOf(item = {}, knownBrands = []) {
  const stated = String(brandText(item.brand) || "").trim();
  if (stated) return stated;
  const title = String(item.title || "").trim();
  const lower = title.toLowerCase();
  const known = knownBrands.find((brand) => {
    const name = brand.toLowerCase();
    return lower === name || (lower.startsWith(name) && !/[\p{L}\p{N}]/u.test(lower[name.length] || ""));
  });
  if (known) return known;
  return title.split(/\s+/)[0]?.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || "";
}

/** @param {any} item a DataForSEO result item @param {string} type */
function itemRow(item, type) {
  const rating = item?.rating && typeof item.rating === "object" ? item.rating : null;
  return {
    position: Number(item?.rank_absolute) || 0,
    rank: Number(item?.rank_group) || 0,
    sponsored: type === "amazon_paid",
    asin: String(item?.data_asin || "").toUpperCase(),
    title: String(item?.title || "").slice(0, 300),
    url: String(item?.url || ""),
    brand: String(brandText(item?.brand) || ""),
    price: Number.isFinite(Number(item?.price_from)) && item?.price_from !== null ? Number(item.price_from) : null,
    currency: String(item?.currency || ""),
    rating: rating && Number.isFinite(Number(rating.value)) ? Number(rating.value) : null,
    reviews: rating && Number.isFinite(Number(rating.votes_count)) ? Number(rating.votes_count) : null,
    amazonChoice: Boolean(item?.is_amazon_choice),
    bestSeller: Boolean(item?.is_best_seller)
  };
}

/** @typedef {ReturnType<typeof itemRow>} AmazonItem */

/** @param {any} payload the DataForSEO response */
export function parseAmazonSearch(payload) {
  const result = payload?.tasks?.[0]?.result?.[0] || {};
  /** @type {AmazonItem[]} */
  const rows = [];
  for (const item of list(result.items)) {
    if (item?.type === "amazon_serp" || item?.type === "amazon_paid") {
      const row = itemRow(item, item.type);
      if (row.asin || row.title) rows.push(row);
    }
  }
  rows.sort((a, b) => a.position - b.position);
  return {
    checkUrl: String(result.check_url || ""),
    domain: String(result.se_domain || ""),
    resultsCount: Number(result.se_results_count) || null,
    items: rows
  };
}

/** @param {unknown} a @param {unknown} b */
function overlap(a, b) {
  const left = new Set(words(a));
  const right = new Set(words(b));
  if (left.size < 2 || right.size < 2) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

/** @param {{ items?: AmazonItem[] }} [parsed]
 * @param {{ asins?: unknown, brands?: unknown, titles?: unknown }} [targets] */
export function matchAmazonSearch(parsed = {}, targets = {}) {
  const asins = new Set(cleanAsins(targets.asins));
  const brands = cleanBrands(targets.brands);
  const ownBrands = new Set(brands.map((brand) => brand.toLowerCase()));
  const titles = list(targets.titles)
    .map((title) => String(title || ""))
    .filter((title) => words(title).length >= 3)
    .slice(0, 300);
  /** @type {(Pick<AmazonItem, "asin" | "title" | "position" | "rank" | "sponsored"> & { matchedBy: string })[]} */
  const ours = [];
  const brandSlots = new Map();
  /** @type {AmazonItem[]} */
  const items = list(parsed.items);
  let productIndex = 0;
  for (const item of items) {
    productIndex += 1;
    const brand = amazonBrandOf(item, brands);
    const matchedBy = asins.has(item.asin)
      ? "asin"
      : brand && ownBrands.has(brand.toLowerCase())
        ? "brand"
        : titles.some((title) => overlap(title, item.title) >= 0.8)
          ? "title"
          : "";
    if (matchedBy) {
      ours.push({
        asin: item.asin,
        title: item.title,
        position: item.position,
        rank: item.rank,
        sponsored: item.sponsored,
        matchedBy
      });
      continue;
    }
    if (productIndex > AMAZON_PAGE_ONE || !brand) continue;
    const key = brand.toLowerCase();
    const slot = brandSlots.get(key) || { brand, organic: 0, sponsored: 0, best: item.position };
    if (item.sponsored) slot.sponsored += 1;
    else slot.organic += 1;
    slot.best = Math.min(slot.best, item.position);
    brandSlots.set(key, slot);
  }
  const organic = ours.filter((row) => !row.sponsored);
  const sponsored = ours.filter((row) => row.sponsored);
  const pageOne = items.slice(0, AMAZON_PAGE_ONE);
  const onPageOne = ours.filter((row) => pageOne.some((item) => item.position === row.position));
  return {
    organicRank: organic.length ? Math.min(...organic.map((row) => row.rank || row.position)) : null,
    sponsoredRank: sponsored.length ? Math.min(...sponsored.map((row) => row.rank || row.position)) : null,
    bestPosition: ours.length ? Math.min(...ours.map((row) => row.position)) : null,
    pageOne: {
      organic: onPageOne.filter((row) => !row.sponsored).length,
      sponsored: onPageOne.filter((row) => row.sponsored).length
    },
    ours: ours.slice(0, 20),
    rivals: [...brandSlots.values()]
      .sort((a, b) => b.organic + b.sponsored - (a.organic + a.sponsored) || a.best - b.best)
      .slice(0, 10),
    top: items.slice(0, 10).map((item) => ({
      position: item.position,
      sponsored: item.sponsored,
      asin: item.asin,
      title: item.title,
      brand: amazonBrandOf(item, brands),
      price: item.price,
      currency: item.currency,
      rating: item.rating,
      reviews: item.reviews,
      amazonChoice: item.amazonChoice,
      bestSeller: item.bestSeller
    })),
    checked: items.length
  };
}

/** @param {{ organicRank?: number | null } | null | undefined} latest
 * @param {{ organicRank?: number | null } | null | undefined} previous */
export function amazonRankChange(latest, previous) {
  if (!previous) return null;
  const now = latest?.organicRank ?? null;
  const before = previous?.organicRank ?? null;
  if (now === null && before === null) return 0;
  if (now === null) return -(AMAZON_SEARCH_DEPTH + 1 - /** @type {number} */ (before));
  if (before === null) return AMAZON_SEARCH_DEPTH + 1 - now;
  return before - now;
}

/** @param {{ latest?: { organicRank: number | null, sponsoredRank: number | null } | null }[]} [rows] */
export function amazonSearchSummary(rows = []) {
  const checked = /** @type {{ latest: { organicRank: number | null, sponsoredRank: number | null } }[]} */ (
    rows.filter((row) => row.latest)
  );
  return {
    keywords: rows.length,
    checked: checked.length,
    organicTop10: checked.filter((row) => row.latest.organicRank !== null && row.latest.organicRank <= 10).length,
    sponsoredOnly: checked.filter((row) => row.latest.organicRank === null && row.latest.sponsoredRank !== null).length,
    missing: checked.filter((row) => row.latest.organicRank === null && row.latest.sponsoredRank === null).length
  };
}
