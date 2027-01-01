import { isAssetUrl } from "./backlinks.js";
import { registrableDomain } from "./link-graph.js";
import { csv } from "./text.js";
import { forCount } from "./for-count.js";

/** @typedef {{ label: string, weight: number, plural: string }} PageTypeInfo */
/** @typedef {{ url: string, title?: string, topKeyword?: string, traffic?: number | null, value?: number | null, refDomains?: number | null, keywords?: number | null, topKeywordVolume?: number | null, position?: number | null, lastmod?: string }} CompetitorCsvPage */
/** @typedef {ReturnType<typeof competitorPages>[number]} CompetitorPage */
/** @typedef {{ url: string, type: string, section: string, traffic?: number | null, refDomains?: number | null, lastmod?: string }} PatternPage */
/** @typedef {ReturnType<typeof detectPatterns>[number]} ContentPattern */
/** @typedef {ReturnType<typeof ownIndex>} OwnIndex */
/** @typedef {{ topic: string, tokens: string[], targetKeyword: string, title: string, type: string, section: string, status: string, ownUrl: string, competitors: string[], competitorBrand: string, references: string[], traffic: number | null, volume: number | null, refDomains: number | null, programmatic: boolean, estimated: boolean, score: number }} TopicGap */
/** @typedef {ReturnType<typeof buildCompetitorPlaybook>} CompetitorPlaybook */
/** @typedef {Extract<CompetitorPlaybook, { status: "ready" }>} ReadyPlaybook */
/** @typedef {ReadyPlaybook["calendar"][number]} CalendarItem */

export const PLAYBOOK_MAX_PAGES = 5000;
export const PLAYBOOK_MAX_CSV_ROWS = 20000;
export const PLAYBOOK_MAX_CSV_BYTES = 8_000_000;
export const PLAYBOOK_GAPS_KEPT = 120;
export const PLAYBOOK_DEFAULT_PER_WEEK = 3;
export const PLAYBOOK_DEFAULT_WEEKS = 12;
const PATTERN_MIN_PAGES = 8;
const PROGRAMMATIC_MIN_PAGES = 25;

/** @type {Readonly<Record<string, PageTypeInfo>>} */
export const PAGE_TYPES = Object.freeze({
  glossary: { label: "Glossary", weight: 3, plural: "glossary pages" },
  alternatives: { label: "Alternatives", weight: 5, plural: "alternatives pages" },
  comparison: { label: "Comparison", weight: 5, plural: "comparison pages" },
  integration: { label: "Integration", weight: 3, plural: "integration pages" },
  template: { label: "Template", weight: 4, plural: "template pages" },
  tool: { label: "Free tool", weight: 4, plural: "free tools" },
  location: { label: "Location", weight: 2, plural: "location pages" },
  "use-case": { label: "Use case", weight: 3, plural: "use-case pages" },
  guide: { label: "Guide", weight: 3, plural: "guides" },
  blog: { label: "Blog", weight: 2, plural: "blog posts" },
  docs: { label: "Docs", weight: 1, plural: "docs pages" },
  "customer-story": { label: "Customer story", weight: 1, plural: "customer stories" },
  product: { label: "Product", weight: 2, plural: "product and pricing pages" },
  page: { label: "Page", weight: 1, plural: "pages" },
  utility: { label: "Utility", weight: 0, plural: "utility pages" }
});

/** @type {Array<[string, RegExp, RegExp | null]>} */
const TYPE_RULES = [
  [
    "utility",
    /^\/(?:login|log-in|signin|sign-in|signup|sign-up|register|account|cart|checkout|search|legal|privacy|terms|tos|cookies?|gdpr|careers?|jobs|press|contact|about|team|status|sitemap|tag|tags|author|authors|category|categories|page)(?:\/|$)/,
    null
  ],
  ["alternatives", /(?:^|[/-])alternatives?(?:[/-]|$)/, /\balternatives?\b/],
  ["comparison", /(?:^|[/-])(?:vs|versus|compare|comparisons?)(?:[/-]|$)/, /\s(?:vs\.?|versus)\s/],
  [
    "glossary",
    /(?:^|\/)(?:glossary|dictionary|definitions?|terms|wiki|what-is|what-are|encyclopedia|lexicon|explained)(?:[/-]|$)/,
    /^(?:what\s+(?:is|are)\b|.*\b(?:meaning|definition)\b)/
  ],
  [
    "integration",
    /(?:^|\/)(?:integrations?|apps|connectors?|plugins?|marketplace|extensions?|addons?)(?:\/|$)/,
    /\bintegrations?\b/
  ],
  [
    "template",
    /(?:^|\/)(?:templates?|examples?|samples?|starters?|boilerplates?|starter-kits?)(?:\/|$)/,
    /\btemplates?\b/
  ],
  [
    "tool",
    /(?:^|\/)(?:tools?|free-tools?|calculators?|generators?|checkers?|converters?|validators?)(?:\/|$)/,
    /\b(?:calculator|generator|checker|converter|validator)\b/
  ],
  ["location", /(?:^|\/)(?:locations?|cities|city|near-me|areas?|regions?)(?:\/|$)/, /\bnear me\b/],
  ["use-case", /(?:^|\/)(?:use-cases?|solutions?|industries|industry|for|teams?)(?:\/|$)/, null],
  ["customer-story", /(?:^|\/)(?:customers?|case-stud(?:y|ies)|stories|testimonials|showcase)(?:\/|$)/, null],
  [
    "docs",
    /(?:^|\/)(?:docs|documentation|reference|api|developers?|manual|help|support|kb|knowledge-base|changelog)(?:\/|$)/,
    null
  ],
  [
    "guide",
    /(?:^|\/)(?:guides?|tutorials?|how-to|learn|academy|courses?|resources?|playbooks?)(?:\/|$)/,
    /^how\s+to\b/
  ],
  ["blog", /(?:^|\/)(?:blog|news|articles?|posts?|insights|journal|updates|magazine)(?:\/|$)/, null],
  ["product", /^\/(?:pricing|plans|features?|product|products|platform|enterprise)(?:\/|$)/, null]
];

const LOCALE = /^(?:[a-z]{2}(?:[-_][a-z]{2})?)$/i;

const STOPWORDS = new Set(
  (
    "a an the and or of to in on for with by at from as is are was be it its this that these those what which who how why " +
    "when where your you our we my do does can will vs versus best top free guide complete ultimate explained definition " +
    "meaning examples example introduction intro overview new using use"
  ).split(" ")
);

/** @type {Record<string, string[]>} */
const FIELD_ALIASES = {
  url: ["url", "page", "address", "pageurl", "toppage", "landingpage", "pages"],
  traffic: [
    "currenttraffic",
    "traffic",
    "organictraffic",
    "sumtraffic",
    "estimatedtraffic",
    "trafficcurrent",
    "monthlytraffic",
    "clicks"
  ],
  trafficShare: ["trafficpct", "currenttrafficpct", "trafficshare"],
  value: ["currenttrafficvalue", "trafficvalue", "value", "trafficcost", "trafficcostusd"],
  refDomains: ["refdomains", "referringdomains", "currentreferringdomains", "rd", "refdomain"],
  keywords: ["keywords", "currentkeywords", "organickeywords", "numberofkeywords", "currentofkeywords", "ofkeywords"],
  topKeyword: ["topkeyword", "currenttopkeyword", "keyword", "mainkeyword"],
  topKeywordVolume: ["topkeywordvolume", "currenttopkeywordvolume", "volume", "searchvolume"],
  position: ["topkeywordposition", "currenttopkeywordposition", "position", "currentposition"],
  title: ["title", "serptitle", "pagetitle", "toppagetitle", "topkeywordserptitle", "currenttitle"]
};

/** @param {unknown} value */
const normalizeHeader = (value) =>
  String(value || "")
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/%/g, "pct")
    .replace(/[^a-z0-9]+/g, "");

/** @param {Uint8Array | ArrayBuffer | ArrayLike<number> | null | undefined} bytes the uploaded CSV file */
export function decodeCsvBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder("utf-16le").decode(view.subarray(2));
  if (view[0] === 0xfe && view[1] === 0xff) return new TextDecoder("utf-16be").decode(view.subarray(2));
  if (view.length > 3 && view[1] === 0 && view[3] === 0 && view[0] !== 0)
    return new TextDecoder("utf-16le").decode(view);
  return new TextDecoder("utf-8").decode(view).replace(/^\uFEFF/, "");
}

/** @param {string} headerLine */
function delimiterOf(headerLine) {
  const counts = ["\t", ",", ";"].map((char) => ({ char, count: headerLine.split(char).length - 1 }));
  counts.sort((a, b) => b.count - a.count);
  return counts[0].count > 0 ? counts[0].char : ",";
}

/** @param {unknown} text
 * @param {number} [limit] */
export function parseDelimited(text, limit = PLAYBOOK_MAX_CSV_ROWS + 1) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = delimiterOf(firstLine);
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length && rows.length < limit; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (rows.length < limit) {
    row.push(cell.trim());
    if (row.some((value) => value !== "")) rows.push(row);
  }
  return rows;
}

/** @param {unknown} value */
export function parseMetric(value) {
  const text = String(value ?? "")
    .trim()
    .replace(/[$€£\s]/g, "");
  if (!text || text === "-" || text === "—") return null;
  const match = text.replace(/,(?=\d{3}(?:\D|$))/g, "").match(/^(-?\d+(?:[.,]\d+)?)(k|m|b)?%?$/i);
  if (!match) return null;
  const scale =
    /** @type {Record<string, number>} */ ({ k: 1e3, m: 1e6, b: 1e9 })[String(match[2] || "").toLowerCase()] || 1;
  const number = Number(match[1].replace(",", ".")) * scale;
  return Number.isFinite(number) ? number : null;
}

/** @param {string[]} header */
function columnMap(header) {
  const normalized = header.map(normalizeHeader);
  /** @type {Record<string, number>} */
  const map = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    for (const alias of aliases) {
      const index = normalized.indexOf(alias);
      if (index !== -1 && !Object.values(map).includes(index)) {
        map[field] = index;
        break;
      }
    }
  }
  if (map.url === undefined) {
    const index = normalized.findIndex((name) => name.includes("url"));
    if (index !== -1) map.url = index;
  }
  if (map.title === undefined) {
    const index = normalized.findIndex((name) => name.includes("title"));
    if (index !== -1) map.title = index;
  }
  if (map.traffic === undefined) {
    const index = normalized.findIndex(
      (name, position) =>
        name.includes("traffic") &&
        !/(pct|value|cost|change|previous|share)/.test(name) &&
        !Object.values(map).includes(position)
    );
    if (index !== -1) map.traffic = index;
  }
  return map;
}

/** @param {unknown} value */
function cleanPageUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    url.hash = "";
    return url.href.length <= 600 ? url.href : "";
  } catch {
    return "";
  }
}

/** @param {unknown} text the Top Pages export */
export function parseTopPagesCsv(text) {
  const rows = parseDelimited(text);
  if (rows.length < 2) return { ok: false, error: "That file has no rows. Export Top Pages as CSV and try again." };
  const map = columnMap(rows[0]);
  if (map.url === undefined) {
    return {
      ok: false,
      error: "No URL column was found. Export Top Pages from Ahrefs or Semrush with the URL column."
    };
  }
  const pages = [];
  const seen = new Set();
  let assetRows = 0;
  for (const cells of rows.slice(1, PLAYBOOK_MAX_CSV_ROWS + 1)) {
    const url = cleanPageUrl(cells[map.url]);
    if (!url || seen.has(url)) continue;
    if (isAssetUrl(url)) {
      assetRows += 1;
      continue;
    }
    seen.add(url);
    /** @param {string} field */
    const pick = (field) => (map[field] === undefined ? null : parseMetric(cells[map[field]]));
    /** @param {string} field
     * @param {number} max */
    const text = (field, max) => (map[field] === undefined ? "" : String(cells[map[field]] || "").slice(0, max));
    pages.push({
      url,
      title: text("title", 200),
      topKeyword: text("topKeyword", 120).toLowerCase(),
      traffic: pick("traffic"),
      value: pick("value"),
      refDomains: pick("refDomains"),
      keywords: pick("keywords"),
      topKeywordVolume: pick("topKeywordVolume"),
      position: pick("position")
    });
  }
  if (!pages.length) return { ok: false, error: "No rows had a valid page URL." };
  const domain = dominantDomain(pages.map((page) => page.url));
  const own = pages.filter((page) => registrableDomain(page.url) === domain);
  const source = map.traffic === undefined ? "csv" : /semrush/i.test(rows[0].join(" ")) ? "semrush" : "csv";
  return {
    ok: true,
    domain,
    pages: own.slice(0, PLAYBOOK_MAX_PAGES),
    hasTraffic: map.traffic !== undefined,
    hasRefDomains: map.refDomains !== undefined,
    assetRows,
    otherDomainRows: pages.length - own.length,
    source
  };
}

/** @param {string[]} urls */
function dominantDomain(urls) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const url of urls) {
    const domain = registrableDomain(url);
    if (domain) counts.set(domain, (counts.get(domain) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "";
}

/** @param {string} url */
function pathOf(url) {
  try {
    return decodeURIComponent(new URL(url).pathname).toLowerCase();
  } catch {
    return "";
  }
}

/** @param {string} path */
function contentSegments(path) {
  const segments = path.split("/").filter(Boolean);
  if (segments.length > 1 && LOCALE.test(segments[0])) segments.shift();
  return segments;
}

/** @param {string} url
 * @param {string} [title] */
export function classifyPage(url, title = "") {
  const segments = contentSegments(pathOf(url));
  if (!segments.length) return "product";
  const path = `/${segments.join("/")}`;
  const heading = String(title || "").toLowerCase();
  for (const [type, pathRule, titleRule] of TYPE_RULES) {
    if (pathRule.test(path)) return type;
    if (titleRule && heading && titleRule.test(heading)) return type;
  }
  return "page";
}

/** @param {string} url */
export function sectionOf(url) {
  const segments = contentSegments(pathOf(url));
  if (segments.length < 2) return "/";
  return `/${segments[0]}/`;
}

/** @param {string} token */
function stem(token) {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

/** @param {unknown} text
 * @param {string[]} [brands] */
export function topicTokens(text, brands = []) {
  const skip = new Set(brands.filter(Boolean));
  const tokens = String(text || "")
    .toLowerCase()
    .replace(/\.(?:html?|php|aspx?)$/, "")
    .replace(/(\w)\.(js|ts|io|ai|net)\b/g, "$1$2")
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !/^\d+$/.test(token) && !STOPWORDS.has(token) && !skip.has(token))
    .map(stem);
  return [...new Set(tokens)].slice(0, 8);
}

/** @param {unknown} title */
function titleTopic(title) {
  return String(title || "")
    .split(/\s[|–—-]\s|\s·\s/)[0]
    .replace(/[?!:].*$/, "")
    .trim();
}

/** @param {string} url */
function slugTopic(url) {
  const segments = contentSegments(pathOf(url));
  return (segments.at(-1) || "").replace(/[-_+]+/g, " ");
}

/** @param {string} domain */
function brandOf(domain) {
  return String(domain || "").split(".")[0] || "";
}

/** @param {{ url: string, title?: string, topKeyword?: string }} page
 * @param {string[]} brands */
function pageTopic(page, brands) {
  for (const candidate of [page.topKeyword, titleTopic(page.title), slugTopic(page.url)]) {
    const tokens = topicTokens(candidate, brands);
    if (tokens.length) return { text: String(candidate).trim(), tokens };
  }
  return { text: "", tokens: [] };
}

/** @param {number} part
 * @param {number} whole */
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** @param {unknown} value */
function monthOf(value) {
  const date = Date.parse(String(value || ""));
  return Number.isFinite(date) ? new Date(date).toISOString().slice(0, 7) : "";
}

/** @param {PatternPage[]} pages
 * @param {{ now?: number }} [options] */
export function detectPatterns(pages, { now = Date.now() } = {}) {
  const content = pages.filter((page) => page.type !== "utility");
  const totalTraffic = content.reduce((sum, page) => sum + (page.traffic || 0), 0);
  /** @type {Map<string, PatternPage[]>} */
  const groups = new Map();
  for (const page of content) {
    const key = page.section === "/" ? `type:${page.type}` : page.section;
    if (!groups.has(key)) groups.set(key, []);
    /** @type {PatternPage[]} */ (groups.get(key)).push(page);
  }
  const recentFrom = new Date(now - 365 * 86_400_000).toISOString().slice(0, 7);
  const patterns = [];
  for (const [key, list] of groups) {
    const traffic = list.reduce((sum, page) => sum + (page.traffic || 0), 0);
    if (list.length < PATTERN_MIN_PAGES && pct(traffic, totalTraffic) < 10) continue;
    /** @type {Map<string, number>} */
    const typeCounts = new Map();
    for (const page of list) typeCounts.set(page.type, (typeCounts.get(page.type) || 0) + 1);
    const type = [...typeCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    const linked = list.filter((page) => page.refDomains !== null && page.refDomains !== undefined);
    const zeroLinks = linked.filter((page) => Number(page.refDomains) === 0).length;
    /** @type {Record<string, number>} */
    const months = {};
    for (const page of list) {
      const month = monthOf(page.lastmod);
      if (month && month >= recentFrom) months[month] = (months[month] || 0) + 1;
    }
    patterns.push({
      key,
      section: key.startsWith("type:") ? "" : key,
      type,
      label: key.startsWith("type:") ? PAGE_TYPES[type].label : `${key} (${PAGE_TYPES[type].label})`,
      pages: list.length,
      pageShare: pct(list.length, content.length),
      traffic: totalTraffic ? Math.round(traffic) : null,
      trafficShare: totalTraffic ? pct(traffic, totalTraffic) : null,
      zeroLinkShare: linked.length ? pct(zeroLinks, linked.length) : null,
      programmatic: list.length >= PROGRAMMATIC_MIN_PAGES && type !== "blog" && type !== "docs",
      publishedLast12Months: Object.values(months).reduce((sum, count) => sum + count, 0),
      monthly: Object.entries(months)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, count]) => ({ month, count })),
      examples: [...list]
        .sort((a, b) => (b.traffic || 0) - (a.traffic || 0) || a.url.localeCompare(b.url))
        .slice(0, 3)
        .map((page) => page.url)
    });
  }
  return patterns.sort(
    (a, b) => (b.trafficShare ?? 0) - (a.trafficShare ?? 0) || b.pages - a.pages || a.key.localeCompare(b.key)
  );
}

/** @param {string} domain
 * @param {ContentPattern} pattern
 * @param {Map<string, number>} ownTypeCounts
 * @param {boolean} hasTraffic */
function patternInsight(domain, pattern, ownTypeCounts, hasTraffic) {
  const kind =
    pattern.pages === 1
      ? "page"
      : pattern.type === "product" && !pattern.section
        ? "home, pricing and product pages"
        : PAGE_TYPES[pattern.type].plural;
  const where = pattern.section
    ? ` under ${pattern.section}`
    : pattern.pages <= 2
      ? ` (${pattern.examples.join(", ")})`
      : "";
  const lead =
    hasTraffic && pattern.trafficShare !== null
      ? `${pattern.trafficShare}% of ${domain}'s search traffic comes from ${pattern.pages} ${kind}${where}`
      : `${domain} has ${pattern.pages} ${kind}${where} (${pattern.pageShare}% of its pages)`;
  const links =
    pattern.zeroLinkShare !== null && pattern.zeroLinkShare >= 50
      ? `, and ${pattern.zeroLinkShare}% of them have no referring domains, so they rank without link building`
      : "";
  const mine = ownTypeCounts.get(pattern.type) || 0;
  const yours = ["page", "product"].includes(pattern.type) ? "" : mine ? ` You have ${mine}.` : ` You have none.`;
  return `${lead}${links}.${yours}`;
}

/** @param {{ pages: CompetitorCsvPage[] }} input
 * @param {string[]} brands */
function competitorPages(input, brands) {
  return input.pages
    .filter((page) => !isAssetUrl(page.url))
    .slice(0, PLAYBOOK_MAX_PAGES)
    .map((page) => {
      const type = classifyPage(page.url, page.title);
      return {
        url: page.url,
        title: page.title || "",
        topKeyword: page.topKeyword || "",
        traffic: page.traffic ?? null,
        value: page.value ?? null,
        refDomains: page.refDomains ?? null,
        topKeywordVolume: page.topKeywordVolume ?? null,
        lastmod: page.lastmod || "",
        type,
        section: sectionOf(page.url),
        topic: pageTopic(page, brands)
      };
    });
}

/** @param {string[] | null | undefined} ownUrls
 * @param {({ url?: string, title?: string } | null)[] | null | undefined} ownPages
 * @param {string[]} brands */
function ownIndex(ownUrls, ownPages, brands) {
  /** @type {{ url: string, type: string, section: string, tokens: Set<string> }[]} */
  const entries = [];
  /** @type {Map<string, string>} */
  const byUrl = new Map();
  for (const page of ownPages || []) if (page?.url) byUrl.set(page.url, page.title || "");
  for (const url of new Set([...(ownUrls || []), ...byUrl.keys()])) {
    const title = byUrl.get(url) || "";
    const tokens = new Set([...topicTokens(slugTopic(url), brands), ...topicTokens(titleTopic(title), brands)]);
    entries.push({ url, type: classifyPage(url, title), section: sectionOf(url), tokens });
  }
  /** @type {Map<string, number[]>} */
  const inverted = new Map();
  entries.forEach((entry, index) => {
    for (const token of entry.tokens) {
      if (!inverted.has(token)) inverted.set(token, []);
      /** @type {number[]} */ (inverted.get(token)).push(index);
    }
  });
  return { entries, inverted };
}

/** @param {string[]} tokens
 * @param {OwnIndex} index */
export function matchTopic(tokens, index) {
  if (!tokens.length) return { status: "covered", coverage: 1, url: "" };
  /** @type {Map<number, number>} */
  const hits = new Map();
  for (const token of tokens) for (const id of index.inverted.get(token) || []) hits.set(id, (hits.get(id) || 0) + 1);
  let best = { id: -1, count: 0 };
  for (const [id, count] of hits) {
    if (count > best.count || (count === best.count && id < best.id)) best = { id, count };
  }
  const coverage = best.count / tokens.length;
  const url = best.id === -1 ? "" : index.entries[best.id].url;
  if (coverage >= 0.8) return { status: "covered", coverage, url };
  if (coverage >= 0.5) return { status: "partial", coverage, url };
  return { status: "missing", coverage, url: "" };
}

/** @param {{ type: string }} page
 * @param {boolean} inPattern */
function estimatedScore(page, inPattern) {
  return PAGE_TYPES[page.type].weight * (inPattern ? 1.5 : 1);
}

/** @param {unknown} text */
function titleCase(text) {
  return String(text || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) =>
      word.length <= 3 && /^(of|and|or|vs|for|to|in|on|a|an|the)$/.test(word)
        ? word
        : word[0].toUpperCase() + word.slice(1)
    )
    .join(" ");
}

/** @param {TopicGap} gap
 * @param {string} ownBrand
 * @param {number} year */
function workingTitle(gap, ownBrand, year) {
  const topic = titleCase(gap.topic);
  const theirs = String(gap.title || "")
    .split(/\s[|–—]\s|\s·\s|\s-\s(?=[^-]*$)/)[0]
    .trim();
  if (theirs && theirs.length >= 8) {
    const rewritten = theirs.replace(new RegExp(`\\b${gap.competitorBrand}\\b`, "gi"), titleCase(ownBrand)).trim();
    if (rewritten) return rewritten;
  }
  switch (gap.type) {
    case "glossary":
      return `What is ${topic}? Definition and examples`;
    case "alternatives":
      return `Best ${topic} alternatives in ${year}`;
    case "comparison":
      return `${topic}: differences and which to choose`;
    case "integration":
      return `${titleCase(ownBrand)} + ${topic} integration`;
    case "template":
      return `Free ${topic} template`;
    case "tool":
      return `Free ${topic}`;
    case "guide":
      return `${topic}: a practical guide`;
    case "location":
      return `${titleCase(ownBrand)} in ${topic}`;
    default:
      return topic;
  }
}

/** @param {TopicGap} gap
 * @param {Map<string, string>} ownSections */
function suggestedPath(gap, ownSections) {
  const slug = gap.tokens.join("-").slice(0, 70) || "page";
  const section = ownSections.get(gap.type) || gap.section;
  return `${section === "/" ? "/" : section}${slug}`;
}

/** @param {TopicGap} gap
 * @param {boolean} hasTraffic */
function gapReason(gap, hasTraffic) {
  const who =
    gap.competitors.length > 1
      ? `${gap.competitors.length} competitors (${gap.competitors.join(", ")}) have this page`
      : `${gap.competitors[0]} has this page`;
  const traffic =
    hasTraffic && gap.traffic
      ? `; it brings them about ${Math.round(gap.traffic).toLocaleString("en-US")} ${forCount(Math.round(gap.traffic), "visit", "visits")} a month`
      : "";
  const links =
    gap.refDomains === 0
      ? " with no referring domains, so it needs content, not links"
      : gap.refDomains
        ? ` with ${gap.refDomains} referring ${forCount(gap.refDomains, "domain", "domains")}`
        : "";
  const pattern = gap.programmatic ? `. It is part of their ${PAGE_TYPES[gap.type].label.toLowerCase()} pattern` : "";
  const partial = gap.status === "partial" ? `. You touch this topic on ${gap.ownUrl} but do not target it` : "";
  return `${who}${traffic}${links}${pattern}${partial}.`;
}

/** @param {number} now */
function nextMonday(now) {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() + ((8 - day) % 7 || 7));
  return date;
}

/** @template G
 * @param {G[] | null | undefined} gaps
 * @param {{ perWeek?: number, weeks?: number, now?: number }} [options] */
export function scheduleCalendar(gaps, options = {}) {
  const perWeek = Math.min(Math.max(Math.round(Number(options.perWeek) || PLAYBOOK_DEFAULT_PER_WEEK), 1), 10);
  const weeks = Math.min(Math.max(Math.round(Number(options.weeks) || PLAYBOOK_DEFAULT_WEEKS), 1), 52);
  const start = nextMonday(Number(options.now ?? Date.now()));
  return (gaps || []).slice(0, perWeek * weeks).map((gap, index) => {
    const week = Math.floor(index / perWeek);
    const date = new Date(start.getTime() + week * 7 * 86_400_000);
    return { ...gap, week: week + 1, weekOf: date.toISOString().slice(0, 10) };
  });
}

/** @param {{ targetUrl?: string, ownUrls?: string[], ownPages?: Array<{ url: string, title?: string }>, competitors?: Array<{ domain: string, source?: string, truncated?: boolean, pages: CompetitorCsvPage[] }>, now?: number, perWeek?: number, weeks?: number }} [input] */
export function buildCompetitorPlaybook({
  targetUrl = "",
  ownUrls = [],
  ownPages = [],
  competitors = [],
  now = Date.now(),
  perWeek,
  weeks
} = {}) {
  const ownDomain = registrableDomain(targetUrl);
  const ready = competitors.filter((entry) => entry?.domain && entry.domain !== ownDomain && entry.pages?.length);
  if (!ownDomain || !ready.length)
    return { status: /** @type {const} */ ("skipped"), competitors: [], gaps: [], calendar: [] };
  const ownBrand = brandOf(ownDomain);
  const brands = [ownBrand, ...ready.map((entry) => brandOf(entry.domain))];
  const index = ownIndex(ownUrls, ownPages, brands);
  /** @type {Map<string, number>} */
  const ownTypeCounts = new Map();
  /** @type {Map<string, string>} */
  const ownSections = new Map();
  /** @type {Map<string, number>} */
  const sectionVotes = new Map();
  for (const entry of index.entries) {
    ownTypeCounts.set(entry.type, (ownTypeCounts.get(entry.type) || 0) + 1);
    if (entry.section === "/") continue;
    const key = `${entry.type} ${entry.section}`;
    sectionVotes.set(key, (sectionVotes.get(key) || 0) + 1);
  }
  for (const [key] of [...sectionVotes.entries()].sort((a, b) => a[1] - b[1] || b[0].localeCompare(a[0]))) {
    const [type, section] = key.split(" ");
    ownSections.set(type, section);
  }

  /** @type {Map<string, TopicGap>} */
  const topics = new Map();
  const summaries = [];
  for (const entry of ready) {
    const pages = competitorPages(entry, brands);
    const hasTraffic = pages.some((page) => page.traffic !== null);
    const patterns = detectPatterns(pages, { now });
    const patternSections = new Set(patterns.filter((pattern) => pattern.pages >= PATTERN_MIN_PAGES).map((p) => p.key));
    const content = pages.filter((page) => page.type !== "utility");
    const totalTraffic = content.reduce((sum, page) => sum + (page.traffic || 0), 0);
    let missing = 0;
    let covered = 0;
    for (const page of content) {
      if (!page.topic.tokens.length || page.type === "product") continue;
      const match = matchTopic(page.topic.tokens, index);
      if (match.status === "covered") {
        covered += 1;
        continue;
      }
      missing += 1;
      const key = [...page.topic.tokens].sort().join(" ");
      const inPattern = patternSections.has(page.section === "/" ? `type:${page.type}` : page.section);
      const score = hasTraffic ? Number(page.traffic || 0) : estimatedScore(page, inPattern);
      const existing = topics.get(key);
      if (existing) {
        if (!existing.competitors.includes(entry.domain)) existing.competitors.push(entry.domain);
        existing.references.push(page.url);
        existing.score += score * 0.5;
        if (hasTraffic) existing.traffic = Math.max(existing.traffic || 0, page.traffic || 0);
        continue;
      }
      topics.set(key, {
        topic: page.topic.text.toLowerCase().replace(/\s+/g, " ").slice(0, 120),
        tokens: page.topic.tokens,
        targetKeyword: page.topKeyword || page.topic.tokens.join(" "),
        title: page.title,
        type: page.type,
        section: page.section,
        status: match.status,
        ownUrl: match.url,
        competitors: [entry.domain],
        competitorBrand: brandOf(entry.domain),
        references: [page.url],
        traffic: hasTraffic ? Number(page.traffic || 0) : null,
        volume: page.topKeywordVolume,
        refDomains: page.refDomains,
        programmatic: inPattern,
        estimated: !hasTraffic,
        score
      });
    }
    const topPages = [...content]
      .sort((a, b) => (b.traffic || 0) - (a.traffic || 0) || a.url.localeCompare(b.url))
      .slice(0, hasTraffic ? 25 : 0)
      .map((page) => ({
        url: page.url,
        title: page.title,
        type: page.type,
        traffic: page.traffic,
        trafficShare: pct(page.traffic || 0, totalTraffic),
        refDomains: page.refDomains,
        topKeyword: page.topKeyword
      }));
    const topTwo = topPages.slice(0, 2).reduce((sum, page) => sum + page.trafficShare, 0);
    const insights = patterns
      .filter((pattern) => pattern.type !== "utility" && (pattern.programmatic || (pattern.trafficShare ?? 0) >= 10))
      .slice(0, 4)
      .map((pattern) => patternInsight(entry.domain, pattern, ownTypeCounts, hasTraffic));
    if (hasTraffic && topPages.length >= 2 && topTwo >= 25) {
      insights.unshift(
        `${Math.round(topTwo)}% of ${entry.domain}'s search traffic lands on just 2 pages: ${topPages[0].url} and ${topPages[1].url}.`
      );
    }
    summaries.push({
      domain: entry.domain,
      source: entry.source || "sitemap",
      pagesAnalysed: pages.length,
      contentPages: content.length,
      truncated: Boolean(entry.truncated),
      totalTraffic: hasTraffic ? Math.round(totalTraffic) : null,
      hasTraffic,
      covered,
      missing,
      patterns: patterns.slice(0, 12),
      topPages,
      insights
    });
  }

  const year = new Date(now).getUTCFullYear();
  const gaps = [...topics.values()]
    .map((gap) => ({
      ...gap,
      score:
        Math.round(gap.score * (1 + 0.5 * (gap.competitors.length - 1)) * (gap.status === "partial" ? 0.7 : 1) * 100) /
        100
    }))
    .sort((a, b) => b.score - a.score || b.competitors.length - a.competitors.length || a.topic.localeCompare(b.topic))
    .slice(0, PLAYBOOK_GAPS_KEPT)
    .map((gap, rank) => ({
      rank: rank + 1,
      topic: gap.topic,
      targetKeyword: gap.targetKeyword,
      workingTitle: workingTitle(gap, ownBrand, year),
      type: gap.type,
      typeLabel: PAGE_TYPES[gap.type].label,
      suggestedPath: suggestedPath(gap, ownSections),
      status: gap.status,
      ownUrl: gap.ownUrl,
      competitors: gap.competitors,
      references: gap.references.slice(0, 3),
      traffic: gap.traffic,
      volume: gap.volume,
      refDomains: gap.refDomains,
      linkEffort:
        gap.refDomains === 0 ? "none" : gap.refDomains === null ? "unknown" : gap.refDomains <= 5 ? "low" : "high",
      estimated: gap.estimated,
      score: gap.score,
      reason: gapReason(gap, !gap.estimated)
    }));
  return {
    status: /** @type {const} */ ("ready"),
    generatedAt: new Date(now).toISOString(),
    domain: ownDomain,
    ownPages: index.entries.length,
    competitors: summaries,
    summary: {
      competitors: summaries.length,
      gaps: topics.size,
      patterns: summaries.reduce((sum, entry) => sum + entry.insights.length, 0),
      withTraffic: summaries.some((entry) => entry.hasTraffic)
    },
    gaps,
    calendar: scheduleCalendar(gaps, { now, perWeek, weeks })
  };
}

/** @param {CompetitorPlaybook | null | undefined} playbook */
export function competitorPlaybookTeaser(playbook) {
  if (playbook?.status !== "ready") return null;
  return {
    status: "locked",
    competitors: playbook.summary.competitors,
    gaps: playbook.summary.gaps,
    patterns: playbook.summary.patterns,
    calendarItems: playbook.calendar.length
  };
}

/** @param {CalendarItem[] | null | undefined} calendar */
export function calendarRows(calendar) {
  return [
    ["Week of", "Working title", "Target keyword", "Page type", "Suggested URL", "Competitors", "Reference", "Why"],
    ...(calendar || []).map((item) => [
      item.weekOf,
      item.workingTitle,
      item.targetKeyword,
      item.typeLabel,
      item.suggestedPath,
      item.competitors.join(" "),
      item.references[0] || "",
      item.reason
    ])
  ];
}

/** @param {CalendarItem[] | null | undefined} calendar */
export function calendarCsv(calendar) {
  return csv(calendarRows(calendar));
}

/** @param {unknown} value */
const icsText = (value) =>
  String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/[,;]/g, (char) => `\\${char}`)
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/(?!\t)\p{Cc}|\p{Cs}/gu, "");

/** @param {string} line */
function foldLine(line) {
  const parts = [];
  let part = "";
  let octets = 0;
  for (const char of line) {
    const size = encodeURIComponent(char).replace(/%../g, "_").length;
    if (octets + size > 73) {
      parts.push(part);
      [part, octets] = ["", 0];
    }
    part += char;
    octets += size;
  }
  return [...parts, part].join("\r\n ");
}

/** @param {CalendarItem[] | null | undefined} calendar
 * @param {{ domain?: string, now?: number }} [options] */
export function calendarIcs(calendar, { domain = "", now = Date.now() } = {}) {
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SEO Fix Kit//Content calendar//EN", "CALSCALE:GREGORIAN"];
  for (const item of calendar || []) {
    const day = item.weekOf.replace(/-/g, "");
    const next = new Date(Date.parse(`${item.weekOf}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10)
      .replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${day}-${item.rank}-${icsText(item.suggestedPath).replace(/[^a-z0-9-]/gi, "")}@seofixkit.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `DTEND;VALUE=DATE:${next}`,
      foldLine(`SUMMARY:${icsText(`Publish: ${item.workingTitle}`)}`),
      foldLine(
        `DESCRIPTION:${icsText(`${domain ? `${domain}${item.suggestedPath}\n` : ""}Target keyword: ${item.targetKeyword}\n${item.reason}\nReference: ${item.references[0] || ""}`)}`
      ),
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

/** @param {CompetitorPlaybook | { status?: undefined } | null} [input] */
export function competitorPlaybookBriefLines(input = {}) {
  if (input?.status !== "ready") return [];
  const playbook = /** @type {ReadyPlaybook} */ (input);
  const lines = ["## Competitor playbook", ""];
  for (const entry of playbook.competitors) {
    lines.push(`### ${entry.domain}`, "");
    for (const insight of entry.insights) lines.push(`- ${insight}`);
    lines.push(`- Topics they cover that you do not: ${entry.missing}`, "");
  }
  if (playbook.calendar.length) {
    lines.push("### Content calendar", "");
    for (const item of playbook.calendar) {
      lines.push(
        `- Week of ${item.weekOf}: ${item.workingTitle} (${item.typeLabel}, ${item.suggestedPath}). ${item.reason}`
      );
    }
    lines.push("");
  }
  return lines;
}
