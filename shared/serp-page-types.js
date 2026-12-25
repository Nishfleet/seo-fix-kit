import { registrableDomain } from "./link-graph.js";
import { urlKey } from "./serp-insights.js";

/** @typedef {"home" | "product" | "category" | "guide" | "tool" | "forum" | "video" | "directory" | "other"} PageType */

/** @type {Readonly<Record<PageType, { one: string, many: string }>>} */
export const PAGE_TYPE_LABELS = Object.freeze({
  home: { one: "home page", many: "home pages" },
  product: { one: "product page", many: "product pages" },
  category: { one: "category page", many: "category pages" },
  guide: { one: "blog post or guide", many: "blog posts or guides" },
  tool: { one: "tool", many: "tools" },
  forum: { one: "forum thread", many: "forum threads" },
  video: { one: "video", many: "videos" },
  directory: { one: "directory listing", many: "directory listings" },
  other: { one: "general page", many: "other pages" }
});

const VIDEO_SITES = new Set(["youtube.com", "youtu.be", "vimeo.com", "tiktok.com", "dailymotion.com", "twitch.tv"]);
const FORUM_SITES = new Set([
  "reddit.com",
  "quora.com",
  "stackoverflow.com",
  "stackexchange.com",
  "superuser.com",
  "serverfault.com",
  "askubuntu.com"
]);
const DIRECTORY_SITES = new Set([
  "yelp.com",
  "yellowpages.com",
  "yell.com",
  "bbb.org",
  "angi.com",
  "angieslist.com",
  "houzz.com",
  "thumbtack.com",
  "trustpilot.com",
  "g2.com",
  "capterra.com",
  "clutch.co",
  "getapp.com",
  "softwareadvice.com",
  "crunchbase.com",
  "justdial.com",
  "sulekha.com",
  "indiamart.com",
  "tripadvisor.com",
  "zomato.com",
  "foursquare.com",
  "manta.com",
  "producthunt.com"
]);
const REFERENCE_SITES = new Set(["wikipedia.org", "britannica.com", "investopedia.com", "merriam-webster.com"]);

const LOCALE_ROOT = /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/?)?(?:index\.(?:html?|php))?$/i;
const VIDEO_PATH = /\/(?:watch|videos?|shorts|embed)(?:\/|$|\?)/i;
const FORUM_PATH = /\/(?:forums?|community|communities|threads?|discussions?|topics?|t|questions|boards?)\//i;
const FORUM_TITLE = /\b(?:forum|thread|discussion|community)\b|\br\/\w+/i;
const DIRECTORY_PATH = /\/(?:directory|listings?|biz|companies|vendors|suppliers|near-me)(?:\/|$)/i;
const DIRECTORY_TITLE = /\b(?:near me|reviews? (?:of|for) the best|directory)\b/i;
const TOOL_PATH =
  /\/(?:tools?|calculators?|generators?|checkers?|converters?|apps?)(?:\/|$)|-(?:calculator|generator|checker|converter|tool)(?:\/|$|\.)/i;
const TOOL_TITLE = /\b(?:calculator|generator|checker|converter|free (?:online )?tool|online tool|estimator)\b/i;
const PRODUCT_PATH = /\/(?:products?|p|dp|gp\/product|item|itm|buy|sku)\/[^/]+/i;
const PRODUCT_TITLE = /\b(?:buy|add to cart|in stock|free shipping|price:|order now)\b/i;
const CATEGORY_PATH =
  /\/(?:collections?|categor(?:y|ies)|c|shop|department|browse|catalog|range)(?:\/|$)|\/s\?|[?&](?:k|q|category)=/i;
const CATEGORY_TITLE = /\b(?:shop (?:all|our|the)|collection|best sellers|for sale|online shopping)\b/i;
const GUIDE_PATH =
  /\/(?:blog|blogs|guides?|articles?|news|learn|how-to|howto|resources?|posts?|insights|academy|knowledge|wiki|tips|magazine|stories|journal)(?:\/|$)|\/20\d\d\/\d\d\/|\/[a-z0-9]+(?:-[a-z0-9]+){4,}\/?$/i;
const GUIDE_TITLE =
  /^(?:how|what|why|when|which|where|who|is|are|can|do|does|should)\b|\b(?:guide|tutorial|tips|ideas|explained|vs\.?|versus|review|ways to|step[- ]by[- ]step|everything you need|beginner'?s?)\b|\b(?:best|top) \d+\b|\?/i;

/** @param {unknown} value */
function parsed(value) {
  try {
    return new URL(String(value || ""));
  } catch {
    return null;
  }
}

/** @description The kind of page a search result is, read from its address and title only, so it needs no extra fetch.
 * @param {{ url?: string, title?: string }} result
 * @returns {PageType}
 */
export function pageType(result) {
  const url = parsed(result?.url);
  if (!url) return "other";
  const site = registrableDomain(url.href);
  const path = `${url.pathname}${url.search}`;
  const title = String(result?.title || "");
  if (VIDEO_SITES.has(site) || VIDEO_PATH.test(path)) return "video";
  if (FORUM_SITES.has(site) || FORUM_PATH.test(path) || (FORUM_TITLE.test(title) && !GUIDE_PATH.test(path))) {
    return "forum";
  }
  if (DIRECTORY_SITES.has(site) || DIRECTORY_PATH.test(path) || DIRECTORY_TITLE.test(title)) return "directory";
  if (REFERENCE_SITES.has(site)) return "guide";
  if (LOCALE_ROOT.test(url.pathname) && !url.search) return "home";
  if (TOOL_PATH.test(path) || TOOL_TITLE.test(title)) return "tool";
  if (PRODUCT_PATH.test(path) || PRODUCT_TITLE.test(title)) return "product";
  if (CATEGORY_PATH.test(path) || CATEGORY_TITLE.test(title)) return "category";
  if (GUIDE_PATH.test(path) || GUIDE_TITLE.test(title)) return "guide";
  return "other";
}

/** @param {PageType} type
 * @param {number} count
 */
function counted(type, count) {
  const label = PAGE_TYPE_LABELS[type];
  return `${count} ${count === 1 ? label.one : label.many}`;
}

/** @description One line on what kind of page wins the keyword and how the site's own page compares.
 * @param {{ type: PageType, count: number }[]} counts sorted most first
 * @param {number} total
 * @param {PageType | null} own
 */
export function pageTypeTakeaway(counts, total, own) {
  if (!counts.length || !total) return "";
  const [lead] = counts;
  const mine = own
    ? `your page is ${/^[aeiou]/i.test(PAGE_TYPE_LABELS[own].one) ? "an" : "a"} ${PAGE_TYPE_LABELS[own].one}`
    : "";
  if (lead.count * 2 > total) {
    const head = `${lead.count} of ${total} are ${PAGE_TYPE_LABELS[lead.type].many}`;
    if (!own) return `${head}.`;
    if (own === lead.type) return `${head}, like yours.`;
    return `${head}; ${mine}.`;
  }
  const mix = counts
    .filter((row) => row.type !== "other")
    .slice(0, 3)
    .map((row) => counted(row.type, row.count))
    .join(", ");
  const head = `The top ${total} is mixed${mix ? `: ${mix}` : ""}`;
  return own ? `${head}; ${mine}.` : `${head}.`;
}

/** @typedef {object} TrackedKeyword
 * @property {string} keyword
 * @property {number} [position]
 * @property {string} [url]
 * @property {{ position?: number, url?: string, title?: string }[]} [top]
 */

/** @description What kind of page holds the top 10 for each tracked keyword, from the last rank check's own results.
 * @param {TrackedKeyword[]} keywords
 * @param {{ url?: string, finalUrl?: string, title?: string }[]} [pages] crawled pages, for the site's own titles
 */
export function serpPageTypes(keywords, pages = []) {
  const titles = new Map();
  for (const page of pages || []) {
    for (const url of [page?.url, page?.finalUrl]) {
      const key = urlKey(url);
      if (key && !titles.has(key)) titles.set(key, String(page?.title || ""));
    }
  }
  const rows = [];
  /** @type {Map<PageType, number>} */
  const overall = new Map();
  for (const row of keywords || []) {
    const top = (row.top || []).filter((hit) => hit?.url).slice(0, 10);
    if (!top.length) continue;
    /** @type {Map<PageType, number>} */
    const tally = new Map();
    const results = top.map((hit) => {
      const type = pageType({ url: hit.url, title: titles.get(urlKey(hit.url)) ?? hit.title });
      tally.set(type, (tally.get(type) || 0) + 1);
      overall.set(type, (overall.get(type) || 0) + 1);
      return { position: Number(hit.position) || 0, url: String(hit.url), type };
    });
    const counts = [...tally]
      .map(([type, count]) => ({ type, label: PAGE_TYPE_LABELS[type].many, count, text: counted(type, count) }))
      .sort((a, b) => b.count - a.count || (a.type === "other" ? 1 : b.type === "other" ? -1 : 0));
    const ranking = Number(row.position) > 0 && row.url ? String(row.url) : "";
    const ownTitle = ranking
      ? (titles.get(urlKey(ranking)) ?? top.find((hit) => urlKey(hit.url) === urlKey(ranking))?.title ?? "")
      : "";
    const own = ranking ? pageType({ url: ranking, title: ownTitle }) : null;
    const lead = counts[0];
    rows.push({
      keyword: String(row.keyword),
      position: Number(row.position) || 0,
      url: ranking,
      ownType: own,
      ownLabel: own ? PAGE_TYPE_LABELS[own].one : "",
      leadType: lead.type,
      leadShare: lead.count / top.length,
      mismatch: Boolean(own && lead.count * 2 > top.length && own !== lead.type),
      counts,
      results,
      takeaway: pageTypeTakeaway(counts, top.length, own)
    });
  }
  rows.sort(
    (a, b) => Number(b.mismatch) - Number(a.mismatch) || b.leadShare - a.leadShare || a.keyword.localeCompare(b.keyword)
  );
  return {
    keywords: rows.length,
    mismatches: rows.filter((row) => row.mismatch).length,
    overall: [...overall]
      .map(([type, count]) => ({ type, label: PAGE_TYPE_LABELS[type].many, count }))
      .sort((a, b) => b.count - a.count),
    rows
  };
}
