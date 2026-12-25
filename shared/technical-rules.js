import { frameworkFindings, hasSpeculationRules, hashRoutesIn } from "./framework-rules.js";
import { siteSignalFacts } from "./site-signal-rules.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").TechnicalFacts} TechnicalFacts */
/** @typedef {{ desktop?: string, mobile?: string }} PerDevice */
/** @typedef {{ title?: string, viewport?: string }} DeviceView */
/** @typedef {{ url?: string, vary?: PerDevice, bytes?: { desktop?: number, mobile?: number }, desktop?: DeviceView, mobile?: DeviceView }} ParitySample */
/** @typedef {{ url?: string, etag?: string, lastModified?: string, status?: number | null }} ConditionalProbe */

const LIST = 4;
const MAX_FRAGMENT_LINKS = 300;
const MAX_IDS = 3000;
const MIN_LANGUAGE_WORDS = 120;
const MIN_ANCHOR_TARGET_WORDS = 50;
const DYNAMIC_SIZE_GAP = 0.08;

const ENTITY_IN_VALUE = /&(?:amp|quot|lt|gt|apos|nbsp|#\d{2,6}|#x[0-9a-f]{2,5});/i;
const GENERIC_SCHEMA_TYPES = new Set([
  "Thing",
  "WebPage",
  "WebSite",
  "WebPageElement",
  "SiteNavigationElement",
  "WPHeader",
  "WPFooter",
  "WPSideBar",
  "ListItem",
  "ImageObject",
  "PropertyValue",
  "SearchAction",
  "EntryPoint",
  "ReadAction"
]);
const COMMENT_REGION =
  /(?:^|[\s_-])(?:comments?|commentlist|comment-(?:body|content|text|list)|disqus_thread|forum-post|user-reviews?|reply-content)(?:[\s_-]|$)/i;
const AFFILIATE_HOSTS =
  /(?:^|\.)(?:amzn\.to|amzn\.eu|shareasale\.com|shareasale-analytics\.com|awin1\.com|prf\.hn|go\.skimresources\.com|go\.redirectingat\.com|click\.linksynergy\.com|anrdoezrs\.net|dpbolvw\.net|jdoqocy\.com|tkqlhce\.com|kqzyfj\.com|pntra\.com|pjtra\.com|avantlink\.com|clickbank\.net|rstyle\.me|shopstyle\.it|sjv\.io|pxf\.io|7eer\.net|ojrq\.net|tradedoubler\.com|webgains\.com|partnerize\.com|cj\.com|clkmg\.com|refersion\.com)$/i;
const AFFILIATE_PARAMS =
  /^(?:aff|affid|aff_id|affiliate|affiliate_id|affiliateid|irclickid|clickref|ranmid|ranEAID|awc)$/i;
const PAGINATION_PARAMS = /^(?:page|p|pg|paged|pagina|seite|pagenum|page_number)$/i;

/** @type {Record<string, string[]>} */
const STOPWORDS = {
  en: "the and of to is in that for with it this are you on as be was have not from or by your we can will".split(" "),
  es: "el la de que y en los las del se por un una para con no es su al lo como más pero sus le ya o este".split(" "),
  fr: "le la les de des et est un une du que qui dans pour pas sur au avec ce il sont vous nous par plus".split(" "),
  de: "der die das und ist nicht ein eine zu den mit von sie auf für dem des sich im auch es werden wir".split(" "),
  it: "il di che e la per un una non sono del della con le si gli anche come più nel alla questo ma".split(" "),
  pt: "de que e o a do da em um uma para com não os as dos das se por mais ao é seu sua você".split(" "),
  nl: "de het een en van in is dat op te zijn voor met niet aan er die ook als bij om je wij".split(" "),
  sv: "och att det som en är på av för med den till inte har de om ett vi kan jag du sig från".split(" "),
  da: "og at det som en er på af for med den til ikke har de om et vi kan jeg du sig fra skal".split(" "),
  pl: "i w nie na się z że do to jest jak o po co ale od za dla są przez tak już czy".split(" "),
  tr: "ve bir bu da de için ile çok daha olarak gibi ne var en ama değil olan kadar sonra mi".split(" "),
  id: "yang dan di ini itu dengan untuk dari tidak dalam akan pada juga ke ada kami anda bisa atau".split(" ")
};
/** @type {Map<string, string[]>} */
const STOP_INDEX = new Map();
for (const [code, words] of Object.entries(STOPWORDS)) {
  for (const word of words) STOP_INDEX.set(word, [...(STOP_INDEX.get(word) || []), code]);
}
/** @type {Record<string, string>} */
const LANGUAGE_NAMES = {
  en: "English",
  es: "Spanish",
  fr: "French",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  nl: "Dutch",
  sv: "Swedish",
  da: "Danish",
  pl: "Polish",
  tr: "Turkish",
  id: "Indonesian"
};
/** @type {Record<string, string>} */
const SAME_LANGUAGE = { no: "da", nb: "da", nn: "da", ms: "id", in: "id" };

/** @param {unknown[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};
/** @param {string | undefined} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
/** @param {string} tag
 * @param {string} name
 * @returns {string | null}
 */
const quotedAttr = (tag, name) => {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
};
/** @param {Record<string, string> | null} headers
 * @param {string} name
 */
const headerOf = (headers = {}, name) => {
  const all = headers || {};
  const key = Object.keys(all).find((item) => item.toLowerCase() === name);
  return key ? String(all[key] || "") : "";
};
/** @param {string} value */
const decodeFragment = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};
/** @param {string} value */
const withoutHash = (value) => {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
};
/** @param {number} count
 * @param {string} word
 */
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** @param {"critical" | "warning" | "notice"} severity
 * @param {string} title
 * @param {string} why
 * @param {string} evidence
 * @param {string} fix
 * @param {Record<string, unknown>} [extra]
 */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

/** @param {string} [html] */
export function jsonLdEscapeProblems(html = "") {
  /** @type {string[]} */
  const problems = [];
  const blocks = [
    ...String(html).matchAll(/<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)
  ].slice(0, 20);
  blocks.forEach((match, position) => {
    const raw = (match[1] || "").trim();
    const block = `block ${position + 1}`;
    if (/^[[{]\s*&(?:quot|#34|#x22);/i.test(raw)) {
      problems.push(`${block} is HTML-escaped (starts with ${raw.slice(0, 8)}), so it isn't valid JSON`);
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    /** @type {string[]} */
    const strings = [];
    /** @param {unknown} value */
    const visit = (value) => {
      if (strings.length > 2000) return;
      if (typeof value === "string") strings.push(value);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(parsed);
    const entity = strings.find((value) => ENTITY_IN_VALUE.test(value));
    if (entity) {
      const shown = entity.match(ENTITY_IN_VALUE)?.[0];
      problems.push(`${block} has the HTML entity ${shown} in "${entity.slice(0, 60)}"`);
      return;
    }
    const doubled = strings.find((value) => /\\u[0-9a-f]{4}|\\\/|\\"/i.test(value));
    if (doubled) problems.push(`${block} is escaped twice ("${doubled.slice(0, 60)}")`);
  });
  return problems;
}

export function microdataTypes(markup = "") {
  return [
    ...new Set(
      [...String(markup).matchAll(/\bitemtype\s*=\s*["']([^"']+)["']/gi)].flatMap((match) =>
        match[1]
          .split(/\s+/)
          .map((value) => value.match(/schema\.org\/([A-Za-z]+)/)?.[1] || "")
          .filter(Boolean)
      )
    )
  ].slice(0, 30);
}

/** @param {string} markup
 * @param {RegExp} pattern
 * @returns {string[]}
 */
function elementRegions(markup, pattern) {
  const regions = [];
  const opener = /<([a-z][a-z0-9-]*)\b[^>]*>/gi;
  let match;
  let consumedUntil = 0;
  while ((match = opener.exec(markup)) && regions.length < 50) {
    if (match.index < consumedUntil) continue;
    const tag = match[0];
    const label = `${quotedAttr(tag, "class") || ""} ${quotedAttr(tag, "id") || ""}`;
    if (!pattern.test(label)) continue;
    const name = match[1].toLowerCase();
    const scan = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
    scan.lastIndex = opener.lastIndex;
    let depth = 1;
    let end = markup.length;
    let inner;
    while ((inner = scan.exec(markup))) {
      depth += inner[1] ? -1 : inner[0].endsWith("/>") ? 0 : 1;
      if (depth === 0) {
        end = inner.index;
        break;
      }
    }
    regions.push(markup.slice(opener.lastIndex, end));
    consumedUntil = end;
  }
  return regions;
}

export function isAffiliateLink(href = "") {
  let url;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  if (AFFILIATE_HOSTS.test(url.hostname)) return true;
  if (/(?:^|\.)amazon\.[a-z.]+$/i.test(url.hostname) && url.searchParams.has("tag")) return true;
  return [...url.searchParams.keys()].some((key) => AFFILIATE_PARAMS.test(key));
}

/** @param {unknown} markup */
const anchorsIn = (markup) => [...String(markup).matchAll(/<a\b[^>]*>/gi)].map((match) => match[0]);

/** @param {string} tag
 * @param {string} base
 * @param {string} origin
 * @returns {string}
 */
function externalHref(tag, base, origin) {
  const href = quotedAttr(tag, "href");
  if (!href) return "";
  try {
    const url = new URL(href.trim(), base);
    return /^https?:$/.test(url.protocol) && url.origin !== origin ? url.href : "";
  } catch {
    return "";
  }
}

export function technicalFacts(html = "", markup = "", base = "") {
  let origin = "";
  try {
    origin = new URL(base).origin;
  } catch {
    origin = "";
  }
  const ids = new Set();
  for (const match of String(markup).matchAll(
    /<[a-z][a-z0-9-]*\b[^>]*\sid\s*=\s*(?:["']([^"']+)["']|([^\s"'=<>`]+))/gi
  )) {
    if (ids.size >= MAX_IDS) break;
    ids.add(match[1] ?? match[2]);
  }
  for (const match of String(markup).matchAll(/<a\b[^>]*\sname\s*=\s*(?:["']([^"']+)["']|([^\s"'=<>`]+))/gi)) {
    if (ids.size >= MAX_IDS) break;
    ids.add(match[1] ?? match[2]);
  }
  const fragmentLinks = [];
  const anchors = anchorsIn(markup);
  for (const tag of anchors) {
    if (fragmentLinks.length >= MAX_FRAGMENT_LINKS) break;
    const href = quotedAttr(tag, "href");
    if (!href || !href.includes("#")) continue;
    let url;
    try {
      url = new URL(href.trim(), base);
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    const fragment = decodeFragment(url.hash.slice(1));
    if (!fragment || /^(?:top$|!|\/|:~:)/i.test(fragment) || /[=&]/.test(fragment)) continue;
    url.hash = "";
    fragmentLinks.push({ target: url.href, fragment });
  }
  const unmarkedComments = elementRegions(markup, COMMENT_REGION)
    .flatMap(anchorsIn)
    .filter((tag) => !/\b(?:ugc|nofollow|sponsored)\b/i.test(quotedAttr(tag, "rel") || ""))
    .map((tag) => externalHref(tag, base, origin))
    .filter(Boolean);
  const unmarkedPaid = anchors
    .filter((tag) => !/\b(?:sponsored|nofollow)\b/i.test(quotedAttr(tag, "rel") || ""))
    .map((tag) => externalHref(tag, base, origin))
    .filter((href) => href && isAffiliateLink(href));
  return {
    jsonLdEscaping: jsonLdEscapeProblems(html).slice(0, 5),
    microdataTypes: microdataTypes(markup),
    ids: [...ids],
    fragmentLinks,
    hashRoutes: hashRoutesIn(
      anchors.map((tag) => quotedAttr(tag, "href")),
      base
    ),
    speculation: hasSpeculationRules(html),
    unmarkedComments: [...new Set(unmarkedComments)].slice(0, 10),
    unmarkedCommentCount: unmarkedComments.length,
    unmarkedPaid: [...new Set(unmarkedPaid)].slice(0, 10),
    unmarkedPaidCount: unmarkedPaid.length,
    signals: siteSignalFacts(html, markup, base)
  };
}

export function detectLanguage(text = "") {
  const words = String(text)
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  if (words.length < MIN_LANGUAGE_WORDS) return null;
  const counts = Object.fromEntries(Object.keys(STOPWORDS).map((code) => [code, 0]));
  for (const word of words) for (const code of STOP_INDEX.get(word) || []) counts[code] += 1;
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const [[code, best], [, second]] = ranked;
  if (best / words.length < 0.08 || best < second * 1.8) return null;
  return code;
}

export function primaryLanguage(code = "") {
  const primary = String(code || "")
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  return SAME_LANGUAGE[primary] || primary;
}

export function paginationOf(value = "") {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  for (const [key, raw] of url.searchParams) {
    if (!PAGINATION_PARAMS.test(key) || !/^\d+$/.test(raw)) continue;
    const page = Number(raw);
    if (page < 2) return null;
    const first = new URL(url.href);
    first.searchParams.delete(key);
    first.hash = "";
    const firstExplicit = new URL(first.href);
    firstExplicit.searchParams.set(key, "1");
    return { page, firstUrls: [first.href, firstExplicit.href] };
  }
  const path = url.pathname.match(/^(.*?)\/(?:page|p|seite|pagina)\/(\d+)\/?$/i);
  if (path && Number(path[2]) >= 2) {
    const first = new URL(url.href);
    first.pathname = `${path[1]}/`;
    first.hash = "";
    const bare = new URL(first.href);
    bare.pathname = path[1] || "/";
    return { page: Number(path[2]), firstUrls: [first.href, bare.href] };
  }
  return null;
}

const comparable = (value = "") => withoutHash(value).replace(/\/$/, "");

/** @param {AuditPage} page
 * @param {string} url
 * @returns {string}
 */
function selfHreflang(page, url) {
  const tags = page.rendered?.hreflangs?.length ? page.rendered.hreflangs : page.static?.hreflangs || [];
  const own = comparable(url);
  return tags.find((tag) => comparable(tag.href) === own && tag.hreflang !== "x-default")?.hreflang || "";
}

/** @param {ParitySample[]} [samples] */
export function dynamicServingWithoutVary(samples = []) {
  return samples.filter((sample) => {
    const vary = `${sample.vary?.desktop || ""},${sample.vary?.mobile || ""}`;
    if (/user-agent|\*/i.test(vary)) return false;
    const sizes = [sample.bytes?.desktop || 0, sample.bytes?.mobile || 0];
    const bigger = Math.max(...sizes);
    const sizeGap = bigger > 0 ? Math.abs(sizes[0] - sizes[1]) / bigger : 0;
    const desktop = sample.desktop || {};
    const mobile = sample.mobile || {};
    return (
      sizeGap > DYNAMIC_SIZE_GAP ||
      (desktop.title || "") !== (mobile.title || "") ||
      (desktop.viewport || "") !== (mobile.viewport || "")
    );
  });
}

/** @param {{ pages?: AuditPage[], conditionalProbe?: ConditionalProbe | null, parity?: ParitySample[] }} [input] */
export function technicalFindings({ pages = [], conditionalProbe = null, parity = [] } = {}) {
  const findings = [];
  const html = pages.filter((page) => page.isHtml !== false && page.static);
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);
  /** @param {AuditPage[]} picked */
  const where = (picked) => listed(picked.map(label));
  /** @param {AuditPage} page
   * @returns {TechnicalFacts}
   */
  const facts = (page) => page.static?.hygiene?.technical || {};
  /** @param {AuditPage} page */
  const urlOf = (page) => page.rendered?.finalUrl || page.finalUrl || page.url || "";

  const escaped = html.filter((page) => facts(page).jsonLdEscaping?.length);
  if (escaped.length)
    findings.push(
      finding(
        "warning",
        "Structured data is over-escaped",
        "JSON-LD is read as raw JSON, so HTML entities like &amp; or text escaped twice reach Google as literal characters. Names, prices and URLs then show wrongly in rich results, or the whole block fails to parse.",
        `${listed(escaped.map((page) => `${label(page)}: ${facts(page).jsonLdEscaping?.[0]}`))}.`,
        "Print JSON-LD with a JSON encoder (json_encode, JSON.stringify) and don't pass it through an HTML escaper as well. Inside the script tag an ampersand stays a plain &.",
        { source: "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data" }
      )
    );

  const doubled = html
    .map((page) => {
      const jsonLd = new Set(page.static?.schemaTypes || []);
      const types = (facts(page).microdataTypes || []).filter(
        (type) => jsonLd.has(type) && !GENERIC_SCHEMA_TYPES.has(type)
      );
      return { page, types };
    })
    .filter((item) => item.types.length);
  if (doubled.length)
    findings.push(
      finding(
        "notice",
        "The same entity is marked up twice, in JSON-LD and microdata",
        "When a theme adds microdata and a plugin adds JSON-LD for the same thing, Google sees two separate items. Their prices, ratings or names often disagree, which can cost the rich result.",
        `${listed(doubled.map((item) => `${label(item.page)} (${item.types.join(", ")})`))}.`,
        "Keep one format, usually JSON-LD. Remove the itemscope, itemtype and itemprop attributes for that type from the template, or merge both into one item that shares an @id.",
        { source: "https://developers.google.com/search/docs/appearance/structured-data/sd-policies" }
      )
    );

  const idsByUrl = new Map();
  for (const page of html) {
    if ((page.static?.wordCount || 0) < MIN_ANCHOR_TARGET_WORDS) continue;
    const ids = new Set(facts(page).ids || []);
    for (const alias of [page.url, page.finalUrl, page.rendered?.finalUrl].filter(Boolean))
      idsByUrl.set(comparable(alias), ids);
  }
  const brokenAnchors = [];
  for (const page of html) {
    for (const link of facts(page).fragmentLinks || []) {
      const ids = idsByUrl.get(comparable(link.target));
      if (!ids || ids.has(link.fragment)) continue;
      const sameDocument = comparable(link.target) === comparable(urlOf(page));
      brokenAnchors.push({
        page,
        text: sameDocument ? `#${link.fragment}` : `${pathOf(link.target)}#${link.fragment}`
      });
    }
  }
  if (brokenAnchors.length) {
    const pagesWith = [...new Set(brokenAnchors.map((item) => item.page))];
    findings.push(
      finding(
        "notice",
        "Links jump to #anchors that don't exist",
        "A link to #section scrolls to the element with that id. When no element has it, visitors land at the top of the page instead, and Google can't use the anchor as a jump link in results.",
        `${plural(brokenAnchors.length, "link")} on ${where(pagesWith)}: ${listed(brokenAnchors.map((item) => `${label(item.page)} → ${item.text}`))}.`,
        "Add the missing id to the section the link means (id must match exactly, including case), or point the link at an id that exists.",
        { effort: "5-15 min", source: "https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/id" }
      )
    );
  }

  const mismatched = [];
  for (const page of html) {
    const text = page.rendered?.bodyText || page.static?.bodyText || "";
    const detected = detectLanguage(text);
    if (!detected) continue;
    const declared = page.rendered?.lang || page.static?.lang || "";
    if (declared && !(primaryLanguage(declared) in STOPWORDS)) continue;
    const hreflang = selfHreflang(page, urlOf(page));
    const wrong = [
      declared && primaryLanguage(declared) !== detected ? `lang="${declared}"` : "",
      hreflang && primaryLanguage(hreflang) !== detected ? `hreflang="${hreflang}"` : ""
    ].filter(Boolean);
    if (wrong.length) mismatched.push({ page, detected, wrong });
  }
  if (mismatched.length)
    findings.push(
      finding(
        "warning",
        "Page text is in a different language than lang or hreflang says",
        "Google works out a page's language from its visible text and uses hreflang to pick which version to show where. When the tags disagree with the text, the wrong version can show in a country, and screen readers read the text with the wrong voice.",
        `${listed(mismatched.map((item) => `${label(item.page)} reads as ${LANGUAGE_NAMES[item.detected]} but says ${item.wrong.join(" and ")}`))}.`,
        "Set <html lang> and the page's own hreflang to the language the text is written in. If the page should be in that language, translate the text instead.",
        { source: "https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites" }
      )
    );

  const paged = html
    .map((page) => {
      const pagination = paginationOf(urlOf(page));
      const canonical = page.rendered?.canonical || page.static?.canonical || "";
      return { page, pagination, canonical };
    })
    .filter(
      ({ pagination, canonical }) =>
        pagination && canonical && pagination.firstUrls.some((first) => comparable(first) === comparable(canonical))
    );
  if (paged.length)
    findings.push(
      finding(
        "warning",
        "Paginated pages point their canonical at page 1",
        "Page 2 and later list different items than page 1. A canonical to page 1 tells Google to drop them, so the products or posts only linked from deeper pages may never be found or indexed.",
        `${listed(paged.map(({ page, canonical }) => `${label(page)} → ${pathOf(canonical)}`))}.`,
        "Give each paginated page a canonical to itself (page 2 to page 2). Keep normal links between the pages so Google can follow them.",
        {
          source:
            "https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading"
        }
      )
    );

  const comments = html.filter((page) => (facts(page).unmarkedCommentCount || 0) > 0);
  const paid = html.filter((page) => (facts(page).unmarkedPaidCount || 0) > 0);
  if (comments.length || paid.length)
    findings.push(
      finding(
        "warning",
        "Comment and paid links aren't marked ugc or sponsored",
        "Google asks sites to mark links that visitors add (comments, forums) with rel=ugc and links that pay you (affiliate, sponsored) with rel=sponsored. Unmarked paid links can be treated as link schemes and lead to a manual action, and unmarked comment links attract spam.",
        [
          comments.length
            ? `${plural(
                comments.reduce((sum, page) => sum + (facts(page).unmarkedCommentCount || 0), 0),
                "comment link"
              )} without rel=ugc on ${where(comments)}, e.g. ${facts(comments[0]).unmarkedComments?.[0]}`
            : "",
          paid.length
            ? `${plural(
                paid.reduce((sum, page) => sum + (facts(page).unmarkedPaidCount || 0), 0),
                "affiliate link"
              )} without rel=sponsored on ${where(paid)}, e.g. ${facts(paid[0]).unmarkedPaid?.[0]}`
            : ""
        ]
          .filter(Boolean)
          .join("; ") + ".",
        'Add rel="ugc" to links inside comments (most CMSs have a setting for it) and rel="sponsored" to affiliate and paid links. rel="nofollow" also satisfies Google, but the specific value says more.',
        { source: "https://developers.google.com/search/docs/crawling-indexing/qualify-outbound-links" }
      )
    );

  if (conditionalProbe?.url) {
    const { etag, lastModified, status } = conditionalProbe;
    if ((etag || lastModified) && status === 200)
      findings.push(
        finding(
          "notice",
          "Server ignores conditional requests and never answers 304",
          "Your pages send an ETag or Last-Modified header, but repeating the request with it still downloads the full page. Google's crawlers then fetch every unchanged page in full, which wastes crawl budget.",
          `${pathOf(conditionalProbe.url)} sent ${etag ? `ETag ${etag}` : `Last-Modified ${lastModified}`}, and a repeat request with ${etag ? "If-None-Match" : "If-Modified-Since"} got HTTP 200 instead of 304.`,
          "Make the server or CDN compare If-None-Match with the current ETag (or If-Modified-Since with Last-Modified) and answer 304 Not Modified with no body when they match.",
          { source: "https://developers.google.com/search/docs/crawling-indexing/http-caching" }
        )
      );
  }

  const varying = dynamicServingWithoutVary(parity);
  if (varying.length)
    findings.push(
      finding(
        "warning",
        "Different HTML for phones without a Vary: User-Agent header",
        "Your server sends different HTML to phones and desktops from the same URL. Without Vary: User-Agent, caches and CDNs can hand the desktop HTML to phones, or the phone HTML to Googlebot desktop.",
        `${listed(varying.map((sample) => pathOf(sample.url)))} served different HTML to a phone and a desktop browser, and neither answer sent Vary: User-Agent.`,
        "Add Vary: User-Agent to responses that change by device, or move to one responsive page for every device.",
        {
          effort: "15-45 min",
          source:
            "https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing"
        }
      )
    );

  findings.push(...frameworkFindings({ pages }));
  return findings;
}

/** @param {Record<string, string> | null} [headers] @returns {{ etag: string, lastModified: string, request: Record<string, string> | null }} */
export function conditionalRequestHeaders(headers = {}) {
  const etag = headerOf(headers, "etag");
  const lastModified = headerOf(headers, "last-modified");
  if (etag) return { etag, lastModified, request: { "if-none-match": etag } };
  if (lastModified) return { etag, lastModified, request: { "if-modified-since": lastModified } };
  return { etag, lastModified, request: null };
}

/** @param {(AuditPage | null | undefined)[]} [pages] */
export function compactTechnicalFacts(pages = []) {
  for (const page of pages) {
    const technical = page?.static?.hygiene?.technical;
    if (!technical) continue;
    delete technical.ids;
    delete technical.fragmentLinks;
  }
}
