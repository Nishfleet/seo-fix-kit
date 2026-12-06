import { AI_FIX_LIMITS, descriptionPixels, titlePixels } from "./ai-page-fixes.js";
import { contentWords } from "./content-score.js";

export const BRIEF_SECONDARY_CANDIDATES = 9;
const BOILERPLATE =
  /^(related|share|comments?|leave a (reply|comment)|about the author|table of contents|contents|subscribe|newsletter|recent posts|you may also like|sources|references)\b/i;

const sentence = (text) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .trim();
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);
const key = (text) =>
  sentence(text)
    .toLowerCase()
    .replace(/[?:.!]+$/, "");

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

export function briefOutline(rivals, questions = []) {
  const sections = new Map();
  for (const facts of rivals) {
    const outline = Array.isArray(facts?.outline) ? facts.outline : [];
    const h2s = outline.filter((heading) => heading.level === 2);
    const seen = new Set();
    let current = null;
    outline.forEach((heading) => {
      const name = key(heading.text);
      if (!name || BOILERPLATE.test(name)) return;
      if (heading.level === 2) {
        current = name;
        if (seen.has(name)) return;
        seen.add(name);
        const entry = sections.get(name) || { text: sentence(heading.text), pages: 0, spots: [], children: new Map() };
        entry.pages += 1;
        entry.spots.push(h2s.length > 1 ? h2s.findIndex((item) => key(item.text) === name) / (h2s.length - 1) : 0);
        sections.set(name, entry);
      } else if (current && sections.has(current)) {
        const children = sections.get(current).children;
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

export function internalLinkSources(pages, keyword, { exclude = "", limit = 5 } = {}) {
  const wanted = new Set(contentWords(keyword));
  if (!wanted.size) return [];
  return (Array.isArray(pages) ? pages : [])
    .filter((page) => page?.url && page.url !== exclude && page.indexable !== false && !(page.status >= 300))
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

export function secondaryCandidates(benchmark, keyword) {
  const target = key(keyword);
  return (benchmark?.terms || [])
    .filter((entry) => entry.bigram && !target.includes(entry.term))
    .slice(0, BRIEF_SECONDARY_CANDIDATES)
    .map((entry) => entry.term);
}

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
        .sort((a, b) => b.monthly - a.monthly)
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
    rivalTitles: rivals
      .map((facts) => facts.title)
      .filter(Boolean)
      .slice(0, 5),
    internalLinks: internalLinkSources(pages, keyword, { exclude })
  };
}
