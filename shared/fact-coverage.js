import { STOPWORDS } from "./stopwords.js";

export const FACT_LIMIT = 25;
const SENTENCES_PER_PAGE = 400;
const MATCH_SHARE = 0.6;
const MIN_KEY = 3;
const LONG_RUN = 60;
const WINDOW = 40;

/** @param {string} word */
const stem = (word) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/** @typedef {{ text: string, key: string[], fact: boolean }} FactSentence */
/** @typedef {{ text: string, key: string[], competitors: number, overview: boolean }} Fact */

/** @param {unknown} text */
export function factKey(text) {
  const tokens = String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .split(/[^\p{L}\p{N}.%]+/u)
    .map((token) => token.replace(/^\.+|\.+$/g, ""))
    .filter((token) => (/\d/.test(token) ? true : token.length > 2 && !STOPWORDS.has(token)))
    .map(stem);
  return [...new Set(tokens)];
}

/** @param {unknown[]} [blocks]
 * @returns {FactSentence[]} */
export function factSentences(blocks = []) {
  /** @type {FactSentence[]} */
  const out = [];
  for (const block of blocks) {
    for (const raw of String(block || "").split(/(?<=[.!?])\s+(?=["“(]?[\p{Lu}\p{N}])/u)) {
      const all = raw.replace(/\s+/g, " ").trim().split(" ");
      const long = all.length > LONG_RUN;
      for (let start = 0; start < all.length; start += long ? WINDOW : all.length) {
        const text = all.slice(start, start + (long ? WINDOW : all.length)).join(" ");
        const count = text.split(" ").length;
        if (count < 4) continue;
        const key = factKey(text);
        if (key.length < MIN_KEY) continue;
        out.push({ text: text.slice(0, 300), key, fact: !long && count >= 6 && count <= 45 && key.length >= 4 });
        if (out.length >= SENTENCES_PER_PAGE) return out;
      }
    }
  }
  return out;
}

/** @param {Iterable<string>} a
 * @param {Set<string>} b */
const overlap = (a, b) => {
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared;
};

/** @param {Set<string>} a
 * @param {Set<string>} b */
function sameFact(a, b) {
  const shared = overlap(a, b);
  return shared >= MIN_KEY && shared / Math.min(a.size, b.size) >= MATCH_SHARE;
}

/** @param {unknown} text */
export function overviewBlocks(text) {
  return String(text || "")
    .replace(/[#*_>`]+/g, " ")
    .split(/\n+|(?<=[.!?])\s+/)
    .filter(Boolean);
}

/** @param {{ competitors?: Array<{ sentences?: FactSentence[] | null }>, overview?: string }} [input]
 * @returns {Fact[]} */
export function buildFactBenchmark({ competitors = [], overview = "" } = {}) {
  const candidates = [
    ...factSentences(overviewBlocks(overview))
      .filter((row) => row.key.length >= MIN_KEY)
      .map((row) => ({ ...row, source: "overview" })),
    ...competitors.flatMap((facts, index) =>
      (facts.sentences || []).filter((row) => row.fact).map((row) => ({ ...row, source: `rival-${index}` }))
    )
  ];
  /** @type {Array<{ text: string, key: Set<string>, sources: Set<string> }>} */
  const clusters = [];
  for (const candidate of candidates) {
    const key = new Set(candidate.key);
    const home = clusters.find((cluster) => sameFact(cluster.key, key));
    if (home) home.sources.add(candidate.source);
    else clusters.push({ text: candidate.text, key, sources: new Set([candidate.source]) });
  }
  return clusters
    .map((cluster) => {
      const overviewHas = cluster.sources.has("overview");
      const rivals = [...cluster.sources].filter((source) => source !== "overview").length;
      return { text: cluster.text, key: [...cluster.key], competitors: rivals, overview: overviewHas };
    })
    .filter((fact) => fact.overview || fact.competitors >= 2)
    .sort(
      (a, b) =>
        Number(b.overview && b.competitors > 0) - Number(a.overview && a.competitors > 0) ||
        b.competitors - a.competitors ||
        Number(b.overview) - Number(a.overview)
    )
    .slice(0, FACT_LIMIT);
}

/** @param {{ key?: string[] }} fact
 * @param {Set<string>[]} sentenceKeys */
export function factCovered(fact, sentenceKeys) {
  const key = fact.key || [];
  if (!key.length) return false;
  return sentenceKeys.some((sentence) => overlap(key, sentence) / key.length >= MATCH_SHARE);
}

/** @param {Array<{ text?: string, key?: string[], competitors?: number, overview?: unknown }>} [facts]
 * @param {Array<{ key?: string[] }>} [sentences] */
export function scoreFacts(facts = [], sentences = []) {
  if (!facts.length) return null;
  const keys = sentences.map((row) => new Set(row.key || []));
  const rows = facts.map((fact) => ({
    text: fact.text,
    competitors: fact.competitors,
    overview: Boolean(fact.overview),
    covered: factCovered(fact, keys)
  }));
  const covered = rows.filter((row) => row.covered).length;
  return {
    score: Math.round((covered / rows.length) * 100),
    covered,
    total: rows.length,
    facts: [...rows.filter((row) => !row.covered), ...rows.filter((row) => row.covered)]
  };
}
