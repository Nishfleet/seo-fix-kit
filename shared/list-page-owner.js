import { pageText } from "./ai-visibility-depth.js";

const AFFILIATE_HOSTS =
  /(?:^|\.)(?:amzn\.to|shareasale\.com|awin1\.com|anrdoezrs\.net|jdoqocy\.com|tkqlhce\.com|dpbolvw\.net|kqzyfj\.com|partnerstack\.com|impact\.com|sjv\.io|pxf\.io|go2cloud\.org|linksynergy\.com|avantlink\.com|skimresources\.com|clickbank\.net|tapfiliate\.com|refersion\.com|rewardful\.com)$/i;
const AFFILIATE_PATH = /\/(?:go|recommends|refer|out|visit|aff)\/[\w-]+/i;
const AFFILIATE_QUERY =
  /[?&](?:aff(?:iliate)?(?:_?id)?|ref(?:id|_id)?|via|fpr|irclickid|partner(?:_?id)?|utm_medium=affiliate)=/i;
const AFFILIATE_NOTE =
  /\b(?:we|i|they|this (?:site|page|post)) (?:may |might )?(?:earn|receive|get) (?:a |an )?(?:small )?(?:commission|referral fee|affiliate)|\baffiliate (?:links?|disclosure|commission)|\bat no (?:extra|additional) cost to you\b/i;
const SPONSORED_NOTE =
  /\b(?:sponsored (?:by|post|placement|listing)|paid (?:placement|listing|partnership)|featured partner|this post is sponsored)\b/i;
const AD_SCRIPTS =
  /(?:adsbygoogle|googlesyndication\.com|doubleclick\.net|googletag\.cmd|scripts\.mediavine\.com|ads\.adthrive\.com|raptive\.com|ezojs\.com|ezoic\.net|carbonads\.com|buysellads\.com)/i;

/** @param {string} value @param {number} max */
const tidy = (value, max = 80) =>
  String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&(?!amp;)[a-z]+;|&#\d+;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {any} node @returns {string} */
function ldAuthor(node) {
  if (!node || typeof node !== "object") return "";
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = ldAuthor(item);
      if (found) return found;
    }
    return "";
  }
  const author = Array.isArray(node.author) ? node.author[0] : node.author;
  if (author) {
    const name = typeof author === "string" ? author : author.name;
    if (typeof name === "string" && name.trim()) return name;
  }
  return ldAuthor(node["@graph"]);
}

/** @param {string} html @returns {string} who the page says wrote it: structured data, the author meta tag, a
 * rel="author" link or a "By …" byline near the top */
function writerOf(html) {
  for (const match of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const name = ldAuthor(JSON.parse(match[1]));
      if (name) return tidy(name);
    } catch {
      continue;
    }
  }
  const meta =
    html.match(/<meta[^>]+name=["']author["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']author["']/i);
  if (meta && !/^https?:/i.test(meta[1])) return tidy(meta[1]);
  const link = html.match(/<a[^>]+rel=["'][^"']*\bauthor\b[^"']*["'][^>]*>([\s\S]{1,200}?)<\/a>/i);
  if (link && tidy(link[1])) return tidy(link[1]);
  const byline = pageText(html.slice(0, 60_000)).match(
    /\b[Bb]y ([A-Z][\p{L}'’-]+(?: [A-Z][\p{L}'’.-]+){0,3})(?=\s*(?:[|·•,–—-]|\bon\b|\bupdated\b|\bpublished\b|\d|$))/u
  );
  return byline ? tidy(byline[1]) : "";
}

/** @param {string} html @param {string} pageUrl @returns {number} links on the page that look like affiliate links */
function affiliateLinks(html, pageUrl) {
  const own = URL.canParse(pageUrl) ? new URL(pageUrl).hostname.replace(/^www\./, "") : "";
  let count = 0;
  for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = match[1];
    const href = attrs.match(/href=["']([^"']+)["']/i)?.[1] || "";
    if (/rel=["'][^"']*\bsponsored\b/i.test(attrs)) {
      count += 1;
      continue;
    }
    let url;
    try {
      url = new URL(href.replace(/&amp;/g, "&"), pageUrl || "https://invalid.example/");
    } catch {
      continue;
    }
    const host = url.hostname.replace(/^www\./, "");
    const external = host !== own;
    if (AFFILIATE_HOSTS.test(host)) count += 1;
    else if (external && AFFILIATE_QUERY.test(url.search)) count += 1;
    else if (external && (host === "amazon.com" || host.endsWith(".amazon.com")) && url.searchParams.has("tag"))
      count += 1;
    else if (!external && AFFILIATE_PATH.test(url.pathname)) count += 1;
  }
  return count;
}

export const EARNS_LABELS = Object.freeze({
  affiliate: "affiliate links",
  sponsored: "paid placements",
  ads: "display ads"
});

/** @description Who wrote a cited "best X" list and how the page makes money, read from its HTML, so a pitch can go
 * to a named writer and offer what the page lives on: an affiliate program, a paid spot, or simply a better entry.
 * @param {string} html @param {string} [pageUrl]
 * @returns {{ writer: string | null, earns: Array<"affiliate" | "sponsored" | "ads"> }} */
export function listPageOwner(html, pageUrl = "") {
  const source = String(html || "");
  const text = pageText(source);
  const earns = /** @type {Array<"affiliate" | "sponsored" | "ads">} */ ([]);
  if (affiliateLinks(source, pageUrl) >= 2 || AFFILIATE_NOTE.test(text)) earns.push("affiliate");
  if (SPONSORED_NOTE.test(text)) earns.push("sponsored");
  if (AD_SCRIPTS.test(source)) earns.push("ads");
  return { writer: writerOf(source) || null, earns };
}

/** @param {{ writer?: string | null, earns?: string[] }} page @returns {string} one line for the list row and the
 * pitch: "by Jane Doe · earns from affiliate links", or "" when neither is known */
export function listOwnerText(page = {}) {
  const earns = (page.earns || [])
    .map((key) => EARNS_LABELS[/** @type {keyof typeof EARNS_LABELS} */ (key)])
    .filter(Boolean);
  const parts = [
    ...(page.writer ? [`by ${page.writer}`] : []),
    ...(earns.length
      ? [`earns from ${earns.length > 1 ? `${earns.slice(0, -1).join(", ")} and ${earns.at(-1)}` : earns[0]}`]
      : [])
  ];
  return parts.join(" · ");
}

/** @param {{ writer?: string | null, earns?: string[] }} page @returns {string} a sentence for the pitch job: who to
 * write to, and what the page lives on, so the ask fits it; "" when neither is known */
export function listOwnerPitchHint(page = {}) {
  const earns = page.earns || [];
  const who = page.writer ? `${page.writer} writes it` : "";
  const offer = earns.includes("affiliate")
    ? "it earns from affiliate links, so offer your affiliate or partner program if you have one"
    : earns.includes("sponsored")
      ? "it sells paid placements, which answers seldom name first, so lead with proof rather than a fee"
      : "";
  const line = [who, offer].filter(Boolean).join(", and ");
  return line ? ` ${line[0].toUpperCase()}${line.slice(1)}.` : "";
}
