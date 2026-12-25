import { classifyPage } from "./competitor-playbook.js";
import { contentTokens } from "./aeo-signals.js";
import { countWords } from "./word-count.js";

const PASSAGE_LIMIT = 25;
const PASSAGE_CHARS = 1500;
const PRONOUN_OPENER = /^(it|this|that|these|those|they|them|he|she|we|its|their|there)\b/i;
const QUESTION_LEAD =
  /^(what|how|why|when|where|who|which|can|does|do|is|are|should|will)\s+(is|are|does|do|can|to|the|a|an)?\s*/i;
const TLDR =
  /\b(tl;?\s?dr|key[-_ ]?takeaways?|at[-_ ]a[-_ ]glance|in[-_ ]short|quick[-_ ]answer|the[-_ ]short[-_ ]answer|summary)\b/i;
const TOC_MARK = /\b(toc|table-of-contents|table_of_contents)\b/i;

export const CITABILITY_LIMITS = Object.freeze({ minWords: 120, maxWords: 180, weakScore: 50 });

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {{ heading?: string, level?: string, text?: string, words?: number }} Passage */
/** @typedef {{ url?: string, title?: string }} SerpHit */
/** @typedef {{ status?: string, keywords?: { keyword?: string, position: number, url?: string, top?: SerpHit[] }[] }} RankTracking */

/** @param {unknown} html */
const textOf = (html) =>
  String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&rsquo;|&apos;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&(?!amp;)[a-z#0-9]+;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** @param {string} tag
 * @param {string} name */
const attrOf = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] || "";

const LINK_LIST_SHARE = 0.6;
const INTERACTIVE = /<(input|textarea|select|button|output)\b/i;

/** @param {string} markup
 * @param {number} index */
function insideLink(markup, index) {
  const before = markup.slice(0, index).toLowerCase();
  const opened = Math.max(before.lastIndexOf("<a "), before.lastIndexOf("<a>"), before.lastIndexOf("<a\n"));
  return opened > before.lastIndexOf("</a>");
}

/** @param {string} markup */
function passageParts(markup) {
  const starts = [...markup.matchAll(/<h[23]\b/gi)]
    .map((match) => match.index)
    .filter((index) => !insideLink(markup, index));
  return starts.map((start, position) => markup.slice(start, starts[position + 1] ?? markup.length));
}

/** @param {string} markup
 * @param {number} words */
function linkShare(markup, words) {
  const linked = [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((match) => textOf(match[1])).join(" ");
  const linkedWords = countWords(linked);
  return words ? linkedWords / words : 0;
}

export function staticContentSignals(contentMarkup = "", pageMarkup = contentMarkup) {
  const markup = String(contentMarkup);
  const whole = String(pageMarkup);
  const passages = [];
  for (const part of passageParts(markup)) {
    const heading = part.match(/^<(h[23])\b[^>]*>([\s\S]*?)<\/\1>/i);
    if (!heading) continue;
    const bodyMarkup = part.slice(heading[0].length);
    const text = textOf(bodyMarkup).slice(0, PASSAGE_CHARS);
    const words = countWords(text);
    if (!words || INTERACTIVE.test(bodyMarkup) || linkShare(bodyMarkup, words) >= LINK_LIST_SHARE) continue;
    passages.push({ heading: textOf(heading[2]).slice(0, 160), level: heading[1].toLowerCase(), text, words });
    if (passages.length >= PASSAGE_LIMIT) break;
  }
  const headingTexts = [...markup.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].map((match) => textOf(match[1]));
  const marked = [...whole.matchAll(/<[a-z][^>]*\s(?:class|id)\s*=\s*["']([^"']*)["'][^>]*>/gi)].map(
    (match) => match[1]
  );
  const anchors = [...whole.matchAll(/<a\b[^>]*href\s*=\s*["']#([^"']+)["']/gi)].length;
  const lead = textOf(markup.slice(0, Math.max(2000, Math.floor(markup.length * 0.3))));
  return {
    passages,
    tldr:
      headingTexts.some((text) => TLDR.test(text)) ||
      marked.some((value) => /tl-?dr|key-?takeaways?|summary-box|at-a-glance/i.test(value)) ||
      /^(tl;?dr|key takeaways)\b/im.test(lead) ||
      /\b(tl;dr|key takeaways)\s*:/i.test(lead),
    toc:
      marked.some((value) => TOC_MARK.test(value)) ||
      [...whole.matchAll(/<(h[1-6]|p|strong|div|span|summary)\b[^>]*>([^<]{4,40})</gi)].some((match) =>
        /^\s*(table of contents|contents|on this page|in this article)\s*$/i.test(match[2])
      ) ||
      anchors >= 3,
    time: (markup.match(/<time\b/gi) || []).length,
    article: (markup.match(/<article\b/gi) || []).length,
    cite: (markup.match(/<cite\b/gi) || []).length,
    affiliateLinks: [...markup.matchAll(/<a\b[^>]*>/gi)]
      .map((match) => ({ href: attrOf(match[0], "href"), rel: attrOf(match[0], "rel") }))
      .filter((link) => isAffiliateLink(link.href, link.rel))
      .slice(0, 20)
      .map((link) => link.href.slice(0, 200))
  };
}

const AFFILIATE_HOSTS =
  /(^|\.)(amzn\.to|amzn\.com|shareasale\.com|awin1\.com|anrdoezrs\.net|jdoqocy\.com|tkqlhce\.com|dpbolvw\.net|kqzyfj\.com|linksynergy\.com|click\.linksynergy\.com|impact\.com|sjv\.io|pxf\.io|go\.skimresources\.com|skimresources\.com|prf\.hn|partnerize\.com|clickbank\.net|hop\.clickbank\.net|avantlink\.com|pepperjamnetwork\.com|rstyle\.me|shopstyle\.it|howl\.me|geni\.us)$/i;

export function isAffiliateLink(href = "", rel = "") {
  if (/\bsponsored\b/i.test(rel)) return true;
  try {
    const url = new URL(href);
    if (AFFILIATE_HOSTS.test(url.hostname)) return true;
    if (/amazon\./i.test(url.hostname) && url.searchParams.has("tag")) return true;
    return (
      /^\/(go|recommends|out|refer|aff|affiliate)\/[^/]+/i.test(url.pathname) && url.pathname.split("/").length <= 4
    );
  } catch {
    return false;
  }
}

export const AFFILIATE_DISCLOSURE =
  /\b(affiliate (links?|commission|partner)|we (may )?earn (a )?(small )?commission|as an amazon associate|paid links?|commission (if|when) you (buy|purchase)|we may receive (a )?(compensation|commission)|this (post|page|article) contains affiliate)\b/i;

/** @param {unknown} text */
const firstSentence = (text) => String(text).split(/(?<=[.!?])\s+|(?<=[。！？])/)[0] || "";

/** @param {unknown} heading */
function headingSubject(heading) {
  return String(heading)
    .replace(/[?:!.]+$/, "")
    .replace(QUESTION_LEAD, "")
    .trim();
}

/** @param {Passage} [passage] */
export function passageCitability(passage = {}) {
  const sentence = firstSentence(passage.text);
  const headingWords = contentTokens(headingSubject(passage.heading));
  const sentenceWords = new Set(contentTokens(sentence));
  const answersHeading =
    headingWords.length > 0 &&
    headingWords.filter((word) => sentenceWords.has(word)).length >= Math.min(2, headingWords.length) &&
    !/\?$/.test(sentence);
  const words = Number(passage.words) || 0;
  const lengthPoints =
    words >= CITABILITY_LIMITS.minWords && words <= CITABILITY_LIMITS.maxWords
      ? 25
      : words >= 80 && words <= 240
        ? 12
        : 0;
  const pronoun = PRONOUN_OPENER.test(sentence.trim());
  const facts =
    /\d/.test(String(passage.text)) ||
    /\b(according to|source:|study|survey|report(ed)? by|data from)\b/i.test(String(passage.text));
  const score = (answersHeading ? 30 : 0) + lengthPoints + (pronoun ? 0 : 20) + (facts ? 25 : 0);
  const fixes = [];
  if (!answersHeading) fixes.push("open with a sentence that answers the heading in its own words");
  if (!lengthPoints || lengthPoints < 25)
    fixes.push(
      words < CITABILITY_LIMITS.minWords
        ? `add detail to reach ${CITABILITY_LIMITS.minWords}-${CITABILITY_LIMITS.maxWords} words`
        : `split it into blocks of ${CITABILITY_LIMITS.minWords}-${CITABILITY_LIMITS.maxWords} words`
    );
  if (pronoun) fixes.push(`name the subject instead of starting with "${sentence.trim().split(/\s+/)[0]}"`);
  if (!facts) fixes.push("add a number, date or named source");
  const subject = headingSubject(passage.heading);
  const rewrite =
    pronoun && subject
      ? sentence.trim().replace(PRONOUN_OPENER, subject.charAt(0).toUpperCase() + subject.slice(1))
      : !answersHeading && subject
        ? `${subject.charAt(0).toUpperCase() + subject.slice(1)} is … (state the answer here, then the detail below).`
        : "";
  return { score, answersHeading, words, pronoun, facts, fixes, rewrite: rewrite.slice(0, 240) };
}

const INTENT_FAMILIES = {
  informational: new Set(["glossary", "guide", "blog", "docs"]),
  comparison: new Set(["alternatives", "comparison"]),
  transactional: new Set(["product", "tool", "template", "integration"]),
  local: new Set(["location"])
};
/** @type {Record<string, string>} */
export const INTENT_LABELS = {
  informational: "guides and articles",
  comparison: "comparisons and alternatives lists",
  transactional: "product, pricing and tool pages",
  local: "location pages"
};

/** @param {string} url
 * @param {string} [title] */
export function intentOf(url, title = "") {
  const type = classifyPage(url, title);
  for (const [family, types] of Object.entries(INTENT_FAMILIES)) if (types.has(type)) return { type, family };
  return { type, family: "" };
}

/** @param {RankTracking | null | undefined} tracking
 * @param {AuditPage[]} [pages]
 * @param {number} [limit] */
export function intentMismatches(tracking, pages = [], limit = 20) {
  if (tracking?.status !== "ready") return [];
  const titles = new Map();
  for (const page of pages) {
    const title = page.rendered?.title || page.static?.title || "";
    for (const url of [page.url, page.finalUrl]) if (url) titles.set(String(url).replace(/\/+$/, ""), title);
  }
  const out = [];
  for (const row of tracking.keywords || []) {
    if (!(row.position > 0) || !row.url) continue;
    const results = /** @type {(SerpHit & { url: string })[]} */ (
      (row.top || []).filter((hit) => hit.url && hit.url !== row.url)
    );
    const families = new Map();
    let classified = 0;
    for (const hit of results) {
      const { family } = intentOf(hit.url, hit.title);
      if (!family) continue;
      classified += 1;
      families.set(family, (families.get(family) || 0) + 1);
    }
    if (classified < 4) continue;
    const [dominant, count] = [...families].sort((a, b) => b[1] - a[1])[0];
    if (count / classified < 0.6) continue;
    const own = intentOf(row.url, titles.get(String(row.url).replace(/\/+$/, "")) || "");
    if (!own.family || own.family === dominant) continue;
    out.push({
      keyword: row.keyword,
      position: row.position,
      url: row.url,
      ownIntent: own.family,
      serpIntent: dominant,
      share: Math.round((count / classified) * 100)
    });
  }
  return out.sort((a, b) => a.position - b.position).slice(0, limit);
}
