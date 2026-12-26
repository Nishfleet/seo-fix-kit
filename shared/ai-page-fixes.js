import { goldenQueryHints } from "./golden-pages.js";
import { pageKey } from "./search-data.js";
export const AI_FIX_KINDS = Object.freeze(["title", "description", "alt", "schema", "opening"]);
export const AI_FIX_APPLY_KINDS = Object.freeze(["title", "description", "alt", "schema"]);

export const AI_FIX_LIMITS = Object.freeze({
  titlePx: 580,
  titleMinChars: 25,
  descriptionPx: 920,
  descriptionMinChars: 70,
  descriptionMaxChars: 160,
  altMaxChars: 125,
  openingMaxWords: 80,
  pagesPerCall: 8,
  imagesPerCall: 8,
  pagesPerRun: 40,
  imagesPerRun: 40
});

const WIDE = "MWmw@%";
const NARROW = "iljIft.,:;|!'\"()[]{} /\\-";
const CAPS = "ABCDEFGHJKLNOPQRSTUVXYZ";
const widthOf = (character) => {
  if (character === " ") return 278;
  if ("ilj|!'.,:;".includes(character)) return 222;
  if ('ftI()[]{}/\\-r"'.includes(character)) return 333;
  if (WIDE.includes(character)) return character === "w" || character === "m" ? 833 : 889;
  if (CAPS.includes(character)) return 667;
  if (/[0-9a-z]/.test(character)) return 556;
  if (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(character)) return 1000;
  if (NARROW.includes(character)) return 278;
  return 584;
};

export function textPixelWidth(text = "", fontPx = 20) {
  let units = 0;
  for (const character of String(text)) units += widthOf(character);
  return Math.round((units * fontPx) / 1000);
}

export const titlePixels = (text) => textPixelWidth(text, 20);
export const descriptionPixels = (text) => textPixelWidth(text, 14);

export const clean = (value, max = 4000) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export const pageView = (page = {}) => {
  const rendered = page.rendered || {};
  const facts = page.static || {};
  const pick = (key) => rendered[key] ?? facts[key];
  return {
    url: page.finalUrl || page.url || rendered.finalUrl || facts.finalUrl || "",
    ok: page.ok !== false && Number(page.status || pick("status") || 200) < 400,
    title: clean(pick("title"), 300),
    description: clean(pick("description"), 400),
    h1: (pick("h1s") || []).map((text) => clean(text, 200)).filter(Boolean)[0] || "",
    headings: (pick("headings") || [])
      .filter((heading) => heading.level === "h2" || heading.level === "h3")
      .map((heading) => clean(heading.text, 120))
      .filter(Boolean)
      .slice(0, 12),
    lead: clean(pick("leadText"), 600),
    text: clean(pick("bodyText") || pick("bodySample"), 1800),
    lang: clean(pick("lang"), 20),
    schemaTypes: (pick("schemaTypes") || []).map(String),
    noindex: Boolean(page.indexability?.reasons?.some((reason) => reason.code === "noindex")),
    images: (pick("images") || []).filter((image) => image?.src && /^https?:/i.test(image.src))
  };
};

export function brandVoice(report = {}) {
  const views = (report.pages || []).map(pageView).filter((view) => view.ok);
  const suffixes = new Map();
  for (const view of views) {
    const match = view.title.match(/\s[|–—·•-]\s([^|–—·•]{2,40})$/);
    if (match) suffixes.set(match[1].trim(), (suffixes.get(match[1].trim()) || 0) + 1);
  }
  const [suffix, count] = [...suffixes.entries()].sort((a, b) => b[1] - a[1])[0] || ["", 0];
  let host;
  try {
    host = new URL(report.url || views[0]?.url || "").hostname.replace(/^www\./, "");
  } catch {
    host = "";
  }
  const home = views.find((view) => {
    try {
      return new URL(view.url).pathname === "/";
    } catch {
      return false;
    }
  });
  return {
    brand: count >= 2 || (count === 1 && views.length === 1) ? suffix : host.split(".")[0] || host,
    separator: count
      ? (views.find((view) => view.title.endsWith(suffix))?.title?.match(/\s([|–—·•-])\s[^|–—·•]+$/)?.[1] ?? "|")
      : "|",
    host,
    sample: clean([home?.title, home?.description, home?.lead].filter(Boolean).join(" — "), 700),
    lang: home?.lang || views[0]?.lang || ""
  };
}

export function pagesNeedingMeta(report = {}) {
  const views = (report.pages || []).map(pageView).filter((view) => view.ok && view.url && !view.noindex);
  const titleCount = new Map();
  const descriptionCount = new Map();
  for (const view of views) {
    if (view.title) titleCount.set(view.title.toLowerCase(), (titleCount.get(view.title.toLowerCase()) || 0) + 1);
    if (view.description)
      descriptionCount.set(
        view.description.toLowerCase(),
        (descriptionCount.get(view.description.toLowerCase()) || 0) + 1
      );
  }
  return views
    .map((view) => {
      const reasons = [];
      if (!view.title) reasons.push("no title");
      else if (titlePixels(view.title) > AI_FIX_LIMITS.titlePx) reasons.push("title cut off in results");
      else if (view.title.length < AI_FIX_LIMITS.titleMinChars) reasons.push("title too short");
      if (view.title && titleCount.get(view.title.toLowerCase()) > 1) reasons.push("duplicate title");
      if (!view.description) reasons.push("no meta description");
      else if (descriptionPixels(view.description) > AI_FIX_LIMITS.descriptionPx) reasons.push("description cut off");
      else if (view.description.length < AI_FIX_LIMITS.descriptionMinChars) reasons.push("description too short");
      if (view.description && descriptionCount.get(view.description.toLowerCase()) > 1)
        reasons.push("duplicate description");
      return { url: view.url, reasons };
    })
    .filter((row) => row.reasons.length);
}

export function imagesNeedingAlt(report = {}) {
  const seen = new Set();
  const rows = [];
  for (const view of (report.pages || []).map(pageView)) {
    if (!view.ok || !view.url) continue;
    for (const image of view.images) {
      if (image.hasAlt || image.ariaHidden || image.role === "presentation") continue;
      if (/\.svg(\?|$)/i.test(image.src) || /(pixel|spacer|blank|tracking)\.(gif|png)/i.test(image.src)) continue;
      const key = `${view.url}\u0000${image.src}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ pageUrl: view.url, src: image.src, pageTitle: view.title || view.h1 });
    }
  }
  return rows;
}

export function metaFacts(report = {}, pageUrls = []) {
  const wanted = new Set(pageUrls);
  const hints = goldenQueryHints(report);
  return (report.pages || [])
    .map(pageView)
    .filter((view) => view.url && wanted.has(view.url))
    .map((view) => ({
      url: view.url,
      ...(hints.get(pageKey(view.url)) ? { top_queries: hints.get(pageKey(view.url)) } : {}),
      current_title: view.title,
      current_description: view.description,
      h1: view.h1,
      headings: view.headings,
      lead: view.lead,
      text: view.text,
      has_page_schema: view.schemaTypes.some((type) => PAGE_TYPES.has(type))
    }));
}

const PAGE_TYPES = new Set([
  "WebPage",
  "AboutPage",
  "ContactPage",
  "CollectionPage",
  "ItemPage",
  "FAQPage",
  "Article",
  "BlogPosting",
  "NewsArticle",
  "TechArticle",
  "Product"
]);

const ENTITY = {
  type: "object",
  properties: { name: { type: "string" }, type: { type: "string" } },
  required: ["name", "type"],
  additionalProperties: false
};

export const META_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    pages: {
      type: "array",
      items: {
        type: "object",
        properties: {
          url: { type: "string" },
          title: { type: "string" },
          description: { type: "string" },
          opening: { type: "string" },
          about: ENTITY,
          mentions: { type: "array", items: ENTITY },
          author_name: { type: "string" },
          author_role: { type: "string" }
        },
        required: ["url", "title", "description", "opening", "about", "mentions", "author_name", "author_role"],
        additionalProperties: false
      }
    }
  },
  required: ["pages"],
  additionalProperties: false
});

export function metaPrompt(voice, facts) {
  return [
    `You write search snippets for ${voice.brand || voice.host}. Match the brand's voice from this sample: ${JSON.stringify(voice.sample)}.`,
    `For each page below, write:`,
    `- title: unique, leads with what the page is about in the words a searcher would type, then "${voice.separator} ${voice.brand}" when it fits. At most 55 characters (580px in Google's 20px Arial).`,
    `- description: unique, ${AI_FIX_LIMITS.descriptionMinChars}-155 characters, says what the reader gets and why this page, plain words, no clickbait.`,
    `- opening: an answer-first first paragraph for the page (at most ${AI_FIX_LIMITS.openingMaxWords} words) that directly answers the main question the page targets, using only facts in the page text.`,
    "- When a page has top_queries, those are the searches it already shows up for in Google, most impressions first, but people rarely click. Lead the title with the wording of the first query, work in the others where they fit, and make the description answer what those searchers want.",
    `- about: the page's single main topic as a schema.org entity (type Thing, Product, Service, Organization, Place, Person, CreativeWork or Event). mentions: up to 5 other named entities the text discusses.`,
    `- author_name and author_role: only when the page text shows a byline; otherwise empty strings.`,
    "Only state facts the page supports: no invented prices, numbers, awards, guarantees or reviews. No ALL CAPS, no emoji, no exclamation marks.",
    `Write in the page's language${voice.lang ? ` (site language: ${voice.lang})` : ""}. Return every url exactly as given.`,
    "",
    JSON.stringify(facts)
  ].join("\n");
}

export const ALT_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    images: {
      type: "array",
      items: {
        type: "object",
        properties: { src: { type: "string" }, alt: { type: "string" }, decorative: { type: "boolean" } },
        required: ["src", "alt", "decorative"],
        additionalProperties: false
      }
    }
  },
  required: ["images"],
  additionalProperties: false
});

export function altPrompt(voice, images = []) {
  return [
    `Write alt text for the ${images.length} images attached, in order. They appear on ${voice.brand || voice.host}.`,
    `Each alt says what the image shows that matters on its page, in at most ${AI_FIX_LIMITS.altMaxChars} characters. No "image of" or "picture of", no keyword lists, no file names.`,
    "If an image is purely decorative (a divider, background texture, spacer), set decorative to true and alt to an empty string.",
    "Use the language of the page title. Return each src exactly as given.",
    "",
    JSON.stringify(images.map((image) => ({ src: image.src, page_title: image.pageTitle || "" })))
  ].join("\n");
}

const sameText = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();
const SHOUTY = /\b[A-Z]{5,}\b/;
const EMOJI = /\p{Extended_Pictographic}/u;

export function validTitle(value, current = "") {
  const text = clean(value, 200).replace(/[!]+/g, "");
  if (text.length < AI_FIX_LIMITS.titleMinChars) return "";
  if (titlePixels(text) > AI_FIX_LIMITS.titlePx || SHOUTY.test(text) || EMOJI.test(text)) return "";
  return sameText(text, current) ? "" : text;
}

export function validDescription(value, current = "") {
  const text = clean(value, 400);
  if (text.length < AI_FIX_LIMITS.descriptionMinChars || text.length > AI_FIX_LIMITS.descriptionMaxChars) return "";
  if (descriptionPixels(text) > AI_FIX_LIMITS.descriptionPx || SHOUTY.test(text) || EMOJI.test(text)) return "";
  return sameText(text, current) ? "" : text;
}

export function validAlt(value) {
  const text = clean(value, 300)
    .replace(/^(an? )?(image|picture|photo|graphic) (of|showing)\s+/i, "")
    .replace(/^./, (first) => first.toUpperCase());
  if (text.length < 3 || text.length > AI_FIX_LIMITS.altMaxChars) return "";
  if (/\.(jpe?g|png|webp|gif|avif)\b/i.test(text) || /^(img|dsc|image)[-_ ]?\d+/i.test(text)) return "";
  return text;
}

export function validOpening(value) {
  const text = clean(value, 1200);
  const words = text.split(/\s+/).filter(Boolean).length;
  return words >= 12 && words <= AI_FIX_LIMITS.openingMaxWords + 10 ? text : "";
}

const ENTITY_TYPES = new Set([
  "Thing",
  "Product",
  "Service",
  "Organization",
  "Place",
  "Person",
  "CreativeWork",
  "Event"
]);
const entity = (value) => {
  const name = clean(value?.name, 120);
  if (!name) return null;
  return { "@type": ENTITY_TYPES.has(value?.type) ? value.type : "Thing", name };
};

export function pageSchema({
  url,
  title,
  about,
  mentions = [],
  authorName = "",
  authorRole = "",
  brand = "",
  host = ""
}) {
  const main = entity(about);
  const others = mentions
    .map(entity)
    .filter(Boolean)
    .filter((item, index, list) => list.findIndex((other) => other.name === item.name) === index)
    .filter((item) => !main || item.name !== main.name)
    .slice(0, 5);
  if (!main && !others.length && !clean(authorName)) return "";
  const node = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: clean(title, 200)
  };
  if (main) node.about = main;
  if (others.length) node.mentions = others;
  const author = clean(authorName, 100);
  if (author && !/^(admin|staff|team|editor|webmaster)$/i.test(author)) {
    node.author = { "@type": "Person", name: author };
    const role = clean(authorRole, 100);
    if (role) node.author.jobTitle = role;
    if (brand || host)
      node.author.worksFor = {
        "@type": "Organization",
        name: brand || host,
        ...(host ? { url: `https://${host}/` } : {})
      };
  }
  return JSON.stringify(node);
}

export function metaDrafts(payload, facts = [], voice = {}) {
  const byUrl = new Map(facts.map((fact) => [fact.url, fact]));
  const drafts = [];
  for (const page of Array.isArray(payload?.pages) ? payload.pages : []) {
    const fact = byUrl.get(String(page?.url || ""));
    if (!fact) continue;
    byUrl.delete(fact.url);
    const title = validTitle(page.title, fact.current_title);
    if (title)
      drafts.push({ pageUrl: fact.url, kind: "title", target: "", before: fact.current_title || null, value: title });
    const description = validDescription(page.description, fact.current_description);
    if (description)
      drafts.push({
        pageUrl: fact.url,
        kind: "description",
        target: "",
        before: fact.current_description || null,
        value: description
      });
    const opening = validOpening(page.opening);
    if (opening && !sameText(opening, fact.lead))
      drafts.push({ pageUrl: fact.url, kind: "opening", target: "", before: fact.lead || null, value: opening });
    if (!fact.has_page_schema) {
      const schema = pageSchema({
        url: fact.url,
        title: title || fact.current_title || fact.h1,
        about: page.about,
        mentions: page.mentions || [],
        authorName: page.author_name,
        authorRole: page.author_role,
        brand: voice.brand,
        host: voice.host
      });
      if (schema) drafts.push({ pageUrl: fact.url, kind: "schema", target: "", before: null, value: schema });
    }
  }
  return drafts;
}

export function altDrafts(payload, images = []) {
  const bySrc = new Map(images.map((image) => [image.src, image]));
  const drafts = [];
  for (const item of Array.isArray(payload?.images) ? payload.images : []) {
    const image = bySrc.get(String(item?.src || ""));
    if (!image) continue;
    bySrc.delete(image.src);
    const value = item.decorative ? "" : validAlt(item.alt);
    if (!item.decorative && !value) continue;
    drafts.push({ pageUrl: image.pageUrl, kind: "alt", target: image.src, before: null, value });
  }
  return drafts;
}

export const altKey = (src) => `alt:${src}`;

export function opsFromDrafts(drafts = [], baseOps = []) {
  const ops = baseOps.map((op) => ({ ...op }));
  const find = (pageUrl, key) => ops.find((op) => op.pageUrl === pageUrl && op.key === key);
  for (const draft of drafts) {
    if (draft.status !== "approved" || !AI_FIX_APPLY_KINDS.includes(draft.kind)) continue;
    const key = draft.kind === "alt" ? altKey(draft.target) : draft.kind === "schema" ? "jsonLd" : draft.kind;
    const issueIds = [`ai-${draft.kind}`];
    const existing = find(draft.pageUrl, key);
    if (key === "jsonLd" && existing?.value) {
      existing.value = mergeJsonLd(existing.value, draft.value);
      existing.issueIds = [...new Set([...(existing.issueIds || []), ...issueIds])];
    } else if (existing) {
      existing.value = draft.value;
      existing.issueIds = [...new Set([...(existing.issueIds || []), ...issueIds])];
    } else ops.push({ pageUrl: draft.pageUrl, key, value: draft.value, issueIds });
  }
  return ops;
}

export function mergeJsonLd(a, b) {
  const parse = (value) => {
    try {
      return typeof value === "string" ? JSON.parse(value) : value;
    } catch {
      return null;
    }
  };
  const nodes = [parse(a), parse(b)]
    .filter(Boolean)
    .flatMap((value) => (Array.isArray(value) ? value : value["@graph"] ? value["@graph"] : [value]))
    .map((node) => Object.fromEntries(Object.entries(node).filter(([key]) => key !== "@context")));
  return JSON.stringify({ "@context": "https://schema.org", "@graph": nodes });
}

/** @param {{ onBoard?: { metaPages: number, altPages: number }, pagesNeedingMeta?: number, imagesNeedingAlt?: number, drafts?: unknown[], configured?: boolean }} data
 * @returns {"nothing" | "off" | "rerun" | "write"} what the AI-written fixes block shows: "nothing" only when the
 *   report's problem list flags no title, description or alt text and no drafts are waiting; "rerun" when it does flag
 *   some but the report holds no page text for the AI to write from, so a new audit is the way forward; "off" while AI
 *   writing isn't switched on; "write" otherwise */
export function aiFixesBlockState(data = {}) {
  const drafts = data.drafts?.length || 0;
  if (!data.onBoard?.metaPages && !data.onBoard?.altPages && !drafts) return "nothing";
  if (!data.configured) return "off";
  return data.pagesNeedingMeta || data.imagesNeedingAlt || drafts ? "write" : "rerun";
}

/** @param {{ metaPages: number, altPages: number }} [onBoard]
 * @returns {string[]} one sentence for each kind of fix the report's problem list flags, leaving out a kind with none */
export function aiFixNeedSentences(onBoard = { metaPages: 0, altPages: 0 }) {
  const { metaPages = 0, altPages = 0 } = onBoard;
  return [
    metaPages ? `${metaPages === 1 ? "1 page needs" : `${metaPages} pages need`} a better title or description.` : "",
    altPages ? `${altPages === 1 ? "1 page has images" : `${altPages} pages have images`} with no alt text.` : ""
  ].filter(Boolean);
}
