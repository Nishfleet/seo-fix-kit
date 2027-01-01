import { anchorsIn, htmlText } from "./link-check.js";
import { registrableDomain } from "./link-graph.js";
import { forCount } from "./for-count.js";

const CHROME = /<(script|style|noscript|nav|header|footer|aside|form|svg|template)\b[\s\S]*?<\/\1\s*>/gi;
const DOWNLOAD = /\.(xlsx?|csv|pdf|docx?|pptx?|zip|json)(?:[?#]|$)/i;
const STUDY =
  /\b(?:we (?:surveyed|analy[sz]ed|studied|tested|tracked|measured|reviewed|collected)|our (?:study|survey|analysis|research|data(?:set)?|findings)|methodology|sample size|respondents)\b/i;
const UPDATED =
  /\b(?:updated|last reviewed|as of)\b[^.]{0,20}\b(?:20\d\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

/** @param {unknown} html
 * @param {RegExp} pattern */
const count = (html, pattern) => (String(html).match(pattern) || []).length;

/** @param {string} html a page
 * @param {string} pageUrl where it was read
 * @returns {Record<string, number>} what the page gives a writer to quote or link to */
export function pageLinkAssets(html, pageUrl) {
  const source = String(html || "");
  const main = (/<main\b[\s\S]*?<\/main\s*>/i.exec(source) ||
    /<article\b[\s\S]*?<\/article\s*>/i.exec(source) || [source])[0];
  const body = main.replace(CHROME, " ");
  const text = htmlText(body);
  const sentences = text.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.length >= 30);
  const host = registrableDomain(pageUrl || "");
  const links = anchorsIn(body).map((anchor) => {
    try {
      return new URL(anchor.href, pageUrl).href;
    } catch {
      return "";
    }
  });
  const listItems = [...body.matchAll(/<ol\b[\s\S]*?<\/ol\s*>/gi)].map((match) => count(match[0], /<li\b/gi));
  return {
    study: STUDY.test(text) ? 1 : 0,
    tool:
      /<form\b[\s\S]*?<input\b[^>]*type=["']?(?:number|range)/i.test(source) || /\bcalculator\b/i.test(text) ? 1 : 0,
    download: links.filter((href) => DOWNLOAD.test(href) || /\btemplate\b/i.test(href)).length,
    tables: count(body, /<table\b/gi),
    figures: sentences.filter((sentence) => /\d/.test(sentence.replace(/\b(?:19|20)\d\d\b/g, ""))).length,
    ranking: listItems.some((items) => items >= 5) ? 1 : 0,
    images: count(body, /<(?:img|picture|video)\b/gi),
    definitions: count(body, /<dfn\b/gi) + count(body, /<h[23][^>]*>\s*what (?:is|are)\b/gi),
    sources: new Set(
      links.filter((href) => /^https?:/.test(href) && registrableDomain(href) !== host).map(registrableDomain)
    ).size,
    updated: UPDATED.test(text) ? 1 : 0,
    words: text.split(/\s+/).filter(Boolean).length
  };
}

/** @type {[string, (n: number) => string][]} */
const ASSETS = [
  ["study", () => "its own study or data, with how it was gathered"],
  ["tool", () => "a calculator or tool readers can use on the page"],
  ["download", (n) => (n === 1 ? "a template or file to download" : `${n} templates or files to download`)],
  ["tables", (n) => (n === 1 ? "a table of figures" : `${n} tables of figures`)],
  ["figures", (n) => `${n} ${forCount(n, "sentence", "sentences")} with figures a writer can quote`],
  ["ranking", () => "a ranked list of 5 or more"],
  ["images", (n) => `${n} ${forCount(n, "image, chart or video", "images, charts or videos")}`],
  ["definitions", (n) => (n === 1 ? "a plain definition" : `${n} plain definitions`)],
  ["sources", (n) => `links to ${n} outside ${forCount(n, "source", "sources")}`],
  ["updated", () => "a date showing when it was last updated"]
];

/** @param {string} key
 * @param {number} rival
 * @param {number} ours */
function lacks(key, rival, ours) {
  if (!rival) return false;
  if (["figures", "images", "sources"].includes(key)) return rival >= 3 && ours * 2 < rival;
  return ours === 0;
}

/** @param {{ url: string, assets: Record<string, number> }} rival the page that earns links
 * @param {{ url: string, assets: Record<string, number> } | null} ours the owner's page on the same subject, if any
 * @returns {{ ourPage: string, missing: { key: string, rival: string, ours: string, proof: string }[] }} exactly two
 * things the owner's page lacks (fewer when it lacks less), or, with no page, the three a new page would need */
export function rivalPageGap(rival, ours) {
  const theirs = rival.assets || {};
  const mine = ours?.assets || {};
  const missing = ASSETS.filter(([key]) => lacks(key, Number(theirs[key] || 0), Number(mine[key] || 0)))
    .slice(0, ours ? 2 : 3)
    .map(([key, label]) => ({
      key,
      rival: label(Number(theirs[key])),
      ours: ours ? (Number(mine[key] || 0) ? label(Number(mine[key])) : "none") : "",
      proof: rival.url
    }));
  return { ourPage: ours?.url || "", missing };
}

/** @param {string} rivalTitle the rival page's title or URL words
 * @param {{ url: string, title?: string }[]} pages the owner's crawled pages
 * @returns {string} the owner's page on the same subject, or "" when none shares enough words with it */
export function matchingPage(rivalTitle, pages = []) {
  const words = (/** @type {unknown} */ value) =>
    new Set(
      String(value || "")
        .toLowerCase()
        .replace(/https?:\/\/[^/]+/, " ")
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 3 && !STOP.has(word))
    );
  const wanted = words(rivalTitle);
  let best = { url: "", score: 0 };
  for (const page of pages) {
    const have = words(`${page.title || ""} ${page.url || ""}`);
    const score = [...wanted].filter((word) => have.has(word)).length;
    if (score > best.score) best = { url: page.url, score };
  }
  return best.score >= Math.min(2, wanted.size) && best.score > 0 ? best.url : "";
}

const STOP = new Set([
  "with",
  "your",
  "what",
  "best",
  "guide",
  "from",
  "this",
  "that",
  "html",
  "www",
  "2025",
  "2026",
  "2027"
]);
