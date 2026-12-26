import { AI_FIX_LIMITS, descriptionPixels, titlePixels } from "./ai-page-fixes.js";
import { contentWords } from "./content-score.js";

export const BRIEF_SECONDARY_CANDIDATES = 9;
const BOILERPLATE =
  /^(related|share|comments?|leave a (reply|comment)|about the author|table of contents|contents|subscribe|newsletter|recent posts|you may also like|sources|references)\b/i;

/** @param {unknown} text */
const sentence = (text) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .trim();
/** @param {string} text */
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);
/** @param {unknown} text */
const key = (text) =>
  sentence(text)
    .toLowerCase()
    .replace(/[?:.!]+$/, "");

/** @param {string} text
 * @param {number} limit
 * @param {(value: string) => number} measure */
function fit(text, limit, measure) {
  let out = sentence(text);
  while (out && measure(out) > limit)
    out = out
      .split(" ")
      .slice(0, -1)
      .join(" ")
      .replace(/[,:;-]+$/, "");
  return out;
}

/** @typedef {{ level: number, text: string }} OutlineHeading
 * @typedef {{ text: string, pages: number, spots: number[], children: Map<string, { text: string, pages: number }> }} Section
 * @typedef {{ h2: string, competitors: number, h3: string[] }} OutlineEntry
 * @typedef {{ url: string, title?: string, h1?: string, indexable?: boolean, status?: number, inlinks?: number | string }} SitePage
 * @typedef {{ keyword: string, monthly?: number | null, cpc?: number | null, difficulty?: number | null,
 *   intent?: string | null }} KeywordMetric
 * @typedef {{ wordCount?: number, terms?: { term: string, bigram?: boolean }[] }} BriefBenchmark */

/** @param {unknown[]} rivals page facts
 * @param {unknown[]} [questions] */
export function briefOutline(rivals, questions = []) {
  /** @type {Map<string, Section>} */
  const sections = new Map();
  for (const facts of /** @type {({ outline?: OutlineHeading[] } | null)[]} @description page facts */ (rivals)) {
    const outline = Array.isArray(facts?.outline) ? facts.outline : [];
    const h2s = outline.filter((heading) => heading.level === 2);
    const seen = new Set();
    /** @type {string | null} */
    let current = null;
    outline.forEach((heading) => {
      const name = key(heading.text);
      if (!name || BOILERPLATE.test(name)) return;
      if (heading.level === 2) {
        current = name;
        if (seen.has(name)) return;
        seen.add(name);
        /** @type {Section} */
        const entry = sections.get(name) || { text: sentence(heading.text), pages: 0, spots: [], children: new Map() };
        entry.pages += 1;
        entry.spots.push(h2s.length > 1 ? h2s.findIndex((item) => key(item.text) === name) / (h2s.length - 1) : 0);
        sections.set(name, entry);
      } else if (current && sections.has(current)) {
        const children = /** @type {Section} @description has() was just checked */ (sections.get(current)).children;
        children.set(name, { text: sentence(heading.text), pages: (children.get(name)?.pages || 0) + 1 });
      }
    });
  }
  const shared = [...sections.values()].filter((entry) => entry.pages >= 2);
  const chosen = (shared.length >= 3 ? shared : [...sections.values()].sort((a, b) => b.pages - a.pages).slice(0, 6))
    .map((entry) => ({ ...entry, spot: entry.spots.reduce((sum, value) => sum + value, 0) / entry.spots.length }))
    .sort((a, b) => a.spot - b.spot || b.pages - a.pages)
    .slice(0, 10);
  const asked = new Set(chosen.flatMap((entry) => [...entry.children.keys()]));
  const faq = questions
    .map(sentence)
    .filter((question) => question && !asked.has(key(question)))
    .slice(0, 6);
  return [
    ...chosen.map((entry) => ({
      h2: entry.text,
      competitors: entry.pages,
      h3: [...entry.children.values()]
        .sort((a, b) => b.pages - a.pages)
        .slice(0, 4)
        .map((child) => child.text)
    })),
    ...(faq.length ? [{ h2: "Questions people ask", competitors: 0, h3: faq }] : [])
  ];
}

/** @param {unknown} keyword
 * @param {{ h2: string, competitors: number }[]} outline */
export function briefTitle(keyword, outline) {
  const lead = capital(sentence(keyword));
  const topics = outline.filter((entry) => entry.competitors > 0).map((entry) => entry.h2.toLowerCase());
  const title = fit(
    topics.length ? `${lead}: ${topics.slice(0, 2).join(" and ")}` : `${lead}: a complete guide`,
    AI_FIX_LIMITS.titlePx,
    titlePixels
  );
  const covers = topics.slice(0, 3);
  const meta = fit(
    covers.length
      ? `${lead}: ${covers.join(", ")}, plus answers to the questions people ask most.`
      : `What to know about ${sentence(keyword).toLowerCase()}, with answers to the questions people ask most.`,
    AI_FIX_LIMITS.descriptionPx,
    descriptionPixels
  );
  return { title, metaDescription: meta };
}

/** @param {SitePage[] | null | undefined} pages
 * @param {unknown} keyword
 * @param {{ exclude?: string, limit?: number }} [options] */
export function internalLinkSources(pages, keyword, { exclude = "", limit = 5 } = {}) {
  const wanted = new Set(contentWords(keyword));
  if (!wanted.size) return [];
  return (Array.isArray(pages) ? pages : [])
    .filter(
      (page) =>
        page?.url &&
        page.url !== exclude &&
        page.indexable !== false &&
        !(/** @type {number} @description a missing status compares false */ (page.status) >= 300)
    )
    .map((page) => {
      const own = new Set(
        contentWords(`${page.title || ""} ${page.h1 || ""} ${String(page.url).replace(/[/_.-]+/g, " ")}`)
      );
      const matches = [...wanted].filter((word) => own.has(word)).length;
      return { url: page.url, title: page.title || page.h1 || "", matches, inlinks: Number(page.inlinks) || 0 };
    })
    .filter((page) => page.matches > 0)
    .sort((a, b) => b.matches - a.matches || b.inlinks - a.inlinks || a.url.localeCompare(b.url))
    .slice(0, limit)
    .map(({ url, title, matches }) => ({ url, title, sharedWords: matches }));
}

/** @param {BriefBenchmark | null | undefined} benchmark
 * @param {unknown} keyword */
export function secondaryCandidates(benchmark, keyword) {
  const target = key(keyword);
  return (benchmark?.terms || [])
    .filter((entry) => entry.bigram && !target.includes(entry.term))
    .slice(0, BRIEF_SECONDARY_CANDIDATES)
    .map((entry) => entry.term);
}

/** @param {{ keyword: string, benchmark?: BriefBenchmark | null,
 *   rivals?: unknown[], questions?: string[],
 *   metrics?: { keywords?: KeywordMetric[] } | null, pages?: SitePage[], exclude?: string }} input */
export function buildBriefPlan({
  keyword,
  benchmark,
  rivals = [],
  questions = [],
  metrics = null,
  pages = [],
  exclude = ""
}) {
  const outline = briefOutline(rivals, questions);
  const byKeyword = new Map((metrics?.keywords || []).map((row) => [row.keyword.toLowerCase(), row]));
  const target = byKeyword.get(sentence(keyword).toLowerCase()) || null;
  const secondary = metrics
    ? [...byKeyword.values()]
        .filter((row) => row.keyword.toLowerCase() !== sentence(keyword).toLowerCase() && (row.monthly || 0) > 0)
        .sort(
          (a, b) =>
            /** @type {number} @description filtered to above zero */ (b.monthly) -
            /** @type {number} @description filtered to above zero */ (a.monthly)
        )
        .slice(0, 8)
        .map((row) => ({ keyword: row.keyword, monthly: row.monthly, cpc: row.cpc, difficulty: row.difficulty }))
    : secondaryCandidates(benchmark, keyword).map((term) => ({
        keyword: term,
        monthly: null,
        cpc: null,
        difficulty: null
      }));
  return {
    target: {
      keyword: sentence(keyword),
      monthly: target?.monthly ?? null,
      cpc: target?.cpc ?? null,
      difficulty: target?.difficulty ?? null,
      intent: target?.intent ?? null
    },
    secondary,
    volumesFrom: metrics ? "dataforseo" : null,
    targetWords: benchmark?.wordCount || null,
    outline,
    questions: questions.map(sentence).filter(Boolean).slice(0, 10),
    ...briefTitle(keyword, outline),
    rivalTitles: /** @type {{ title?: string }[]} @description page facts */ (rivals)
      .map((facts) => facts.title)
      .filter(Boolean)
      .slice(0, 5),
    internalLinks: internalLinkSources(pages, keyword, { exclude })
  };
}
