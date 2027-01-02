import { contentTokens, hasByline, hasVisibleDate, sourceLinks } from "./aeo-signals.js";
import { pageTypeOf } from "./content-refresh.js";
import { slopHits } from "./page-content-rules.js";
import { hostKey, pageKey } from "./search-data.js";
import { buildQualityDepth } from "./quality-depth.js";
import { pathOnly as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {import("./audit/types").StaticPageFacts} StaticPageFacts */
/** @typedef {import("./audit/types").QualityAuthor} QualityAuthor */
/** @typedef {import("./aeo-signals.js").SchemaNode} SchemaNode */
/** @typedef {ReturnType<typeof facts>} QualityItem */
/** @typedef {{ clicks: number, impressions: number, position: number }} SearchWindow */
/** @typedef {SearchWindow & { url: string, clicks90: number, impressions90: number, previous: SearchWindow | null, yearAgo: SearchWindow | null }} SearchQualityRow */
/** @typedef {{ complete?: boolean, pages?: SearchQualityRow[] }} QualitySearch */
/** @typedef {{ keys?: unknown[], clicks?: unknown, impressions?: unknown, position?: unknown }} SearchConsoleRow */
/** @typedef {{ url?: string, ok?: boolean, meta?: { ai?: string, stock?: string } }} ImageProbe */

const LIST = 25;
const SHOWN = 4;
const SENTENCE_LIMIT = 300;
const TEMPLATE_MIN_PAGES = 5;
const TEMPLATE_UNIQUE_WORDS = 120;
const TEMPLATE_UNIQUE_SHARE = 0.3;
const THIN_WORDS = 300;
const HELPFUL_MIN_PAGES = 3;
const LOW_CLICKS = 2;
const QUALITY_RATIO_MIN_PAGES = 10;
const QUALITY_RATIO_WARN = 0.5;
const DECAY_MIN_PEAK = 10;
const DECAY_SHARE = 0.7;
const DISCOVER_IMAGE_WIDTH = 1200;
/** @type {Record<string, string>} */
const DOCS = {
  helpful: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content",
  spam: "https://developers.google.com/search/docs/essentials/spam-policies#site-reputation",
  discover: "https://developers.google.com/search/docs/appearance/google-discover",
  noindex: "https://developers.google.com/search/docs/crawling-indexing/block-indexing",
  reviews: "https://developers.google.com/search/docs/appearance/reviews-system"
};

const SKIPPED_TYPES = new Set(["home", "legal", "contact", "pricing"]);
const FIRST_HAND =
  /\b(wir haben|ich habe|nous avons|j'ai|hemos|he probado|abbiamo|ho provato|wij hebben|ik heb) (\w+ )?(getestet|ausprobiert|gemessen|testé|essayé|mesuré|probado|medido|testato|provato|misurato|getest|geprobeerd|gemeten)\b|\b(unsere[nr]? (eigenen? )?(daten|studie|umfrage|tests?|erfahrung)|nos (propres )?(données|tests|essais)|nuestr[oa]s? (datos|pruebas|experiencia)|i nostri (dati|test)|onze (eigen )?(data|tests|ervaring))\b|\b(we|i) (tested|tried|measured|surveyed|interviewed|analy[sz]ed|benchmarked|compared|visited|used|bought|spent)\b|\bour (own )?(data|research|study|survey|tests?|testing|experiment|findings|analysis|benchmarks?)\b|\bin (our|my) experience\b|\bhands-on\b|\bfirst-hand\b/i;
const CLICKBAIT = [
  /\byou won'?t believe\b/i,
  /\bwhat happen(s|ed) next\b/i,
  /\b(shocking|jaw-dropping|mind-blowing|insane|unbelievable)\b/i,
  /\bthis (one|simple|weird) (trick|thing|secret)\b/i,
  /\b(doctors|experts) (hate|don'?t want)\b/i,
  /\bwill (blow your mind|change your life|make you cry)\b/i,
  /\bnumber \d+ will\b/i,
  /!{2,}|\?!/
];
const BEST_OF =
  /\b(best|top\s*\d*)\b[^|]{0,60}?\b(tools?|software|apps?|platforms?|services?|compan(?:y|ies)|agenc(?:y|ies)|providers?|products?|solutions?|plugins?|brands?|websites?|sites?|vendors?)\b|\balternatives?\b/i;
const RISKY_TOPICS =
  /\b(coupons?|promo[- ]?codes?|discount[- ]?codes?|vouchers?|casinos?|betting|gambling|slots?|sportsbooks?|payday|loans?|cbd|vapes?|essay[- ]writing|escorts?|forex|crypto[- ]?casino|bonus[- ]codes?)\b/i;
const DISCLOSURE =
  /\b(sponsored (post|content|article)|paid (post|partnership|placement)|partner content|advertorial|in partnership with|brought to you by|this (post|article) (is|was) sponsored)\b/i;
const STOCK_HOSTS =
  /(^|\.)(shutterstock\.com|istockphoto\.com|gettyimages\.[a-z.]+|unsplash\.com|pexels\.com|pixabay\.com|stock\.adobe\.com|ftcdn\.net|depositphotos\.com|dreamstime\.com|freepik\.com|123rf\.com|alamy\.com|bigstockphoto\.com)$/i;
const STOCK_NAMES =
  /(^|[/_-])(shutterstock|istock|istockphoto|gettyimages|adobestock|depositphotos|dreamstime|pexels-photo|pexels|unsplash|pixabay|freepik|123rf|bigstock|stock-photo|stockphoto)[-_.\d]/i;
/** @type {Record<string, RegExp>} */
const TRUST_PATHS = {
  about:
    /\/(about(-us)?|our-story|company|who-we-are|team|ueber-uns|uber-uns|%C3%BCber-uns|über-uns|unternehmen|impressum|a-propos|qui-sommes-nous|sobre(-nosotros|-nos)?|quienes-somos|chi-siamo|over-ons|wie-zijn-wij|om-oss|om-os|o-nas|hakkimizda|会社概要|关于我们)(\/|$|\.)/i,
  contact:
    /\/(contact(-us)?|support|help|get-in-touch|kontakt|contacto|contactez-nous|contatti|contato|contacten|yhteystiedot|iletisim|お問い合わせ|联系我们)(\/|$|\.)/i,
  editorial:
    /\/(editorial|editorial-(policy|guidelines|standards)|review-(process|policy|methodology)|how-we-(test|review|rate)|methodology|fact-check(ing)?|ethics|corrections)(\/|$|\.)/i,
  authors: /\/(authors?|team|people|writers?|contributors?|experts?)\//i
};

/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, SHOWN).join(", ");
  return unique.length > SHOWN ? `${shown} and ${unique.length - SHOWN} more` : shown;
};
/** @param {number} count
 * @param {string} one
 * @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** @param {number} part
 * @param {number} whole */
const share = (part, whole) => (whole ? part / whole : 0);
/** @param {number} value */
const percent = (value) => `${Math.round(value * 100)}%`;
/** @param {number[]} values */
const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/** @param {string} text */
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** @param {string} sentence */
function templateKey(sentence) {
  return sentence
    .split(/\s+/)
    .filter((word, index) => index === 0 || !/^[\p{Lu}\d]/u.test(word))
    .join(" ")
    .toLowerCase()
    .replace(/[\d.,:;!?'"“”‘’()[\]]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {unknown} [text] */
export function qualityTextFacts(text = "") {
  /** @type {[number, number][]} */
  const sentences = [];
  for (const raw of String(text).split(/(?<=[.!?])\s+|\s*\n+\s*/)) {
    const words = raw.trim().split(/\s+/).filter(Boolean).length;
    if (words < 3) continue;
    const key = templateKey(raw);
    if (key) sentences.push([hash(key), words]);
    if (sentences.length >= SENTENCE_LIMIT) break;
  }
  return sentences;
}

/** @param {unknown} value
 * @returns {unknown[]} */
const authorEntries = (value) => (Array.isArray(value) ? value : value ? [value] : []);
/** @param {unknown} value */
const imageUrl = (value) => {
  const first = /** @type {string | { contentUrl?: unknown, url?: unknown } | null | undefined} */ (
    authorEntries(value)[0]
  );
  const url = typeof first === "string" ? first : first?.contentUrl || first?.url || "";
  return /^https?:\/\//i.test(String(url)) ? String(url).slice(0, 500) : "";
};

/** @param {SchemaNode[]} [nodes]
 * @returns {import("./audit/types").QualitySchema} */
export function qualitySchemaFacts(nodes = []) {
  /** @type {QualityAuthor[]} */
  const authors = [];
  let orgName = "";
  for (const item of nodes) {
    if (!orgName && item.types.some((type) => type === "organization" || type.endsWith("business") || type === "store"))
      orgName = typeof item.node.name === "string" ? item.node.name.trim().slice(0, 80) : "";
    for (const value of authorEntries(item.node.author)) {
      const entry = /** @type {string | Record<string, unknown> | null} */ (value);
      if (typeof entry === "string") {
        if (entry.trim()) authors.push({ name: entry.trim().slice(0, 80), type: "text", url: false, sameAs: 0 });
        continue;
      }
      const name = String(entry?.name || "").trim();
      if (!name && !entry?.["@id"]) continue;
      const type = String(Array.isArray(entry?.["@type"]) ? entry["@type"][0] : entry?.["@type"] || "").toLowerCase();
      authors.push({
        name: name.slice(0, 80),
        id: String(entry?.["@id"] || ""),
        type: type || "unknown",
        url: Boolean(entry?.url),
        sameAs: authorEntries(entry?.sameAs).filter(Boolean).length,
        image: imageUrl(entry?.image)
      });
    }
  }
  /** @type {Map<string, { type: string, sameAs: number, url: boolean, image: string }>} */
  const people = new Map();
  for (const item of nodes) {
    const kind = item.types.includes("person") ? "person" : item.types.includes("organization") ? "organization" : "";
    if (!kind || (!item.node.name && !item.node["@id"])) continue;
    const facts = {
      type: kind,
      sameAs: authorEntries(item.node.sameAs).filter(Boolean).length,
      url: Boolean(item.node.url),
      image: imageUrl(item.node.image)
    };
    if (item.node["@id"]) people.set(`#${item.node["@id"]}`, facts);
    if (kind === "person" && item.node.name) people.set(String(item.node.name).trim(), facts);
  }
  for (const author of authors) {
    const person = (author.id && people.get(`#${author.id}`)) || people.get(author.name);
    if (!person) continue;
    if (author.type === "unknown") author.type = person.type;
    if (!author.sameAs) author.sameAs = person.sameAs;
    if (!author.url) author.url = person.url;
    if (!author.image) author.image = person.image;
  }
  return { authors: authors.slice(0, 5), orgName };
}

/** @param {AuditPage} page */
function facts(page) {
  const rendered = /** @type {RenderedPageFacts} */ (page.rendered || {});
  const raw = /** @type {StaticPageFacts} */ (page.static || {});
  const url = page.finalUrl || page.url || "";
  return {
    url,
    key: pageKey(url),
    path: pathOf(url),
    title: rendered.title || raw.title || "",
    h1: (rendered.h1s || raw.h1s || [])[0] || "",
    headings: rendered.headings || raw.headings || [],
    text: rendered.bodyText || raw.bodyText || "",
    lead: rendered.leadText || raw.leadText || "",
    words: Number(rendered.wordCount ?? raw.wordCount ?? 0),
    links: rendered.links || raw.links || [],
    internalLinks: rendered.internalLinks || raw.internalLinks || [],
    externalLinks: rendered.externalLinks || raw.externalLinks || [],
    images: rendered.images || raw.images || [],
    robots: [raw.robots, rendered.robots].filter(Boolean).join(", "),
    ogImage: rendered.openGraph?.image || raw.openGraph?.image || "",
    ogImageWidth: Number(raw.qualityFacts?.ogImageWidth || 0),
    sentences: raw.qualityFacts?.sentences || qualityTextFacts(raw.bodyText || rendered.bodyText || ""),
    schemaTypes: rendered.schemaTypes || raw.schemaTypes || [],
    schema: page.qualitySchema || { authors: [], orgName: "" },
    article: Boolean(page.schemaArticle?.isArticle),
    hasAuthor: Boolean(page.schemaArticle?.author),
    dated: Number.isFinite(page.schemaArticle?.newestDate),
    newestDate: page.schemaArticle?.newestDate ?? null,
    signals: raw.qualityFacts?.signals || null,
    firstScreen: rendered.firstScreen || null,
    indexable: page.indexability ? page.indexability.indexable : true,
    noindex: Boolean(page.indexability?.reasons?.some((reason) => reason.code === "noindex"))
  };
}

/** @param {string} severity
 * @param {string} title
 * @param {string} why
 * @param {string} evidence
 * @param {string} fix
 * @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return {
    type: "issue",
    severity,
    title,
    why,
    evidence,
    fix,
    confidence: "verified",
    effort: "1-3 hours",
    source: "quality-audit",
    ...extra
  };
}

/** @param {QualitySearch | null} search */
function searchIndex(search) {
  if (!search?.pages?.length) return null;
  return new Map(search.pages.map((row) => [pageKey(row.url), row]));
}

/** @param {QualityItem[]} list */
function templatePages(list) {
  if (list.length < TEMPLATE_MIN_PAGES) return [];
  /** @type {Map<number, number>} */
  const seen = new Map();
  for (const item of list) for (const [key] of new Map(item.sentences)) seen.set(key, (seen.get(key) || 0) + 1);
  const limit = Math.max(2, Math.ceil(list.length * 0.2));
  const out = [];
  for (const item of list) {
    let total = 0;
    let unique = 0;
    for (const [key, words] of item.sentences) {
      total += words;
      if ((seen.get(key) || 0) < limit) unique += words;
    }
    if (total >= 50 && unique < TEMPLATE_UNIQUE_WORDS && share(unique, total) < TEMPLATE_UNIQUE_SHARE)
      out.push({ url: item.url, uniqueWords: unique, totalWords: total, uniqueShare: share(unique, total) });
  }
  return out;
}

/** @param {unknown} title */
function isClickbait(title) {
  const value = String(title || "");
  if (CLICKBAIT.some((pattern) => pattern.test(value))) return true;
  const caps = value.split(/\s+/).filter((word) => word.length >= 4 && /^[A-Z]+$/.test(word));
  return caps.length >= 2;
}

/** @param {string} [src] */
function stockImage(src = "") {
  try {
    const url = new URL(src);
    return STOCK_HOSTS.test(url.hostname) || STOCK_NAMES.test(decodeURIComponent(url.pathname));
  } catch {
    return false;
  }
}

/** @param {QualityItem[]} list
 * @param {string} origin */
function brandTokens(list, origin) {
  const tokens = new Set();
  const host = hostKey(origin ? new URL(origin).hostname : "");
  const label = host.split(".")[0];
  if (label && label.length >= 3) tokens.add(label.toLowerCase());
  for (const item of list) {
    const name = item.schema.orgName;
    if (name) tokens.add(name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""));
  }
  return [...tokens].filter((token) => token.length >= 3);
}

/** @param {unknown} value */
const squash = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** @param {QualityItem[]} list
 * @param {string[]} brands */
function selfPromotingLists(list, brands) {
  if (!brands.length) return [];
  const out = [];
  for (const item of list) {
    if (!BEST_OF.test(item.title) && !BEST_OF.test(item.h1)) continue;
    const entries = /** @type {string[]} */ (
      item.headings
        .filter((heading) => heading.level === "h2" || heading.level === "h3")
        .map((heading) => heading.text)
        .filter((text) => text && text.split(/\s+/).length <= 10)
    );
    if (entries.length < 3) continue;
    const first = entries.find((text) => /^(#?\d+[.):]?\s|no\.\s*\d)/i.test(text)) || entries[0];
    if (brands.some((brand) => squash(first).includes(brand))) out.push({ url: item.url, first, title: item.title });
  }
  return out;
}

/** @param {string} path */
function sectionOf(path) {
  const segment = path.split("/").filter(Boolean)[0] || "";
  return segment && !/\.[a-z]{2,5}$/i.test(segment) ? segment.toLowerCase() : "";
}

/** @param {QualityItem[]} list */
function thirdPartySections(list) {
  /** @type {Map<string, QualityItem[]>} */
  const sections = new Map();
  for (const item of list) {
    const section = sectionOf(item.path);
    if (section) sections.set(section, [...(sections.get(section) || []), item]);
  }
  if (sections.size < 2) return [];
  const out = [];
  for (const [section, items] of sections) {
    const rest = list.filter((item) => sectionOf(item.path) !== section);
    const restText = rest.map((item) => `${item.title} ${item.h1}`).join(" ");
    const risky = items.filter((item) => RISKY_TOPICS.test(`${section} ${item.title} ${item.h1}`));
    const riskyElsewhere = RISKY_TOPICS.test(restText);
    const disclosed = items.filter((item) => DISCLOSURE.test(item.text));
    const siteWords = new Set(rest.flatMap((item) => contentTokens(`${item.title} ${item.h1}`)));
    const sectionWords = [...new Set(items.flatMap((item) => contentTokens(`${item.title} ${item.h1}`)))];
    const overlap = share(sectionWords.filter((word) => siteWords.has(word)).length, sectionWords.length);
    const riskyHit = risky.length >= Math.max(1, items.length / 2) && !riskyElsewhere;
    const disclosedHit = disclosed.length >= Math.max(2, items.length / 2) && overlap < 0.2;
    if (riskyHit || disclosedHit)
      out.push({
        section: `/${section}/`,
        pages: items.length,
        reason: riskyHit ? "off-topic" : "sponsored",
        examples: (riskyHit ? risky : disclosed).slice(0, 3).map((item) => item.path),
        overlap: Math.round(overlap * 100) / 100
      });
  }
  return out;
}

/** @param {QualityItem[]} htmlPages
 * @returns {import("./quality-depth.js").SiteTrust} */
function trustPages(htmlPages) {
  const urls = new Set();
  for (const item of htmlPages) {
    urls.add(item.path);
    for (const link of item.internalLinks) urls.add(pathOf(link.href));
  }
  /** @type {Record<string, string>} */
  const found = {};
  for (const [name, pattern] of Object.entries(TRUST_PATHS))
    found[name] = [...urls].find((path) => pattern.test(path)) || "";
  return found;
}

/** @param {SearchWindow | null | undefined} window @returns {window is SearchWindow} */
function hasClicks(window) {
  return Boolean(window && window.clicks > 0);
}

/** @param {SearchQualityRow} row */
function decayReason(row) {
  const peak = [row.previous, row.yearAgo].filter(hasClicks).sort((a, b) => b.clicks - a.clicks)[0];
  if (!peak || peak.clicks < DECAY_MIN_PEAK || row.clicks > peak.clicks * DECAY_SHARE) return null;
  const ctr = share(row.clicks, row.impressions);
  const peakCtr = share(peak.clicks, peak.impressions);
  let reason;
  if (row.impressions < peak.impressions * 0.2) reason = "lost";
  else if (row.position && peak.position && row.position - peak.position >= 2) reason = "rank-slip";
  else if (peakCtr && ctr < peakCtr * 0.7) reason = "ctr-drop";
  else reason = "demand-drop";
  return {
    url: row.url,
    reason,
    clicks: row.clicks,
    peakClicks: peak.clicks,
    peakWindow: peak === row.yearAgo ? "year-ago" : "previous",
    lostClicks: peak.clicks - row.clicks,
    position: Math.round((row.position || 0) * 10) / 10,
    peakPosition: Math.round((peak.position || 0) * 10) / 10,
    ctr: Math.round(ctr * 1000) / 10,
    peakCtr: Math.round(peakCtr * 1000) / 10,
    impressions: row.impressions,
    peakImpressions: peak.impressions
  };
}

/** @type {Record<string, string>} */
const DECAY_LABELS = {
  lost: "dropped out of results",
  "rank-slip": "slipped in rankings",
  "ctr-drop": "ranks the same but gets fewer clicks",
  "demand-drop": "fewer people search for it"
};

/** @param {QualityItem[]} list
 * @param {Map<string, SearchQualityRow> | null} index
 * @param {{ url: string }[]} templates */
function prunePlan(list, index, templates) {
  const templateKeys = new Set(templates.map((item) => pageKey(item.url)));
  /** @param {QualityItem} item */
  const clicksOf = (item) => (index ? index.get(item.key)?.clicks90 || 0 : null);
  /** @param {QualityItem} item */
  const impressionsOf = (item) => (index ? index.get(item.key)?.impressions90 || 0 : null);
  const tokens = new Map(list.map((item) => [item.key, new Set(contentTokens(item.title || item.h1))]));
  /** @param {QualityItem} item
   * @returns {QualityItem | null} */
  const strongerTwin = (item) => {
    const own = /** @type {Set<string>} */ (tokens.get(item.key));
    if (own.size < 2) return null;
    let best = null;
    for (const other of list) {
      if (other.key === item.key) continue;
      const theirs = /** @type {Set<string>} */ (tokens.get(other.key));
      const common = [...own].filter((word) => theirs.has(word)).length;
      const similarity = common / new Set([...own, ...theirs]).size;
      if (similarity < 0.6) continue;
      const stronger = index ? Number(clicksOf(other)) > Number(clicksOf(item)) : other.words > item.words;
      if (stronger && (!best || (index ? Number(clicksOf(other)) > Number(clicksOf(best)) : other.words > best.words)))
        best = other;
    }
    return best;
  };
  const plan = [];
  for (const item of list) {
    const clicks = clicksOf(item);
    const impressions = impressionsOf(item);
    const thin = item.words < THIN_WORDS || templateKeys.has(item.key);
    const weak = index ? Number(clicks) <= LOW_CLICKS : thin;
    if (!weak) continue;
    const twin = strongerTwin(item);
    let action = "";
    if (twin) action = "merge";
    else if (index && Number(impressions) > 0 && Number(clicks) <= LOW_CLICKS && !thin) action = "improve";
    else if (thin) action = "noindex";
    if (!action) continue;
    plan.push({
      url: item.url,
      action,
      into: twin ? twin.url : "",
      clicks: clicks ?? null,
      impressions: impressions ?? null,
      words: item.words
    });
  }
  /** @type {Record<string, number>} */
  const order = { merge: 0, noindex: 1, improve: 2 };
  return plan.sort((a, b) => order[a.action] - order[b.action] || (b.impressions || 0) - (a.impressions || 0));
}

/** @param {string} name */
const slugOf = (name) =>
  String(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** @param {AuditPage[]} [pages]
 * @param {number} [limit] */
export function authorImageTargets(pages = [], limit = 5) {
  const targets = [];
  const seen = new Set();
  for (const page of pages)
    for (const author of page.qualitySchema?.authors || []) {
      if (!author.image || seen.has(author.image) || targets.length >= limit) continue;
      seen.add(author.image);
      targets.push({ url: author.image, kind: "author", page: page.finalUrl || page.url, author: author.name });
    }
  return targets;
}

/** @param {QualityItem[]} htmlPages
 * @param {QualityItem[]} articles
 * @param {(ImageProbe | null)[]} [imageProbes] */
export function madeUpAuthors(htmlPages, articles, imageProbes = []) {
  /** @type {Map<string, { name: string, profile: boolean, images: Set<string>, pages: QualityItem[] }>} */
  const byName = new Map();
  for (const item of articles)
    for (const author of item.schema.authors) {
      if (!author.name || !["person", "text", "unknown"].includes(author.type)) continue;
      const entry = byName.get(author.name) || { name: author.name, profile: false, images: new Set(), pages: [] };
      entry.profile ||= Boolean(author.url || author.sameAs);
      if (author.image) entry.images.add(author.image);
      entry.pages.push(item);
      byName.set(author.name, entry);
    }
  const probes = new Map(
    /** @type {ImageProbe[]} */ (imageProbes.filter((probe) => probe?.ok)).map((probe) => [probe.url, probe.meta || {}])
  );
  const traceless = [];
  const photos = [];
  for (const entry of byName.values()) {
    const slug = slugOf(entry.name);
    const lower = entry.name.toLowerCase();
    const mentions = htmlPages.filter((item) => item.text.toLowerCase().includes(lower)).length;
    const authorPage =
      slug.length > 2 &&
      htmlPages.some(
        (item) =>
          item.path.toLowerCase().includes(slug) ||
          item.internalLinks.some((link) =>
            String(link?.href || link || "")
              .toLowerCase()
              .includes(`/${slug}`)
          )
      );
    if (!entry.profile && !authorPage && mentions <= 1 && entry.name.includes(" ")) traceless.push(entry);
    for (const image of entry.images) {
      const meta = probes.get(image) || {};
      const reason = meta.ai
        ? `marked as AI-made (IPTC digitalSourceType ${meta.ai})`
        : meta.stock || stockImage(image)
          ? `from a stock library${meta.stock ? ` (${meta.stock})` : ""}`
          : "";
      if (reason) photos.push({ ...entry, image, reason });
    }
  }
  return { traceless, photos };
}

/** @param {{ pages?: AuditPage[], search?: QualitySearch | null, origin?: string, imageProbes?: (ImageProbe | null)[], rankTracking?: import("./content-signals.js").RankTracking | null }} [input] */
export function buildQualityAudit({
  pages = [],
  search = null,
  origin = "",
  imageProbes = [],
  rankTracking = null
} = {}) {
  const htmlPages = pages.filter((page) => page.isHtml !== false && (page.static || page.rendered)).map(facts);
  if (!htmlPages.length) return { status: "empty", findings: [] };
  const indexable = htmlPages.filter((item) => item.indexable);
  const content = indexable.filter((item) => !SKIPPED_TYPES.has(pageTypeOf(item.url, item.schemaTypes)));
  const articles = indexable.filter((item) => item.article || pageTypeOf(item.url, item.schemaTypes) === "article");
  const index = searchIndex(search);
  const complete = Boolean(index && /** @type {QualitySearch} */ (search).complete);
  /** @type {AuditFinding[]} */
  const findings = [];

  const templates = templatePages(indexable);
  const clickbait = indexable.filter((item) => isClickbait(item.title));
  const images = content.flatMap((item) =>
    item.images.filter((image) => image.src && !image.ariaHidden).map((image) => ({ ...image, page: item.url }))
  );
  const stock = images.filter((image) => stockImage(image.src));
  const brands = brandTokens(htmlPages, origin || htmlPages[0].url);
  const selfPromoting = selfPromotingLists(indexable, brands);
  const thirdParty = thirdPartySections(indexable);
  const trust = trustPages(htmlPages);
  const authorless = articles.filter((item) => !item.hasAuthor && !hasByline(item.text.slice(0, 1500)));
  const unlinkedAuthors = articles.filter(
    (item) =>
      item.schema.authors.length > 0 &&
      !item.schema.authors.some(
        (author) => ["person", "organization"].includes(author.type) && (author.sameAs > 0 || author.url)
      )
  );

  /** @type {{ id: string, question: string, pass: boolean, evidence: string }[]} */
  const questions = [];
  /** @param {string} id
   * @param {string} question
   * @param {boolean} pass
   * @param {string} evidence */
  const ask = (id, question, pass, evidence) => questions.push({ id, question, pass, evidence });
  if (content.length) {
    const firstHand = content.filter(
      (item) => FIRST_HAND.test(item.text) || (item.text.match(/\d+(\.\d+)?%/g)?.length ?? 0) >= 3
    );
    ask(
      "original",
      "Does the content show original research, testing or first-hand experience?",
      share(firstHand.length, content.length) >= 0.25,
      `${firstHand.length} of ${content.length} content ${forCount(content.length, "page", "pages")} ${forCount(firstHand.length, "describes its", "describe their")} own testing, data or experience.`
    );
    const cited = content.filter((item) => sourceLinks(item.externalLinks).length > 0);
    ask(
      "sources",
      "Does it back up claims with links to sources?",
      share(cited.length, content.length) >= 0.4,
      `${cited.length} of ${content.length} content ${forCount(content.length, "page", "pages")} ${forCount(cited.length, "links", "link")} out to a source.`
    );
    const substantial = content.filter((item) => item.words >= THIN_WORDS);
    ask(
      "substance",
      "Is there a substantial, complete answer on each page?",
      share(substantial.length, content.length) >= 0.7,
      `${substantial.length} of ${content.length} content ${forCount(content.length, "page", "pages")} ${forCount(substantial.length, "has", "have")} ${THIN_WORDS}+ words (median ${median(content.map((item) => item.words))}).`
    );
    const sloppy = content.filter((item) => slopHits(item.text).phrases.length >= 3);
    ask(
      "people-first",
      "Is it written for people rather than to rank?",
      share(sloppy.length, content.length) < 0.2,
      `${sloppy.length} of ${content.length} content ${forCount(content.length, "page", "pages")} ${forCount(sloppy.length, "reads", "read")} like filler, with 3 or more stock phrases.`
    );
  }
  if (indexable.length >= TEMPLATE_MIN_PAGES)
    ask(
      "unique",
      "Does each page add something the rest of the site doesn't?",
      share(templates.length, indexable.length) <= 0.2,
      `${templates.length} of ${indexable.length} indexable ${forCount(indexable.length, "page", "pages")} ${forCount(templates.length, "is", "are")} mostly text repeated from other pages.`
    );
  if (articles.length) {
    ask(
      "who",
      "Is it clear who wrote it?",
      share(articles.length - authorless.length, articles.length) >= 0.7,
      `${articles.length - authorless.length} of ${articles.length} ${forCount(articles.length, "article", "articles")} ${forCount(articles.length - authorless.length, "names", "name")} an author.`
    );
    const dated = articles.filter((item) => item.dated || hasVisibleDate(item.text.slice(0, 1500)));
    ask(
      "dates",
      "Does it say when it was published or updated?",
      share(dated.length, articles.length) >= 0.7,
      `${dated.length} of ${articles.length} ${forCount(articles.length, "article", "articles")} ${forCount(dated.length, "shows", "show")} a date.`
    );
  }
  ask(
    "headlines",
    "Do titles avoid exaggerating or shocking to get clicks?",
    share(clickbait.length, indexable.length || 1) <= 0.1,
    `${clickbait.length} of ${indexable.length} ${forCount(indexable.length, "title", "titles")} ${forCount(clickbait.length, "uses", "use")} clickbait wording or shouting capitals.`
  );
  if (images.length >= 3)
    ask(
      "images",
      "Are the images your own rather than stock?",
      share(stock.length, images.length) <= 0.3,
      `${stock.length} of ${images.length} content ${forCount(images.length, "image", "images")} ${forCount(stock.length, "comes", "come")} from stock libraries.`
    );
  ask(
    "trust",
    "Can visitors find who runs the site and how to reach them?",
    Boolean(trust.about && trust.contact),
    `About page: ${trust.about || "not found"}. Contact page: ${trust.contact || "not found"}.`
  );
  ask(
    "honest-lists",
    "Do best-of lists avoid ranking your own product first?",
    selfPromoting.length === 0,
    selfPromoting.length
      ? `${selfPromoting.length} best-of ${selfPromoting.length === 1 ? "list ranks" : "lists rank"} your own brand first.`
      : "No best-of list ranks your own brand first."
  );
  const answered = questions.filter((item) => item.pass !== null);
  const passed = answered.filter((item) => item.pass).length;
  const score = answered.length ? Math.round((100 * passed) / answered.length) : null;
  const failed = answered.filter((item) => !item.pass);
  if (score !== null && score < 75 && failed.length >= 2 && content.length >= HELPFUL_MIN_PAGES)
    findings.push(
      finding(
        score < 50 ? "warning" : "notice",
        "Pages miss Google's helpful content signals",
        "Google's core updates reward pages that show first-hand experience, a clear author, sources and a complete answer. When most pages miss these, the whole site can lose rankings in the next core update, not just the weak pages.",
        `Scored ${score}/100 on ${answered.length} of Google's self-assessment questions. Missed: ${failed.map((item) => `${item.question} (${item.evidence})`).join(" ")}`,
        "Work through the missed questions in order: add what you tested or measured, name and link the author, cite sources, and expand or merge thin pages. Rerun the audit to see the score move.",
        {
          acceptance: "A rerun scores 75 or more on the helpful content self-assessment.",
          docs: DOCS.helpful
        }
      )
    );

  let qualityRatio = null;
  if (complete && indexable.length >= QUALITY_RATIO_MIN_PAGES) {
    const earning = indexable.filter((item) => (index?.get(item.key)?.clicks90 || 0) > 0);
    const unseen = indexable.filter((item) => !((index?.get(item.key)?.impressions90 ?? 0) > 0));
    qualityRatio = {
      indexable: indexable.length,
      earning: earning.length,
      noClicks: indexable.length - earning.length,
      noImpressions: unseen.length,
      ratio: Math.round(share(earning.length, indexable.length) * 100) / 100
    };
    if (share(qualityRatio.noClicks, indexable.length) >= QUALITY_RATIO_WARN)
      findings.push(
        finding(
          share(qualityRatio.noClicks, indexable.length) >= 0.75 ? "warning" : "notice",
          "Most indexable pages earn no search clicks",
          "Google judges quality across the whole site. A large share of pages that nobody clicks in search pulls the site's overall quality signal down and spreads crawling across pages that don't pay their way.",
          `${qualityRatio.noClicks} of ${indexable.length} crawled indexable ${forCount(indexable.length, "page", "pages")} (${percent(share(qualityRatio.noClicks, indexable.length))}) had no Search Console clicks in 90 days; ${qualityRatio.noImpressions} had no impressions at all. Examples: ${listed(indexable.filter((item) => !((index?.get(item.key)?.clicks90 ?? 0) > 0)).map((item) => item.path))}.`,
          "Follow the prune and merge plan: fold overlapping pages into the strongest one with a 301, improve pages that get impressions but no clicks, and noindex or remove thin pages nobody sees.",
          { acceptance: "A rerun shows more than half of indexable pages earning clicks.", docs: DOCS.helpful }
        )
      );
  }

  const plan = prunePlan(indexable, complete ? index : null, templates);
  const clicksAtRisk = complete
    ? plan.filter((item) => item.action !== "improve").reduce((sum, item) => sum + (item.clicks || 0), 0)
    : null;
  if (plan.length >= 3) {
    const counts = ["merge", "noindex", "improve"].map((action) => [
      action,
      plan.filter((item) => item.action === action).length
    ]);
    findings.push(
      finding(
        "notice",
        "Weak pages to merge, noindex or improve",
        "Pruning or merging pages that earn nothing concentrates links and relevance on the pages that do. Doing it blind can cost traffic, so each step here shows the clicks at stake.",
        `${counts
          .filter(([, count]) => count)
          .map(([action, count]) => `${count} to ${action}`)
          .join(
            ", "
          )}${clicksAtRisk === null ? "" : `; ${clicksAtRisk} search ${forCount(clicksAtRisk, "click", "clicks")} in 90 days at risk`}. First: ${listed(plan.map((item) => (item.into ? `${pathOf(item.url)} into ${pathOf(item.into)}` : pathOf(item.url))))}.`,
        "Merge each overlapping page into the stronger one and 301 it there. Add noindex to thin pages that nobody finds, or delete them with a 410 if they have no links. Rewrite the title and opening of pages that get impressions but no clicks.",
        {
          acceptance:
            "Merged URLs redirect with a 301, pruned pages are noindexed or gone, and total clicks hold steady four weeks later.",
          affectedPages: plan.slice(0, LIST).map((item) => ({ url: item.url }))
        }
      )
    );
  }

  if (templates.length >= 2)
    findings.push(
      finding(
        "warning",
        "Template pages with little unique text",
        "Pages built from one template where only a name or place changes look like doorway pages to Google. They rarely rank, and in bulk they can drag the site down in core updates.",
        `${plural(templates.length, "page")} ${forCount(templates.length, "is", "are")} mostly text repeated across the site: ${listed(templates.map((item) => `${pathOf(item.url)} (${item.uniqueWords} unique of ${item.totalWords} ${forCount(item.totalWords, "word", "words")})`))}.`,
        "Give each page at least 150 words of its own: local details, prices, photos, reviews or FAQs that only apply there. Merge or noindex the ones you can't make distinct.",
        {
          acceptance: "A rerun finds no page under 120 unique words among the template pages.",
          affectedPages: templates.slice(0, LIST).map((item) => ({ url: item.url })),
          docs: DOCS.spam
        }
      )
    );

  if (selfPromoting.length)
    findings.push(
      finding(
        "warning",
        "Best-of lists rank your own product first",
        "Google's reviews system and 2026 core updates demote self-serving best-of lists that rank the publisher's own product at the top without showing how it was tested. AI answers also skip them as biased.",
        `${plural(selfPromoting.length, "list")} ${forCount(selfPromoting.length, "puts", "put")} your brand at number one: ${listed(selfPromoting.map((item) => `${pathOf(item.url)} ("${item.first}")`))}.`,
        "Disclose that it's your product at the top of the page, explain the criteria and how you tested every option, and rank by those criteria. Or reframe the page as an honest comparison of you against named alternatives.",
        {
          acceptance:
            "Each list discloses the relationship and shows the testing criteria, or no longer ranks your own product first by default.",
          affectedPages: selfPromoting.map((item) => ({ url: item.url })),
          docs: DOCS.reviews
        }
      )
    );

  if (thirdParty.length)
    findings.push(
      finding(
        "critical",
        "A section looks like third-party content hosted for your rankings",
        "Google's site reputation abuse policy targets sections like coupons, casino or loan pages, or sponsored posts, published on a site to borrow its ranking power. Google can manually remove the whole section, and it hurts trust in the rest of the site.",
        thirdParty
          .map(
            (item) =>
              `${item.section} (${plural(item.pages, "page")}, ${item.reason === "off-topic" ? "off-topic for the rest of the site" : "labelled sponsored or partner content"}: ${item.examples.join(", ")})`
          )
          .join("; "),
        "If a third party writes or controls this section, move it off your domain or noindex it. If you run it yourself, make it clearly part of your own topic with your own editorial oversight and named authors.",
        {
          acceptance: "The section is removed, noindexed, or clearly first-party and on topic.",
          docs: DOCS.spam
        }
      )
    );

  const trustGaps = [];
  if (!trust.about) trustGaps.push("no About page");
  if (!trust.contact) trustGaps.push("no Contact page");
  if (articles.length >= 3 && !trust.editorial) trustGaps.push("no editorial or review policy");
  if (articles.length >= 3 && !trust.authors) trustGaps.push("no author pages");
  if (trustGaps.length && htmlPages.length >= HELPFUL_MIN_PAGES)
    findings.push(
      finding(
        trustGaps.length >= 2 ? "warning" : "notice",
        "Trust pages are missing",
        "Google's quality raters and AI answer engines look for who runs a site, how to contact them, and how content is made. Missing trust pages weaken every page's E-E-A-T.",
        `Across ${plural(htmlPages.length, "crawled page")} and their links: ${trustGaps.join(", ")}.`,
        "Add an About page with the real people and company behind the site, a Contact page with a working email or form, and for publishers an editorial policy plus one page per author. Link them from the footer.",
        { acceptance: "A rerun finds About, Contact and (for publishers) editorial and author pages linked site-wide." }
      )
    );

  if (
    articles.length &&
    (authorless.length || unlinkedAuthors.length) &&
    share(authorless.length + unlinkedAuthors.length, articles.length) >= 0.3
  )
    findings.push(
      finding(
        "warning",
        "Articles don't show a verifiable author",
        "A named author with a profile that links to their other work (Person sameAs) is how Google and AI answers check expertise. Anonymous or unlinked authors give them nothing to trust.",
        `${authorless.length} of ${articles.length} ${forCount(articles.length, "article", "articles")} ${forCount(authorless.length, "has", "have")} no author; ${unlinkedAuthors.length} ${forCount(unlinkedAuthors.length, "names", "name")} one without a Person profile link (url or sameAs). Examples: ${listed([...authorless, ...unlinkedAuthors].map((item) => item.path))}.`,
        "Show a byline on every article linked to an author page. In the Article JSON-LD, set author to a Person with name, url and sameAs links to their LinkedIn, social or publication profiles.",
        {
          acceptance: "Every article names an author whose JSON-LD Person has a url and at least one sameAs link.",
          affectedPages: [...authorless, ...unlinkedAuthors].slice(0, LIST).map((item) => ({ url: item.url })),
          docs: DOCS.helpful
        }
      )
    );

  const madeUp = madeUpAuthors(htmlPages, articles, imageProbes);
  if (madeUp.traceless.length || madeUp.photos.length) {
    const lines = [
      ...madeUp.photos.map((item) => `${item.name}'s photo is ${item.reason}`),
      ...madeUp.traceless.map(
        (item) =>
          `${item.name} has no profile page, no sameAs links and appears on no other page (${item.pages[0].path})`
      )
    ];
    findings.push(
      finding(
        "notice",
        "Author profiles may not be real people",
        "Google's guidance on who wrote a page treats invented authors as deceptive, and its raters are told to check that authors really exist. A stock or AI-made headshot, or a name that leads nowhere, is the pattern of a made-up byline.",
        `${listed(lines)}.`,
        "If the author is real, give them an author page with a real photo and a short bio, and add url and sameAs links (LinkedIn, publications) to their Person markup. If the content is written by a team or with AI help, say so in the byline instead of inventing a person.",
        {
          confidence: "needs-review",
          effort: "30-90 min",
          acceptance:
            "Every byline links to an author page with a real photo, and the Person markup has url and sameAs links.",
          affectedPages: [...madeUp.photos, ...madeUp.traceless]
            .flatMap((item) => item.pages)
            .slice(0, LIST)
            .map((item) => ({ url: item.url })),
          docs: DOCS.helpful
        }
      )
    );
  }

  if (stock.length >= 3 && share(stock.length, images.length) > 0.3)
    findings.push(
      finding(
        "notice",
        "Most content images are stock photos",
        "Stock photos appear on thousands of other sites, so they add nothing original. Google rewards first-hand images, and Discover and image search favour them.",
        `${stock.length} of ${images.length} content ${forCount(images.length, "image", "images")} ${forCount(stock.length, "comes", "come")} from stock libraries: ${listed(stock.map((image) => `${pathOf(image.page)} (${pathOf(image.src).split("/").pop()})`))}.`,
        "Replace stock photos on your most important pages with your own: product shots, screenshots, team and process photos, or charts of your own data.",
        { acceptance: "A rerun finds stock images on fewer than 30% of content images." }
      )
    );

  if (clickbait.length)
    findings.push(
      finding(
        "notice",
        "Titles use clickbait wording",
        "Google's Discover and helpful content guidance call out titles that exaggerate or shock. They can keep pages out of Discover and lower trust in search.",
        `${plural(clickbait.length, "title")}: ${listed(clickbait.map((item) => `${item.path} ("${item.title.slice(0, 60)}")`))}.`,
        "Rewrite each title to say plainly what the page gives the reader. Drop shouting capitals, double exclamation marks and teaser phrases.",
        {
          acceptance: "A rerun finds no clickbait titles.",
          affectedPages: clickbait.map((item) => ({ url: item.url })),
          docs: DOCS.discover
        }
      )
    );

  const discoverPages = articles.length ? articles : [];
  /** @type {{ pages: number, largePreview: number, bigImage: number, clickbait: number, ready?: number } | null} */
  const discover = discoverPages.length
    ? {
        pages: discoverPages.length,
        largePreview: discoverPages.filter((item) => /max-image-preview\s*:\s*large/i.test(item.robots)).length,
        bigImage: discoverPages.filter(
          (item) =>
            item.ogImageWidth >= DISCOVER_IMAGE_WIDTH ||
            item.images.some((image) => Number(image.width) >= DISCOVER_IMAGE_WIDTH)
        ).length,
        clickbait: discoverPages.filter((item) => isClickbait(item.title)).length
      }
    : null;
  if (discover) {
    const gaps = [];
    if (discover.largePreview < discover.pages)
      gaps.push(`${discover.pages - discover.largePreview} without max-image-preview:large`);
    if (discover.bigImage < discover.pages)
      gaps.push(
        `${discover.pages - discover.bigImage} without an image declared at least ${DISCOVER_IMAGE_WIDTH}px wide`
      );
    discover.ready =
      discover.pages - Math.max(discover.pages - discover.largePreview, discover.pages - discover.bigImage);
    if (gaps.length)
      findings.push(
        finding(
          "notice",
          "Articles aren't ready for Google Discover",
          "Discover shows large-image cards. Google only uses a large image when the page allows it with max-image-preview:large and offers an image at least 1200px wide; without both, articles get small thumbnails or don't appear.",
          `Of ${plural(discover.pages, "article")}: ${gaps.join("; ")}.`,
          'Add <meta name="robots" content="max-image-preview:large"> site-wide, and give each article a share image at least 1200px wide with og:image:width set.',
          {
            acceptance: "A rerun shows every article with max-image-preview:large and a 1200px+ image.",
            affectedPages: discoverPages
              .filter((item) => !/max-image-preview\s*:\s*large/i.test(item.robots))
              .slice(0, LIST)
              .map((item) => ({ url: item.url })),
            docs: DOCS.discover
          }
        )
      );
  }

  /** @type {NonNullable<ReturnType<typeof decayReason>>[]} */
  let decay = [];
  /** @type {{ url: string, impressions: number, clicks: number }[]} */
  let noindexedShown = [];
  if (index) {
    decay = /** @type {NonNullable<ReturnType<typeof decayReason>>[]} */ (
      /** @type {SearchQualityRow[]} */ (/** @type {QualitySearch} */ (search).pages).map(decayReason).filter(Boolean)
    ).sort((a, b) => b.lostClicks - a.lostClicks);
    if (decay.length) {
      const byReason = Object.keys(DECAY_LABELS)
        .map(
          (reason) => /** @type {[string, typeof decay]} */ ([reason, decay.filter((item) => item.reason === reason)])
        )
        .filter(([, items]) => items.length);
      findings.push(
        finding(
          decay.reduce((sum, item) => sum + item.lostClicks, 0) >= 100 ? "warning" : "notice",
          "Pages lost clicks from their peak, and why",
          "Knowing why a page fell decides the fix. A page that dropped out needs indexing checked, one that slipped needs better content than the pages now above it, and one that ranks the same with fewer clicks has lost the click to an AI Overview or a rival snippet.",
          `${plural(decay.length, "page")} lost ${decay.reduce((sum, item) => sum + item.lostClicks, 0)} ${forCount(
            decay.reduce((sum, item) => sum + item.lostClicks, 0),
            "click",
            "clicks"
          )} against their best recent 28 days. ${byReason
            .map(
              ([reason, items]) =>
                `${items.length} ${DECAY_LABELS[reason]} (${listed(items.map((item) => `${pathOf(item.url)} ${item.peakClicks} to ${item.clicks}`))})`
            )
            .join("; ")}.`,
          "Dropped out: inspect the URL in Search Console and fix noindex, canonical or crawl errors. Slipped: compare against the pages now ranking above and add what they cover. Fewer clicks at the same rank: rewrite the title and description and add a direct answer near the top. Fewer searches: refresh for this year's demand or accept the seasonal dip.",
          {
            acceptance:
              "Search Console shows these pages recovering toward their peak clicks four weeks after the fixes.",
            affectedPages: decay.slice(0, LIST).map((item) => ({ url: item.url }))
          }
        )
      );
    }
    noindexedShown = htmlPages
      .filter((item) => item.noindex && (index.get(item.key)?.impressions ?? 0) > 0)
      .map((item) => ({
        url: item.url,
        impressions: /** @type {SearchQualityRow} */ (index.get(item.key)).impressions,
        clicks: /** @type {SearchQualityRow} */ (index.get(item.key)).clicks
      }));
    if (noindexedShown.length)
      findings.push(
        finding(
          "warning",
          "Noindexed pages still show in Google",
          "These pages tell Google not to index them, yet Search Console still records impressions. Either the noindex was added recently and Google hasn't recrawled, or the page should rank and the noindex is a mistake.",
          `${plural(noindexedShown.length, "noindexed page")} had impressions in the last 28 days: ${listed(noindexedShown.map((item) => `${pathOf(item.url)} (${item.impressions} ${forCount(item.impressions, "impression", "impressions")})`))}.`,
          "If the page should rank, remove the noindex now. If it shouldn't, keep the noindex, make sure robots.txt doesn't block it so Google can see the tag, drop it from the sitemap, and use the Removals tool for anything urgent.",
          {
            acceptance:
              "Search Console shows no impressions for pages that should stay noindexed, and pages meant to rank no longer carry noindex.",
            affectedPages: noindexedShown.slice(0, LIST).map((item) => ({ url: item.url })),
            docs: DOCS.noindex
          }
        )
      );
  }

  const depth = buildQualityDepth({
    htmlPages,
    pages,
    trust,
    isClickbait,
    isStock: stockImage,
    rankTracking
  });
  findings.push(...depth.findings);

  return {
    status: "ready",
    eeat: depth.eeat,
    citability: depth.citability,
    intentMismatches: depth.intent,
    cro: depth.cro,
    hasSearchData: Boolean(index),
    searchComplete: complete,
    helpfulness: { score, questions },
    qualityRatio,
    prunePlan: plan.slice(0, LIST),
    pruneCount: plan.length,
    clicksAtRisk,
    templatePages: templates.slice(0, LIST),
    selfPromotingLists: selfPromoting.slice(0, LIST),
    thirdPartySections: thirdParty,
    trust,
    authors: { articles: articles.length, missing: authorless.length, unlinked: unlinkedAuthors.length },
    images: { total: images.length, stock: stock.length },
    clickbait: clickbait.slice(0, LIST).map((item) => ({ url: item.url, title: item.title })),
    discover,
    decay: decay.slice(0, LIST),
    noindexedShown: noindexedShown.slice(0, LIST),
    findings
  };
}

/** @param {unknown} value */
const metric = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

/** @param {{ current?: (SearchConsoleRow | null)[], previous?: (SearchConsoleRow | null)[], long?: (SearchConsoleRow | null)[], yearAgo?: (SearchConsoleRow | null)[], host?: string, rowLimit?: number }} [input] */
export function searchQualityPages({
  current = [],
  previous = [],
  long = [],
  yearAgo = [],
  host = "",
  rowLimit = 5000
} = {}) {
  const wanted = hostKey(host);
  /** @type {Map<string, SearchQualityRow>} */
  const rows = new Map();
  /** @param {SearchConsoleRow | null} row
   * @returns {SearchWindow} */
  const windowOf = (row) => ({
    clicks: metric(row?.clicks),
    impressions: metric(row?.impressions),
    position: metric(row?.position)
  });
  /** @param {(SearchConsoleRow | null)[] | undefined} list
   * @param {(entry: SearchQualityRow, row: SearchConsoleRow) => unknown} apply */
  const visit = (list, apply) => {
    for (const row of list || []) {
      const url = String(row?.keys?.[0] || "");
      const key = pageKey(url);
      let host;
      try {
        host = hostKey(new URL(url).hostname);
      } catch {
        continue;
      }
      if (!key || host !== wanted) continue;
      const entry = rows.get(key) || {
        url,
        clicks: 0,
        impressions: 0,
        position: 0,
        clicks90: 0,
        impressions90: 0,
        previous: null,
        yearAgo: null
      };
      apply(entry, /** @type {SearchConsoleRow} */ (row));
      rows.set(key, entry);
    }
  };
  visit(current, (entry, row) => Object.assign(entry, windowOf(row)));
  visit(long, (entry, row) => {
    entry.clicks90 = metric(row.clicks);
    entry.impressions90 = metric(row.impressions);
  });
  visit(previous, (entry, row) => (entry.previous = windowOf(row)));
  visit(yearAgo, (entry, row) => (entry.yearAgo = windowOf(row)));
  for (const entry of rows.values()) {
    entry.clicks90 = Math.max(entry.clicks90, entry.clicks);
    entry.impressions90 = Math.max(entry.impressions90, entry.impressions);
  }
  if (!rows.size) return null;
  return {
    complete: (long || []).length < rowLimit && (current || []).length < rowLimit,
    pages: [...rows.values()]
  };
}
