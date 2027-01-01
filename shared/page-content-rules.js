import { forCount } from "./for-count.js";

const HERO_FIRST_SCREEN_PX = 900;
const HERO_MIN_WIDTH_PX = 300;
const DOCS = {
  title: "https://developers.google.com/search/docs/appearance/title-link",
  helpfulContent: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content",
  headings: "https://developers.google.com/search/docs/appearance/featured-snippets",
  images: "https://developers.google.com/search/docs/appearance/google-images",
  lcp: "https://web.dev/articles/optimize-lcp",
  cls: "https://web.dev/articles/optimize-cls",
  links: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
  video: "https://developers.google.com/search/docs/appearance/structured-data/video",
  javascript: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics",
  softNotFound: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors#soft-404-errors"
};
const GENERIC_TITLE_WORDS = new Set([
  "home",
  "homepage",
  "home page",
  "welcome",
  "index",
  "untitled",
  "untitled document",
  "document",
  "new page",
  "my site",
  "my website",
  "react app",
  "vite app",
  "vite + react",
  "vite + react + ts",
  "create next app",
  "next.js app",
  "products",
  "services"
]);

const TITLE_SEPARATORS = /\s+[|\-–—·:•»]\s+|\s*[|·•»]\s*/;

const FRESHNESS_MODIFIERS =
  /\b(best|top|guide|review|reviews|vs|versus|update|updated|checklist|trends|pricing|prices|statistics|stats|tips|ideas|examples|alternatives|ranking|rankings|list)\b/i;

const STOP_WORDS = new Set(
  "the and for with your you our are was not but from that this into how what why when who can all any get out new one use using best top more most about over than its it's".split(
    " "
  )
);
const SLOP_PATTERNS = [
  /\bdelv(e|es|ed|ing)\b/i,
  /\btapestry\b/i,
  /\bpivotal\b/i,
  /\bseamless(ly)?\b/i,
  /\bgame[- ]chang(er|ing)\b/i,
  /\bcutting[- ]edge\b/i,
  /\bgroundbreaking\b/i,
  /\brevolutioni[sz](e|es|ing)\b/i,
  /\bworld[- ]class\b/i,
  /\bnext[- ]generation\b/i,
  /\bblazing[- ]fast\b/i,
  /\bleverag(e|es|ing)\b/i,
  /\butili[sz](e|es|ing)\b/i,
  /\bunlock the (power|potential)\b/i,
  /\belevate your\b/i,
  /\blook no further\b/i,
  /\bever[- ]evolving\b/i,
  /\bin today'?s (fast[- ]paced|digital)\b/i,
  /\bnavigat(e|ing) the complexit(y|ies)\b/i,
  /\bembark on\b/i,
  /\bin this (article|guide|post),? we('ll| will)\b/i,
  /\blet'?s dive\b/i,
  /\bdive (deep )?into\b/i,
  /\bin conclusion\b/i,
  /\bi hope this helps\b/i,
  /\bit'?s not just\b/i,
  /\bnot just [^.]{1,60}? but\b/i,
  /\bwhether you'?re an? [^.]{1,40}? or\b/i,
  /\bmoreover\b/i,
  /\bfurthermore\b/i
];

const PREAMBLE_OPENERS =
  /^(in today'?s|welcome to|in this (article|guide|post)|are you looking for|have you ever wondered|looking for|when it comes to|in the (world|realm) of|it'?s no secret|we all know)\b/i;

const VAGUE_HEADINGS = new Set([
  "overview",
  "introduction",
  "intro",
  "details",
  "more",
  "more info",
  "more information",
  "conclusion",
  "summary",
  "final thoughts",
  "wrapping up",
  "misc",
  "miscellaneous",
  "other",
  "info",
  "information",
  "background",
  "content"
]);

const VAGUE_ANCHORS = new Set([
  "click here",
  "here",
  "read more",
  "more",
  "learn more",
  "this link",
  "link",
  "this page",
  "continue",
  "go",
  "see more",
  "details",
  "more info"
]);

const RASTER_EXTENSION = /\.(jpe?g|png|webp|avif|gif|bmp|tiff?)$/i;
const GENERIC_IMAGE_NAME =
  /^(image|img|photo|pic|picture|hero|banner|screenshot|screen[-_ ]?shot|untitled|unnamed|dsc|dscn|dcim|pxl|download|file|frame|capture|whatsapp[-_ ]image)([-_ .]?\(?\d[\d-_ ]*\)?)?$|^img[-_]\d+|^[0-9a-f]{8}-[0-9a-f]{4}-|^[0-9a-f]{20,}$/i;
const WEAK_ALT_PREFIX = /^(an? )?(image|picture|photo|photograph|graphic|screenshot|icon|infographic)( showing| of)\b/i;
const VIDEO_EMBED =
  /(youtube(-nocookie)?\.com\/embed|youtu\.be\/|player\.vimeo\.com\/video|fast\.wistia\.(net|com)|loom\.com\/embed)/i;
const PRICE_PATTERN = /(?:[$€£¥₹]\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:usd|eur|gbp|€|£)(?![a-z]))/i;
const PRICING_PAGE = /\b(pricing|prices?|plans)\b/i;
const COMPARISON_PAGE = /\b(pricing|plans|compare|comparison|vs|versus|alternatives?)\b/i;

export const PAGE_CONTENT_LIMITS = Object.freeze({
  minSlopHits: 3,
  minVagueHeadings: 2,
  longFormWords: 1200,
  longFormMinH2: 5,
  minVagueAnchors: 3,
  tableMinWords: 300,
  weakTitleLength: 12,
  videoTranscriptWords: 400
});

/** @param {unknown} value */
const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} value */
const norm = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[\s.!?:;,…]+$/u, "");

/** @param {unknown} title */
export function genericTitleSegment(title) {
  const text = norm(title);
  if (!text) return "";
  if (GENERIC_TITLE_WORDS.has(text)) return text;
  const segments = text
    .split(TITLE_SEPARATORS)
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length > 2) return "";
  return segments.find((segment) => GENERIC_TITLE_WORDS.has(segment)) || "";
}

/** @param {unknown} title
 * @param {number} [currentYear] */
export function staleTitleYear(title, currentYear) {
  const text = clean(title);
  if (typeof currentYear !== "number" || !Number.isInteger(currentYear) || !FRESHNESS_MODIFIERS.test(text)) return 0;
  const years = [...text.matchAll(/(?<![\d.])(20\d{2})(?![\d.])/g)].map((match) => Number(match[1]));
  if (!years.length) return 0;
  const newest = Math.max(...years);
  return newest < currentYear && newest >= currentYear - 10 ? newest : 0;
}

/** @param {unknown} value */
export function topicTokens(value) {
  return new Set(
    norm(value)
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .split(/\s+/)
      .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
      .map((token) => (token.length > 4 && token.endsWith("s") ? token.slice(0, -1) : token))
  );
}

/** @param {unknown} title
 * @param {unknown} h1 */
export function titleH1Disagree(title, h1) {
  const a = topicTokens(title);
  const b = topicTokens(h1);
  if (a.size < 2 || b.size < 2) return false;
  for (const token of a) if (b.has(token)) return false;
  return true;
}

/** @param {unknown} text */
export function slopHits(text) {
  const value = String(text ?? "");
  const phrases = [];
  for (const pattern of SLOP_PATTERNS) {
    const match = value.match(pattern);
    if (match) phrases.push(match[0].toLowerCase());
  }
  return { phrases, emDashes: (value.match(/\u2014/g) || []).length };
}

/** @param {unknown} lead */
export function preambleOpener(lead) {
  return PREAMBLE_OPENERS.exec(clean(lead))?.[0] || "";
}

/** @param {(import("./audit/types").PageHeading | null | undefined)[]} headings */
export function vagueHeadings(headings = []) {
  return headings
    .filter((heading) => heading?.level === "h2" && VAGUE_HEADINGS.has(norm(heading.text)))
    .map((heading) => clean(heading?.text));
}

/** @param {({ text?: string } | null | undefined)[]} links */
export function vagueAnchors(links = []) {
  return links.map((link) => clean(link?.text)).filter((text) => VAGUE_ANCHORS.has(norm(text)));
}

/** @param {unknown} src */
export function imageBaseName(src) {
  let url;
  try {
    url = new URL(String(src ?? ""));
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  const inner = url.pathname.includes("/_next/image") ? url.searchParams.get("url") : null;
  const path = inner ? inner.split("?")[0] : url.pathname;
  const file = decodeURIComponent(path.split("/").pop() || "");
  if (!RASTER_EXTENSION.test(file)) return "";
  return file.replace(RASTER_EXTENSION, "");
}

/** @param {unknown} src */
export function isGenericImageName(src) {
  const base = imageBaseName(src);
  return Boolean(base) && GENERIC_IMAGE_NAME.test(base);
}

/** @param {unknown} alt */
export function isWeakAlt(alt) {
  const text = clean(alt);
  if (!text) return false;
  return WEAK_ALT_PREFIX.test(text) || RASTER_EXTENSION.test(text) || /^(img|image|dsc|pxl)[-_ ]?\d+$/i.test(text);
}

/** @param {import("./audit/types").PageImage} image */
const isDecorative = (image = {}) =>
  image.ariaHidden === true || image.role === "presentation" || image.role === "none";

/** @param {unknown} a
 * @param {unknown} b */
function sameImage(a, b) {
  try {
    const left = new URL(String(a));
    const right = new URL(String(b));
    return left.origin === right.origin && left.pathname === right.pathname;
  } catch {
    return false;
  }
}

/** @param {unknown} text */
export function hasPriceText(text) {
  return PRICE_PATTERN.test(String(text ?? ""));
}

/** @param {string} value */
function pathnameOf(value) {
  try {
    return new URL(value).pathname;
  } catch {
    return "";
  }
}

/** @param {unknown} pageUrl */
function pathOf(pageUrl) {
  try {
    return decodeURIComponent(new URL(String(pageUrl)).pathname).replace(/[-_/]+/g, " ");
  } catch {
    return "";
  }
}

/** @param {string[]} items */
function quoteList(items, limit = 5) {
  const shown = items.slice(0, limit).map((item) => `"${item}"`);
  return items.length > limit ? `${shown.join(", ")} and ${items.length - limit} more` : shown.join(", ");
}

/** @param {import("./audit/types").AuditPage} page
 * @param {{ label?: string, currentYear?: number }} [options]
 * @returns {import("./audit/types").AuditFinding[]} */
export function pageContentFindings(page = {}, { label = "page", currentYear } = {}) {
  const rendered = page.rendered || {};
  const staticFacts = page.static || null;
  const pageUrl = rendered.finalUrl || page.url || "";
  const title = clean(rendered.title);
  const h1 = clean((rendered.h1s || [])[0]);
  const headings = rendered.headings || [];
  const images = rendered.images || [];
  const wordCount = Number(rendered.wordCount || 0);
  const topic = `${pathOf(pageUrl)} ${title} ${h1}`;
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  /** @param {string} type
   * @param {string} severity
   * @param {string} title
   * @param {Record<string, unknown>} finding */
  const add = (type, severity, title, finding) =>
    findings.push({ type, severity, title: `${title} on ${label}`, ...finding });
  const generic = title.length >= PAGE_CONTENT_LIMITS.weakTitleLength ? genericTitleSegment(title) : "";
  if (generic)
    add("issue", "warning", "Generic title", {
      why: "A title made of a placeholder word tells searchers nothing, so they click a result that names what they want.",
      evidence: `Current title: "${title}". "${generic}" is a placeholder, not a topic.`,
      fix: "Lead the title with what the page offers and who it's for, then the brand. Keep it to about 40 to 55 characters.",
      source: DOCS.title,
      acceptance: "The title names the page's topic in the first few words and no other page uses it.",
      estimatedEffort: "5-15 min",
      workType: "content"
    });
  const staleYear = staleTitleYear(title, currentYear);
  if (staleYear)
    add("issue", "notice", "Outdated year in title", {
      why: "Searchers skip results that look out of date. A past year in a list, guide or comparison title signals that.",
      evidence: `Title says ${staleYear}; the audit ran in ${currentYear}: "${title}".`,
      fix: "Refresh the facts on the page, then update the year in the title and H1. Leave the URL slug alone.",
      source: DOCS.title,
      confidence: "needs-review",
      acceptance: `The title shows ${currentYear} or no year, and the page content was updated to match.`,
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  if (title && h1 && titleH1Disagree(title, h1))
    add("issue", "notice", "Title and H1 name different topics", {
      why: "When the title and main heading share no words, search engines get two answers to what the page is about, and searchers who click land on a heading that doesn't match the result.",
      evidence: `Title: "${title}". H1: "${h1}". They share no topic words.`,
      fix: "Pick the one search the page should win and use its main words in both the title and the H1.",
      source: DOCS.title,
      confidence: "needs-review",
      acceptance: "The title and H1 share the page's main topic words.",
      estimatedEffort: "5-15 min",
      workType: "content"
    });
  const opener = preambleOpener(rendered.leadText);
  if (opener)
    add("issue", "notice", "Opening content delays the answer", {
      why: "Search snippets and AI answers quote the first lines under a heading. A warm-up sentence there gets quoted instead of what the page offers.",
      evidence: `The first paragraph opens with "${opener}": "${clean(rendered.leadText).slice(0, 160)}".`,
      fix: "Start the first paragraph with the direct answer: what this is, who it's for, and one concrete number or fact. Move the backstory below it.",
      source: DOCS.helpfulContent,
      confidence: "needs-review",
      acceptance: "The first 40 words of the main content answer the page's main question directly.",
      estimatedEffort: "15-30 min",
      workType: "content"
    });
  const slop = slopHits(`${rendered.leadText || ""} ${rendered.bodyText || ""}`);
  if (slop.phrases.length >= PAGE_CONTENT_LIMITS.minSlopHits)
    add("issue", "notice", "Boilerplate content reads as AI-written", {
      why: "Buyers and editors recognise stock AI phrasing and leave. Adjectives like these could sit on any competitor's page, so they give search engines and AI answers nothing specific to quote.",
      evidence: `${slop.phrases.length} stock ${forCount(slop.phrases.length, "phrase", "phrases")}: ${quoteList(slop.phrases)}.${slop.emDashes ? ` ${slop.emDashes} em ${forCount(slop.emDashes, "dash", "dashes")}.` : ""}`,
      fix: 'Replace each phrase with the mechanism or number behind it ("builds in 11 seconds", not "blazing-fast"). Delete sentences that could appear unchanged on a competitor\'s site.',
      source: DOCS.helpfulContent,
      confidence: "needs-review",
      acceptance: "A rerun finds fewer than 3 of these stock phrases on the page.",
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  const vague = vagueHeadings(headings);
  if (vague.length >= PAGE_CONTENT_LIMITS.minVagueHeadings)
    add("issue", "notice", "Vague section headings", {
      why: 'Search snippets and AI answers lift a section by its heading. "Overview" or "Conclusion" matches nothing anyone searches for.',
      evidence: `${vague.length} H2s say nothing about the topic: ${quoteList(vague)}.`,
      fix: 'Rewrite each as the question a buyer types, such as "How much does it cost?" or "How does it compare to X?", and answer it in the first sentence below.',
      source: DOCS.headings,
      acceptance: "Every H2 names its topic or asks a real buyer question.",
      estimatedEffort: "15-30 min",
      workType: "content"
    });
  const h2Count = headings.filter((heading) => heading?.level === "h2").length;
  if (wordCount >= PAGE_CONTENT_LIMITS.longFormWords && h2Count < PAGE_CONTENT_LIMITS.longFormMinH2)
    add("issue", "notice", "Long page has too few section headings", {
      why: "Search engines and AI tools split long pages into sections at each H2. With few sections, each one covers too much to be quoted as an answer.",
      evidence: `${wordCount} ${rendered.source === "rendered-dom" ? "rendered" : "HTML"} ${forCount(wordCount, "word", "words")} under ${h2Count} H2 ${h2Count === 1 ? "heading" : "headings"}.`,
      fix: "Break the page into at least 5 H2 sections, each answering one question, with the answer in its first sentence.",
      source: DOCS.headings,
      confidence: "needs-review",
      acceptance: `The page has at least ${PAGE_CONTENT_LIMITS.longFormMinH2} H2 sections.`,
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  if (
    COMPARISON_PAGE.test(topic) &&
    Number(rendered.tableCount || 0) === 0 &&
    wordCount >= PAGE_CONTENT_LIMITS.tableMinWords
  )
    add("enhancement", "notice", "Pricing or comparison content has no HTML table", {
      why: "Pages cited in AI answers and featured snippets usually show plans, specs or comparisons in a real HTML table. Card grids and icon lists are harder to read as data.",
      evidence: `This looks like a pricing or comparison page ("${clean(title || pathOf(pageUrl)).slice(0, 80)}") but has no <table>.`,
      fix: "Add a semantic <table> with a <caption>, <th> headers and real numbers (prices, limits, features) in the top half of the page. Keep the cards if you like them.",
      source: DOCS.headings,
      confidence: "needs-review",
      acceptance: "The page source has a <table> with header cells listing the plans or options compared.",
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  if (
    staticFacts &&
    PRICING_PAGE.test(topic) &&
    hasPriceText(rendered.bodyText) &&
    !hasPriceText(staticFacts.bodyText) &&
    !hasPriceText(staticFacts.description)
  )
    add("issue", "warning", "Pricing content needs JavaScript", {
      why: "Prices appear only after JavaScript runs. Most AI crawlers (ChatGPT, Claude, Perplexity) read the raw HTML, so they see no price and may recommend a competitor whose price they can read.",
      evidence: "The loaded page shows prices, but the HTML the server sends has none.",
      fix: "Render plan names, prices and limits in the server HTML (SSR or prerender), and add Product or Offer JSON-LD with the same prices.",
      source: DOCS.javascript,
      acceptance: "View-source of the pricing page shows the prices as plain text.",
      estimatedEffort: "45-120 min",
      workType: "technical"
    });
  const ogImage = rendered.openGraph?.image || "";
  /** @param {import("./audit/types").PageImage} image */
  const heroSized = (image) =>
    (image.top == null || Number(image.top) < HERO_FIRST_SCREEN_PX) &&
    (!image.displayWidth || Number(image.displayWidth) >= HERO_MIN_WIDTH_PX);
  const lazyHero = images.find(
    (image) =>
      image?.loading === "lazy" &&
      (image.fetchpriority === "high" || (ogImage && sameImage(image.src, ogImage) && heroSized(image)))
  );
  if (lazyHero)
    add("issue", "warning", "Lazy-loaded hero image slows Largest Contentful Paint", {
      why: "The browser waits until layout to fetch a lazy image. On the page's main image that delays the largest paint, which is a Core Web Vital.",
      evidence: `${lazyHero.src} has loading="lazy"${lazyHero.fetchpriority === "high" ? ' and fetchpriority="high"' : " and is the page's share image"}.`,
      fix: 'Remove loading="lazy" from the hero image and add fetchpriority="high". Keep loading="lazy" on images below the fold.',
      source: DOCS.lcp,
      snippet: `<img src="${lazyHero.src}" alt="${clean(lazyHero.alt).replace(/"/g, "&quot;")}" fetchpriority="high" decoding="async" />`,
      acceptance: 'The hero <img> has no loading="lazy".',
      estimatedEffort: "5-15 min",
      workType: "technical"
    });
  const unsized = images.filter((image) => image?.src && !isDecorative(image) && !(image.width && image.height));
  if (unsized.length)
    add("issue", "notice", "Images without width and height risk layout shift", {
      why: "Without width and height the browser can't reserve space, so text jumps when the image loads. That is layout shift, a Core Web Vital.",
      evidence: `${unsized.length}/${images.length} ${forCount(images.length, "image lacks", "images lack")} width or height attributes, including ${unsized
        .slice(0, 3)
        .map((image) => image.src)
        .join(", ")}.`,
      fix: "Set width and height on each <img> to the image's real pixel size. CSS can still scale it.",
      source: DOCS.cls,
      confidence: "needs-review",
      acceptance: "Every content image has width and height attributes.",
      estimatedEffort: "15-45 min",
      workType: "technical"
    });
  const genericNames = images.filter((image) => !isDecorative(image) && isGenericImageName(image?.src));
  const weakAlts = images.filter((image) => !isDecorative(image) && isWeakAlt(image?.alt));
  if (genericNames.length || weakAlts.length)
    add("issue", "notice", "Image file names and alt text say nothing", {
      why: 'Image search reads the file name and alt text. "IMG_2034.jpg" or alt="Image of chart" tells it nothing, and screen readers already announce that it is an image.',
      evidence: [
        genericNames.length
          ? `${genericNames.length} generic file ${genericNames.length === 1 ? "name" : "names"}: ${quoteList(genericNames.map((image) => imageBaseName(image.src)))}.`
          : "",
        weakAlts.length
          ? `${weakAlts.length} weak alt ${weakAlts.length === 1 ? "text" : "texts"}: ${quoteList(weakAlts.map((image) => clean(image.alt)))}.`
          : ""
      ]
        .filter(Boolean)
        .join(" "),
      fix: 'Rename files to describe the subject in kebab-case (postgres-branch-benchmark.webp). Write alt text that says what the image shows in the page\'s terms, without "Image of".',
      source: DOCS.images,
      acceptance:
        'No image on the page has a camera, placeholder or hash file name, and no alt text starts with "Image of".',
      estimatedEffort: "15-45 min",
      workType: "content"
    });
  const vagueLinks = vagueAnchors([...(rendered.internalLinks || []), ...(rendered.externalLinks || [])]);
  if (vagueLinks.length >= PAGE_CONTENT_LIMITS.minVagueAnchors)
    add("issue", "notice", "Vague link text", {
      why: 'Search engines use link text to learn what the target page is about. "Click here" and "Read more" pass on nothing.',
      evidence: `${vagueLinks.length} ${forCount(vagueLinks.length, "link uses", "links use")} text like ${quoteList([...new Set(vagueLinks)])}.`,
      fix: 'Rewrite each link so its text names the page it opens, such as "see pricing for teams" instead of "learn more".',
      source: DOCS.links,
      confidence: "needs-review",
      acceptance: `Fewer than ${PAGE_CONTENT_LIMITS.minVagueAnchors} links on the page use generic text.`,
      estimatedEffort: "15-30 min",
      workType: "content"
    });
  const videos = (rendered.videoEmbeds || []).filter((src) => VIDEO_EMBED.test(String(src)));
  const schemaTypes = (rendered.schemaTypes || []).map((type) => String(type).toLowerCase());
  if (videos.length && !schemaTypes.includes("videoobject"))
    add("enhancement", "notice", "Embedded video has no VideoObject schema", {
      why: "VideoObject structured data lets Google show the video, its thumbnail and key moments in search and AI Overviews. Without it the embed is just an iframe.",
      evidence: `${videos.length} video ${videos.length === 1 ? "embed" : "embeds"} (${videos
        .slice(0, 2)
        .join(", ")}) and no VideoObject in the page's JSON-LD.`,
      fix: "Add VideoObject JSON-LD with name, description, thumbnailUrl, uploadDate, duration and embedUrl that match the video.",
      source: DOCS.video,
      snippet: videoObjectSnippet(String(videos[0]), title),
      acceptance: "The page's JSON-LD includes a VideoObject whose embedUrl matches the embedded video.",
      estimatedEffort: "15-45 min",
      workType: "code"
    });
  if (
    videos.length &&
    wordCount < PAGE_CONTENT_LIMITS.videoTranscriptWords &&
    !/\btranscript\b/i.test(`${rendered.bodyText || ""} ${headings.map((heading) => heading.text || "").join(" ")}`)
  )
    add("enhancement", "notice", "Video has no transcript", {
      why: "Search engines and AI crawlers can't watch a video. A transcript or a written summary gives them the words to index and quote, and helps people who can't play sound.",
      evidence: `${videos.length} video ${videos.length === 1 ? "embed" : "embeds"} (${videos
        .slice(0, 2)
        .join(", ")}), ${wordCount} ${forCount(wordCount, "word", "words")} of text, and no transcript on the page.`,
      fix: 'Add the transcript, or a written summary of the video\'s main points, under the video with a heading such as "Transcript". Most video hosts export captions you can tidy up.',
      source: DOCS.video,
      confidence: "needs-review",
      acceptance:
        'The page has a transcript (the word "transcript" in its text or a heading), or at least 400 words of text about the video.',
      estimatedEffort: "30-60 min",
      workType: "content"
    });

  return findings;
}

/** @param {string} embedUrl
 * @param {string} title */
function videoObjectSnippet(embedUrl, title) {
  const json = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: title || "Video title",
    description: "One or two sentences on what the video shows.",
    thumbnailUrl: "https://example.com/video-thumbnail.jpg",
    uploadDate: "YYYY-MM-DD",
    duration: "PT2M30S",
    embedUrl
  };
  return `<script type="application/ld+json">\n${JSON.stringify(json, null, 2).replace(/</g, "\\u003c")}\n</script>`;
}

/** @param {{ status?: number | null, contentType?: string, url?: string } | null | undefined} probe
 * @param {string} probeUrl */
export function softNotFoundFinding(probe, probeUrl) {
  if (!probe || probe.status !== 200) return null;
  if (!/html/i.test(String(probe.contentType || ""))) return null;
  const landed = String(probe.url || probeUrl);
  const redirectedHome = landed !== probeUrl && pathnameOf(landed) === "/";
  return {
    type: "issue",
    severity: "warning",
    title: "Unknown URLs return 200 instead of 404 (soft 404)",
    why: "Every mistyped or deleted URL looks like a real page, so search engines waste crawls on duplicates of your site and may drop real pages as soft 404s.",
    evidence: redirectedHome
      ? `GET ${probeUrl} redirected to the homepage and returned 200.`
      : `GET ${probeUrl} returned 200 with an HTML page.`,
    fix: "Return a 404 status for paths that don't exist. On single-page apps, have the server or the host's 404 rule send status 404 with your not-found page, instead of a catch-all that serves index.html with 200.",
    source: DOCS.softNotFound,
    acceptance: "A request for a made-up path returns HTTP 404.",
    estimatedEffort: "30-90 min",
    workType: "technical"
  };
}
