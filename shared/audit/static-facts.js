import { agentFormFacts } from "../agent-jobs.js";
import { agentToolFacts, estimateTokens, htmlToMarkdown } from "../agent-readiness.js";
import { agentHeadLinks, webmcpPageTools } from "../agent-tool-quality.js";
import { aiManipulationFacts } from "../ai-manipulation.js";
import { staticContentSignals } from "../content-signals.js";
import { detectFramework } from "../framework-detect.js";
import { stripRawTextBlocks } from "../html.js";
import { baseTagFacts, htmlHygiene } from "../hygiene-rules.js";
import { inlineSchemaJson } from "../inline-markup.js";
import { pinterestFacts } from "../pinterest.js";
import { qualityTextFacts } from "../quality-audit.js";
import { videoSourcesFromMarkup } from "../video-sources.js";
import { countWords } from "../word-count.js";

/** @typedef {import("../vertical-rules.js").JsonNode} JsonNode */

/** @type {Record<string, string>} */
const REGION_TAGS = { nav: "nav", header: "header", footer: "footer", aside: "sidebar" };

function linkRegions(markup = "") {
  return [...markup.matchAll(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    position: REGION_TAGS[match[1].toLowerCase()]
  }));
}

/** @param {string} html the raw HTML as fetched @param {string} url the address it came from @param {{ status?: number | null }} [fetchResult] */
export function extractStaticFacts(html, url, fetchResult = {}) {
  const page = new URL(url);
  const head = html.match(/<head[\s\S]*?<\/head>/i)?.[0] || "";
  const staticMarkup = stripRawTextBlocks(html, ["script", "style"]);
  const baseTag = baseTagFacts(staticMarkup, page.href);
  const base = new URL(baseTag.href);
  const withoutScripts = stripRawTextBlocks(html);
  const body = withoutScripts.match(/<body[\s\S]*?<\/body>/i)?.[0] || withoutScripts;
  const bodyText = blockText(body);
  const contentMarkup = (body.match(/<main\b[\s\S]*?<\/main>/i)?.[0] || body).replace(
    /<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi,
    ""
  );
  const leadText =
    [...contentMarkup.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => decodeEntities(stripTags(match[1])).replace(/\s+/g, " ").trim())
      .find((value) => value.split(" ").length >= 8) || "";
  const regions = linkRegions(staticMarkup);
  const links =
    /** @type {{ href: string, rawHref: string, text: string, rel: string, position: string }[]} the filters keep links with an href that parses as an http URL */ (
      [...staticMarkup.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)]
        .filter((match) => attr(match[1], "href"))
        .map((match) => ({
          href: absolute(attr(match[1], "href"), base.href),
          rawHref: attr(match[1], "href"),
          text: decodeEntities(stripTags(match[2])).replace(/\s+/g, " ").trim(),
          rel: attr(match[1], "rel") || "",
          position:
            regions.find((region) => match.index >= region.start && match.index < region.end)?.position || "content"
        }))
        .filter((link) => link.href?.startsWith("http") && URL.canParse(link.href))
    );
  const images = [...staticMarkup.matchAll(/<img\b[^>]*>/gi)].map((match) => {
    const alt = attr(match[0], "alt");
    return {
      src: absolute(attr(match[0], "src"), base.href),
      alt: alt || "",
      hasAlt: hasAttr(match[0], "alt"),
      role: attr(match[0], "role") || "",
      ariaHidden: attr(match[0], "aria-hidden") === "true",
      width: attr(match[0], "width") || null,
      height: attr(match[0], "height") || null,
      loading: (attr(match[0], "loading") || "").toLowerCase(),
      fetchpriority: (attr(match[0], "fetchpriority") || "").toLowerCase()
    };
  });
  const scripts = tagsNamed(html, "script")
    .filter((tag) => attr(tag, "src"))
    .map((tag) => ({
      src: absolute(attr(tag, "src"), base.href),
      type: attr(tag, "type") || "",
      async: hasAttr(tag, "async"),
      defer: hasAttr(tag, "defer")
    }));
  const stylesheets = tagsNamed(html, "link")
    .filter((tag) => relTokens(tag).includes("stylesheet") && attr(tag, "href"))
    .map((tag) => ({
      href: absolute(attr(tag, "href"), base.href),
      media: attr(tag, "media") || ""
    }));
  /** @param {unknown} value */
  const schemaTypesFor = (value) => {
    /** @type {unknown[]} */
    const types = [];
    /** @param {unknown} item */
    const visit = (item) => {
      if (!item || typeof item !== "object") return;
      const node = /** @type {JsonNode} */ (item);
      const type = node["@type"];
      if (Array.isArray(type)) types.push(...type.filter(Boolean));
      else if (type) types.push(type);
      for (const key of [
        "@graph",
        "itemListElement",
        "mainEntity",
        "hasPart",
        "review",
        "offers",
        "aggregateRating",
        "breadcrumb",
        "video"
      ]) {
        const child = node[key];
        if (Array.isArray(child)) child.forEach(visit);
        else visit(child);
      }
    };
    if (Array.isArray(value)) value.forEach(visit);
    else visit(value);
    return types;
  };
  /** @type {{ level: string, text: string }[]} */
  const headings = [];
  for (const match of staticMarkup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    headings.push({
      level: match[1].toLowerCase(),
      text: decodeEntities(stripTags(match[2])).replace(/\s+/g, " ").trim()
    });
  }
  const schemaResults = jsonLdBlocks(html).map((block, index) => {
    try {
      const parsed = JSON.parse(block || "{}");
      const values = Array.isArray(parsed) ? parsed : [parsed];
      return {
        index: index + 1,
        types: schemaTypesFor(parsed),
        missingContext: values.some((item) => item && !item["@context"])
      };
    } catch {
      return {
        index: index + 1,
        types: ["invalid-json"],
        error: "JSON-LD could not be parsed."
      };
    }
  });

  const afterHead = staticMarkup.slice(staticMarkup.search(/<\/head>/i) + 1 || 0);
  const bodyMarkup = /<\/head>/i.test(staticMarkup) ? afterHead : "";
  /** @param {string} markup @param {RegExp} pattern */
  const tagsIn = (markup, pattern) => [...markup.matchAll(pattern)].map((match) => match[0]);
  const canonicalPattern = /<link\b(?=[^>]*rel=["']?[^"'>]*\bcanonical\b)[^>]*>/gi;
  const descriptionPattern = /<meta\b(?=[^>]*name=["']?description\b)[^>]*>/gi;
  const robotsPattern = /<meta\b(?=[^>]*name=["']?robots\b)[^>]*>/gi;
  const headTags = {
    canonicals: tagsIn(head, canonicalPattern).map((tag) => absolute(attr(tag, "href"), base.href)),
    title: tagsIn(head, /<title\b/gi).length,
    description: tagsIn(head, descriptionPattern).length,
    robots: tagsIn(head, robotsPattern).length,
    inBody: [
      ...tagsIn(bodyMarkup, canonicalPattern).map(() => "canonical link"),
      ...tagsIn(bodyMarkup, robotsPattern).map(() => "robots meta"),
      ...tagsIn(bodyMarkup, descriptionPattern).map(() => "meta description")
    ]
  };
  const schemaJson = jsonLdBlocks(html)
    .slice(0, 20)
    .map((block) => (block || "").slice(0, 50_000));

  return {
    source: "static-html",
    finalUrl: url,
    status: fetchResult.status || null,
    title: decodeEntities(stripTags(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "")),
    description: meta(head, "name", "description"),
    generator: meta(head, "name", "generator"),
    robots: metaAll(head, "name", "robots"),
    aiManipulation: aiManipulationFacts(html, url),
    botRobots: {
      googlebot: metaAll(head, "name", "googlebot"),
      "googlebot-news": metaAll(head, "name", "googlebot-news"),
      bingbot: metaAll(head, "name", "bingbot")
    },
    canonical: absolute(linkRel(head, "canonical"), base.href),
    lang: attr(tagsNamed(html, "html")[0], "lang"),
    viewport: meta(head, "name", "viewport"),
    charset:
      html.match(/<meta\b[^>]*charset=["']?([^"'\s/>]+)/i)?.[1] ||
      (meta(head, "http-equiv", "content-type") || "").match(/charset=([^;]+)/i)?.[1] ||
      null,
    doctype: html.trimStart().toLowerCase().startsWith("<!doctype html") ? "html" : null,
    hreflangs: tagsNamed(head, "link")
      .filter((tag) => relTokens(tag).includes("alternate") && attr(tag, "hreflang") && attr(tag, "href"))
      .map((tag) => ({
        hreflang: attr(tag, "hreflang"),
        href: absolute(attr(tag, "href"), base.href),
        rawHref: attr(tag, "href")
      })),
    h1s: headings.filter((heading) => heading.level === "h1").map((h) => h.text),
    headings,
    links,
    phoneHrefs: [
      ...new Set(
        tagsNamed(staticMarkup, "a")
          .map((tag) => String(attr(tag, "href") || "").match(/^tel:(.{1,40})$/i)?.[1])
          .filter(Boolean)
      )
    ].slice(0, 10),
    internalLinks: links.filter((link) => new URL(/** @type {string} */ (link.href)).origin === page.origin),
    externalLinks: links.filter((link) => new URL(/** @type {string} */ (link.href)).origin !== page.origin),
    images,
    imagesMissingAlt: images.filter((image) => !image.hasAlt),
    scripts,
    stylesheets,
    openGraph: {
      title: meta(head, "property", "og:title"),
      siteName: meta(head, "property", "og:site_name"),
      description: meta(head, "property", "og:description"),
      image: absolute(meta(head, "property", "og:image"), base.href),
      url: absolute(meta(head, "property", "og:url"), base.href),
      type: meta(head, "property", "og:type")
    },
    twitter: {
      card: meta(head, "name", "twitter:card"),
      title: meta(head, "name", "twitter:title"),
      description: meta(head, "name", "twitter:description"),
      image: absolute(meta(head, "name", "twitter:image"), base.href)
    },
    favicon: absolute(largestIcon(head), base.href),
    appleTouchIcon: absolute(linkRel(head, "apple-touch-icon"), base.href),
    headTags,
    metaRefresh: meta(head, "http-equiv", "refresh") || "",
    schemaJson,
    inlineSchemaJson: inlineSchemaJson(html),
    schemaTypes: schemaResults.flatMap((item) => item.types || []),
    schemaErrors: schemaResults
      .filter((item) => item.error || item.missingContext)
      .map((item) => item.error || `JSON-LD block ${item.index} is missing @context.`),
    wordCount: countWords(bodyText),
    bodyText: bodyText.slice(0, 6000),
    bodySample: bodyText.slice(0, 280),
    leadText: leadText.slice(0, 600),
    tableCount: (staticMarkup.match(/<table\b/gi) || []).length,
    framework: detectFramework(html),
    hygiene: htmlHygiene(html, staticMarkup, page.href, bodyText),
    ...(baseTag.count ? { baseTag } : {}),
    agent: {
      htmlTokens: estimateTokens(html),
      markdownTokens: estimateTokens(htmlToMarkdown(html, base.href)),
      tools: agentToolFacts(html),
      declaredTools: webmcpPageTools(html),
      head: agentHeadLinks(head, base.href),
      jobs: agentFormFacts(html)
    },
    qualityFacts: {
      sentences: qualityTextFacts(
        decodeEntities(
          stripTags(contentMarkup.replace(/<\/(p|li|h[1-6]|div|td|th|tr|dd|dt|blockquote)>|<br\s*\/?>/gi, "\n"))
        )
      ),
      ogImageWidth: Number(meta(head, "property", "og:image:width")) || 0,
      signals: staticContentSignals(contentMarkup, body.replace(/<(header|footer)\b[\s\S]*?<\/\1>/gi, ""))
    },
    videoEmbeds: [...staticMarkup.matchAll(/<iframe\b[^>]*>/gi)]
      .map((match) => absolute(attr(match[0], "src"), base.href))
      .filter(Boolean)
      .slice(0, 20),
    videoSources: videoSourcesFromMarkup(staticMarkup, base.href),
    pinterest: pinterestFacts(html, head)
  };
}

/** @param {Uint8Array} bytes
 * @param {string} contentType
 */
export function decodeHtmlBytes(bytes, contentType = "") {
  const declared =
    /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1] ||
    /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(new TextDecoder("latin1").decode(bytes.subarray(0, 2048)))?.[1] ||
    "utf-8";
  try {
    return new TextDecoder(declared.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const TAG_NAME = /^<\s*[^\s/>]+/;

const TAG_ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** @param {unknown} tag one opening tag, such as <a href="/"> @returns {Map<string, string>} */
export function tagAttributes(tag) {
  const source = String(tag || "");
  const end = source.indexOf(">");
  const inside = (end < 0 ? source : source.slice(0, end)).replace(TAG_NAME, "");
  /** @type {Map<string, string>} */
  const attributes = new Map();
  for (const match of inside.matchAll(TAG_ATTRIBUTE)) {
    const name = match[1].toLowerCase();
    if (!attributes.has(name)) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

/** @param {unknown} tag @param {string} name */
export function attr(tag, name) {
  return tagAttributes(tag).get(String(name || "").toLowerCase()) || null;
}

/** @param {unknown} tag @param {string} name */
function hasAttr(tag, name) {
  return tagAttributes(tag).has(String(name || "").toLowerCase());
}

/** @param {unknown} tag */
const relTokens = (tag) =>
  String(attr(tag, "rel") || "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

/** @param {unknown} markup @param {string} name @returns {string[]} */
export const tagsNamed = (markup, name) =>
  [...String(markup || "").matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((match) => match[0]);

/** @param {unknown} html */
const jsonLdBlocks = (html) =>
  [...String(html || "").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)]
    .filter((match) => String(attr(`<script ${match[1]}>`, "type") || "").toLowerCase() === "application/ld+json")
    .map((match) => match[2]);

/** @param {unknown} head @param {string} key @param {string} value */
export function meta(head, key, value) {
  for (const match of String(head || "").matchAll(/<meta\b[^>]*>/gi)) {
    if (String(attr(match[0], key) || "").toLowerCase() === value) return attr(match[0], "content");
  }
  return null;
}

/** @param {unknown} head @param {string} key @param {string} value */
function metaAll(head, key, value) {
  /** @type {string[]} */
  const found = [];
  for (const match of String(head || "").matchAll(/<meta\b[^>]*>/gi)) {
    if (String(attr(match[0], key) || "").toLowerCase() !== value) continue;
    const content = String(attr(match[0], "content") || "").trim();
    if (content) found.push(content);
  }
  return found.length ? found.join(", ") : null;
}

/** @description The href of the page's biggest declared icon, so a site that offers a 32x32 and a 192x192 icon is judged by the one Google can use.
 * An icon sized "any" or an SVG counts as the biggest; with no sizes given, the first icon wins.
 * @param {string} head The page's head markup.
 * @returns {string | null} */
function largestIcon(head) {
  /** @type {string | null} */
  let best = null;
  let bestSize = -1;
  for (const match of String(head || "").matchAll(/<link\b[^>]*>/gi)) {
    if (!relTokens(match[0]).includes("icon")) continue;
    const href = attr(match[0], "href");
    if (!href) continue;
    const size = iconSize(attr(match[0], "sizes"), href, attr(match[0], "type"));
    if (size > bestSize) {
      best = href;
      bestSize = size;
    }
  }
  return best;
}

/** @param {string | null} sizes @param {string} href @param {string | null} type */
function iconSize(sizes, href, type) {
  if (/svg/i.test(type || "") || /\.svg(?:[?#]|$)/i.test(href) || /\bany\b/i.test(sizes || "")) return Infinity;
  const widths = [...String(sizes || "").matchAll(/(\d+)x\d+/gi)].map((m) => Number(m[1]));
  return widths.length ? Math.max(...widths) : 0;
}

/** @param {unknown} head @param {string} rel */
function linkRel(head, rel) {
  const wanted = String(rel || "").toLowerCase();
  for (const match of String(head || "").matchAll(/<link\b[^>]*>/gi)) {
    if (relTokens(match[0]).includes(wanted)) return attr(match[0], "href");
  }
  return null;
}

/** @param {string | null | undefined} value @param {string} base */
export function absolute(value, base) {
  try {
    return value ? new URL(value, base).href : null;
  } catch {
    return value || null;
  }
}

const BLOCK_TAG =
  /<\/?(?:p|div|li|ul|ol|dl|dt|dd|tr|table|h[1-6]|br|hr|section|article|header|footer|main|nav|aside|address|blockquote|form|fieldset|figure|figcaption|details|summary)\b[^>]*>/gi;

/** @param {unknown} markup */
function blockText(markup) {
  return decodeEntities(stripTags(String(markup || "").replace(BLOCK_TAG, "\n")))
    .trim()
    .split(/\s*\n\s*/)
    .map((line) => line.replace(/\s+/g, " "))
    .filter(Boolean)
    .join(" ");
}

/** @param {unknown} value */
export function stripTags(value) {
  return String(value || "").replace(/<[^>]*>/g, " ");
}

/** @param {unknown} value */
export function decodeEntities(value) {
  return String(value || "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
