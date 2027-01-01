import { buildFactBenchmark, factSentences, scoreFacts } from "./fact-coverage.js";
import { stripRawTextBlocks } from "./html.js";
import { inclusiveLanguage } from "./inclusive-language.js";
import { STOPWORDS } from "./stopwords.js";
import { forCount } from "./for-count.js";

export const CONTENT_SCORE_MAX_COMPETITORS = 5;
/** @param {unknown} text */
export const contentWords = (text) => words(text).filter((word) => !STOPWORDS.has(word));

/** @param {string} text */
const decode = (text) =>
  text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&(?!amp;)[a-z]+;|&#\d+;/gi, " ")
    .replace(/&amp;/gi, "&");

/** @param {string} html */
const textOf = (html) =>
  decode(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} html */
function mainHtml(html) {
  const body = stripRawTextBlocks(String(html || ""), ["script", "style", "noscript", "svg", "template"]);
  const main = body.match(/<main[\s>][\s\S]*?<\/main>/i) || body.match(/<article[\s>][\s\S]*?<\/article>/i);
  if (main && textOf(main[0]).split(" ").length > 150) return main[0];
  return body.replace(/<(nav|header|footer|aside|form)[\s>][\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
}

/** @param {unknown} text */
export const words = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !/^\d+$/.test(word));

/** @param {string[]} tokens */
function phrases(tokens) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  const add = (/** @type {string} */ key) => counts.set(key, (counts.get(key) || 0) + 1);
  for (let index = 0; index < tokens.length; index += 1) {
    const word = tokens[index];
    if (!STOPWORDS.has(word) && word.length > 2) add(word);
    const next = tokens[index + 1];
    if (next && !STOPWORDS.has(word) && !STOPWORDS.has(next)) add(`${word} ${next}`);
  }
  return counts;
}

/** @param {string} html */
const blockTexts = (html) =>
  html
    .split(/<\/?(?:p|li|h[1-6]|td|th|br|div|section|blockquote|dd|dt|figcaption|summary)\b[^>]*>/i)
    .map(textOf)
    .filter(Boolean);

export function extractContentFacts(html = "", url = "") {
  const raw = String(html || "");
  const main = mainHtml(raw);
  const text = textOf(main);
  const tokens = words(text);
  const outline = [...main.matchAll(/<h([2-3])[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((match) => ({ level: Number(match[1]), text: textOf(match[2]).slice(0, 200) }))
    .filter((heading) => heading.text)
    .slice(0, 60);
  const headings = outline.map((heading) => heading.text);
  const title = textOf(raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const h1 = textOf(raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  const schemaTypes = [...new Set([...raw.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map((match) => match[1]).slice(0, 30))];
  return {
    url,
    title,
    h1,
    wordCount: tokens.length,
    headings,
    outline,
    questions: headings.filter((heading) => heading.endsWith("?")).length,
    images: (main.match(/<img\b/gi) || []).length,
    lists: (main.match(/<(ul|ol)\b/gi) || []).length,
    tables: (main.match(/<table\b/gi) || []).length,
    schemaTypes,
    intro: tokens.slice(0, 100).join(" "),
    terms: phrases(tokens),
    sentences: factSentences(blockTexts(main)),
    inclusive: inclusiveLanguage(text)
  };
}

/** @typedef {{ url?: string, title: string, h1: string, wordCount: number, headings: string[], questions: number,
 *   images: number, intro: string, schemaTypes: string[], terms?: Map<string, number> | [string, number][],
 *   sentences?: { text: string, key: string[], fact: boolean }[],
 *   inclusive?: ReturnType<typeof inclusiveLanguage> }} PageFacts
 * @typedef {{ term: string, competitors: number, typical: number, bigram: boolean, yoursOnly?: boolean }} BenchmarkTerm
 * @typedef {{ keyword?: string, needed: number, wordCount: number, headings?: number, questions?: number,
 *   images?: number, competitors?: { url?: string, wordCount: number, headings: number }[], terms?: BenchmarkTerm[],
 *   sections?: { heading: string, competitors: number }[], schema?: { type: string, competitors: number }[],
 *   overview?: boolean, facts?: ReturnType<typeof buildFactBenchmark> }} ContentBenchmark */

/** @param {number[]} values */
const median = (values) => {
  const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

/** @param {number} count @param {number} wordCount */
const per1000 = (count, wordCount) => (wordCount ? (count * 1000) / wordCount : 0);

/** @param {Pick<PageFacts, "title" | "h1" | "intro" | "headings">} facts
 * @param {string} keyword */
export function keywordPlacement(facts, keyword) {
  const wanted = words(keyword).filter((word) => !STOPWORDS.has(word));
  const has = (/** @type {string} */ text) => wanted.length > 0 && wanted.every((word) => words(text).includes(word));
  return {
    title: has(facts.title),
    h1: has(facts.h1),
    intro: has(facts.intro),
    headings: facts.headings.some((heading) => has(heading))
  };
}

/** @param {string} heading */
const headingKey = (heading) => words(heading).filter((word) => !STOPWORDS.has(word) && word.length > 2);

/** @param {{ keyword?: string, competitors?: unknown[], overview?: string }} [input] competitors are page facts; empty and
 *   unread entries are dropped */
export function buildContentBenchmark({ keyword = "", competitors = [], overview = "" } = {}) {
  const rivals = /** @type {PageFacts[]} @description page facts; the filter drops empty entries */ (competitors)
    .filter((facts) => facts && facts.wordCount >= 50)
    .slice(0, CONTENT_SCORE_MAX_COMPETITORS);
  if (!rivals.length) return null;
  const needed = Math.max(2, Math.ceil(rivals.length / 2));
  const wordCount = median(rivals.map((facts) => facts.wordCount));
  /** @type {Map<string, { term: string, pages: number, rates: number[] }>} */
  const usage = new Map();
  for (const facts of rivals) {
    const terms = facts.terms instanceof Map ? facts.terms : new Map(facts.terms || []);
    for (const [term, count] of terms) {
      const entry = usage.get(term) || { term, pages: 0, rates: [] };
      entry.pages += 1;
      entry.rates.push(per1000(count, facts.wordCount));
      usage.set(term, entry);
    }
  }
  const terms = [...usage.values()]
    .filter((entry) => entry.pages >= Math.min(needed, rivals.length))
    .map((entry) => ({
      term: entry.term,
      competitors: entry.pages,
      typical: Math.max(1, Math.round((median(entry.rates) * wordCount) / 1000)),
      bigram: entry.term.includes(" ")
    }))
    .sort((a, b) => b.competitors - a.competitors || Number(b.bigram) - Number(a.bigram) || b.typical - a.typical)
    .slice(0, 150);
  const rivalHeadings = new Map();
  for (const facts of rivals)
    for (const heading of new Set(facts.headings.map((text) => text.toLowerCase())))
      rivalHeadings.set(heading, (rivalHeadings.get(heading) || 0) + 1);
  const rivalSchema = new Map();
  for (const facts of rivals)
    for (const type of facts.schemaTypes) rivalSchema.set(type, (rivalSchema.get(type) || 0) + 1);
  const typical = (/** @type {"questions" | "images"} */ field) => median(rivals.map((facts) => facts[field]));
  return {
    keyword,
    needed,
    wordCount,
    headings: median(rivals.map((facts) => facts.headings.length)),
    questions: typical("questions"),
    images: typical("images"),
    competitors: rivals.map((facts) => ({
      url: facts.url,
      wordCount: facts.wordCount,
      headings: facts.headings.length
    })),
    terms,
    sections: [...rivalHeadings.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, 60)
      .map(([heading, count]) => ({ heading, competitors: count })),
    schema: [...rivalSchema.entries()].map(([type, count]) => ({ type, competitors: count })),
    overview: Boolean(String(overview || "").trim()),
    facts: buildFactBenchmark({ competitors: rivals, overview })
  };
}

/** @param {ContentBenchmark | null | undefined} benchmark
 * @param {PageFacts | null | undefined} page */
export function scoreAgainstBenchmark(benchmark, page) {
  const keyword = benchmark?.keyword || "";
  if (!page || !benchmark?.competitors?.length) return { status: "empty", keyword };
  const pageTerms = page.terms instanceof Map ? page.terms : new Map(page.terms || []);
  /** @type {(BenchmarkTerm & { yours: number })[]} */
  const common = (benchmark.terms || []).map((entry) => ({ ...entry, yours: pageTerms.get(entry.term) || 0 }));
  const missing = common.filter((entry) => entry.yours === 0);
  const thin = common.filter((entry) => entry.yours > 0 && entry.yours * 3 < entry.typical);
  const covered = common.length ? (common.length - missing.length - thin.length / 2) / common.length : 1;
  const targetWords = benchmark.wordCount;
  const lengthRatio = targetWords ? Math.min(1, page.wordCount / (targetWords * 0.8)) : 1;
  const placement = keywordPlacement(page, keyword);
  const placementScore = keyword
    ? [placement.title, placement.h1, placement.intro, placement.headings].filter(Boolean).length / 4
    : 1;
  const score = Math.round(covered * 60 + lengthRatio * 25 + placementScore * 15);
  const pageWords = new Set(pageTerms.keys());
  const headingGaps = (benchmark.sections || [])
    .filter(({ heading }) => {
      const key = headingKey(heading);
      return key.length && key.filter((word) => pageWords.has(word)).length / key.length < 0.5;
    })
    .slice(0, 12)
    .map(({ heading, competitors }) => ({ heading, competitors }));
  const schemaGaps = (benchmark.schema || [])
    .filter(({ type, competitors }) => competitors >= benchmark.needed && !page.schemaTypes.includes(type))
    .map(({ type, competitors }) => ({ type, competitors }));
  /** @type {string[]} */
  const actions = [];
  if (page.wordCount < targetWords * 0.8)
    actions.push(
      `Grow the page from ${page.wordCount} to about ${targetWords} ${forCount(targetWords, "word", "words")}, covering the topics below.`
    );
  const askedFor = missing.filter((entry) => entry.yoursOnly);
  const shared = missing.filter((entry) => !entry.yoursOnly);
  if (askedFor.length)
    actions.push(
      `Use these terms the brief asks for: ${askedFor
        .slice(0, 8)
        .map((entry) => entry.term)
        .join(", ")}.`
    );
  if (shared.length)
    actions.push(
      `Cover these terms the competing pages all use: ${shared
        .slice(0, 8)
        .map((entry) => entry.term)
        .join(", ")}.`
    );
  if (keyword && !placement.title) actions.push(`Put "${keyword}" in the title tag.`);
  if (keyword && !placement.h1) actions.push(`Put "${keyword}" in the H1.`);
  if (keyword && !placement.intro) actions.push(`Mention "${keyword}" in the first 100 words.`);
  if (headingGaps.length)
    actions.push(
      headingGaps[0].competitors
        ? `Add sections like "${headingGaps[0].heading}", which ${headingGaps[0].competitors} competing ${forCount(headingGaps[0].competitors, "page has", "pages have")}.`
        : `Add the "${headingGaps[0].heading}" section the brief asks for.`
    );
  if (
    /** @type {number} @description a missing count compares false */ (benchmark.questions) >= 2 &&
    page.questions < 2
  )
    actions.push("Answer the common questions in question-style headings, as the competing pages do.");
  const factCoverage = scoreFacts(benchmark.facts || [], page.sentences || []);
  const missingFacts = factCoverage ? factCoverage.facts.filter((fact) => !fact.covered) : [];
  if (factCoverage && factCoverage.score < 60 && missingFacts.length)
    actions.push(
      `Cover the facts the ${benchmark.overview ? "AI Overview and " : ""}competing pages share, starting with: "${missingFacts[0].text}"`
    );
  if (schemaGaps.length) actions.push(`Add ${schemaGaps.map((gap) => gap.type).join(", ")} structured data.`);
  return {
    status: "ready",
    keyword,
    score,
    grade: score >= 80 ? "strong" : score >= 60 ? "close" : "behind",
    page: {
      url: page.url,
      wordCount: page.wordCount,
      headings: page.headings.length,
      questions: page.questions,
      images: page.images,
      placement
    },
    benchmark: {
      competitors: benchmark.competitors,
      wordCount: targetWords,
      headings: benchmark.headings,
      questions: benchmark.questions,
      images: benchmark.images
    },
    terms: [...missing, ...thin, ...common.filter((entry) => !missing.includes(entry) && !thin.includes(entry))]
      .slice(0, 40)
      .map((entry) => ({
        term: entry.term,
        competitors: entry.competitors,
        typical: entry.typical,
        yours: entry.yours,
        status: entry.yours === 0 ? "missing" : entry.yours * 3 < entry.typical ? "thin" : "covered",
        ...(entry.yoursOnly ? { fromBrief: true } : {})
      })),
    missingCount: missing.length,
    headingGaps,
    schemaGaps,
    factCoverage,
    inclusiveLanguage: page.inclusive || [],
    actions
  };
}

/** @param {{ keyword?: string, page?: PageFacts, competitors?: unknown[], overview?: string }} [input] */
export function buildContentScore({ keyword = "", page, competitors = [], overview = "" } = {}) {
  const benchmark = buildContentBenchmark({ keyword, competitors, overview });
  if (!page || !benchmark) return { status: "empty", keyword };
  return scoreAgainstBenchmark(benchmark, page);
}

/** @param {unknown} text */
const escapeText = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function draftHtml({ title = "", body = "" } = {}) {
  const source = String(body || "").slice(0, 400_000);
  const html = /<(p|h[1-6]|ul|ol|li|div|section|article|table|img|br)\b/i.test(source)
    ? source
    : source
        .split(/\r?\n/)
        .map((line) => {
          const text = line.trim();
          const heading = text.match(/^(#{1,3})\s+(.+)$/);
          if (heading) return `<h${heading[1].length}>${escapeText(heading[2])}</h${heading[1].length}>`;
          if (/^[-*]\s+/.test(text)) return `<ul><li>${escapeText(text.replace(/^[-*]\s+/, ""))}</li></ul>`;
          return text ? `<p>${escapeText(text)}</p>` : "";
        })
        .join("\n");
  return `<html><head><title>${escapeText(title)}</title></head><body><main>${html}</main></body></html>`;
}

/** @param {ContentBenchmark | null | undefined} benchmark
 * @param {{ title?: string, body?: string, url?: string }} [draft] */
export function scoreDraft(benchmark, { title = "", body = "", url = "" } = {}) {
  return scoreAgainstBenchmark(benchmark, extractContentFacts(draftHtml({ title, body }), url));
}
