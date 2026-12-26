import { brandSentences, looksLikeList, sourcePlatform } from "./ai-visibility-depth.js";
import { citationHost } from "./ai-visibility.js";
import { SKIP_DOMAINS } from "./citation-gap.js";
import { factKey } from "./fact-coverage.js";
import { registrableDomain } from "./link-graph.js";
import { cleanText } from "./text.js";

export const CONSENSUS_LIMITS = Object.freeze({
  claims: 12,
  pages: 8,
  pageText: 6000,
  claimWords: 30,
  minWords: 5,
  pitchMax: 5,
  backers: 8,
  prompts: 2
});

export const CLAIM_KINDS = Object.freeze({
  what: "What you are",
  best_for: "Who it's for",
  position: "Best or leading",
  award: "Award or rating",
  price: "Price",
  fact: "Number or fact",
  specialty: "Specialty"
});

export const CONSENSUS_STATUS = Object.freeze({
  only_you: "Only your site says this",
  thin: "One outside source",
  backed: "Backed by others"
});

/** @typedef {"only_you" | "thin" | "backed"} ConsensusStatus */
/** @typedef {{ name?: string, host?: string, aliases?: string[] }} Brand */
/** @typedef {{ title?: string, h1s?: string[], description?: string, bodyText?: string, leadText?: string }} PageFactsSource */
/** @typedef {{ finalUrl?: string, url?: string, rendered?: PageFactsSource, static?: PageFactsSource }} ReportPage */
/** @typedef {{ url?: string, title?: string, h1?: string, description?: string }} PageSummary */
/** @typedef {{ pages?: ReportPage[], pageSummaries?: PageSummary[] }} ClaimsReport */
/** @typedef {{ url: string, title: string, h1: string, description: string, text: string }} ClaimPage */
/** @typedef {{ text: string, kind: string, page: string, key: string[] }} Claim */
/** @typedef {{ url: string, title?: string }} Citation */
/** @typedef {{ error?: unknown, citations?: Citation[], prompt?: string, mentioned?: boolean, excerpt?: string, text?: string, provider?: string }} AnswerSample */
/** @typedef {{ title?: string, snippet?: string, domain?: string, url?: string }} Mention */
/** @typedef {{ source_host?: string, source_url?: string, anchor_text?: string }} Backlink */
/** @typedef {{ domain: string, url: string, title: string, cited: number, list: boolean, review: boolean, prompts: Set<string> }} PoolEntry */
/** @typedef {{ domain: string, via: string, url: string }} Backer */

const KIND_ORDER = ["what", "position", "best_for", "award", "specialty", "price", "fact"];
/** @type {Array<[string, RegExp]>} */
const KIND_TESTS = [
  ["price", /(?:[$€£¥₹]\s?\d|\b\d[\d,.]*\s?(?:usd|eur|gbp|dollars|euros|pounds)\b)/i],
  [
    "award",
    /\b(awards?|awarded|winner|won|certified|accredited|recogni[sz]ed by|featured (?:in|on)|as seen (?:in|on)|rated \d|\d(?:\.\d)?\s?stars?|michelin|ranked)\b/i
  ],
  [
    "best_for",
    /\b(?:best|ideal|perfect|built|designed|made|great|tailored) for\b|\bfor (?:small|busy|growing|local|first[- ]time|beginners|families|teams|startups|agencies|freelancers)\b/i
  ],
  [
    "position",
    /\b(best|#1|no\.\s?1|number one|leading|top[- ]rated|largest|biggest|oldest|fastest|first|only (?:one|company|provider|platform|store|shop|place))\b/i
  ],
  [
    "specialty",
    /\b(speciali[sz](?:e|es|ed|ing|ists?|ty)|experts? (?:in|at)|known for|famous for|focus(?:es|ed)? on)\b/i
  ],
  [
    "fact",
    /\b\d[\d,.]*\+?\s?(?:%|customers|clients|users|years|stores|locations|countries|cities|reviews|projects|members|businesses|companies|brands|patients|students|employees|staff)\b|\b(?:since|founded in|established in|est\.)\s+(?:19|20)\d\d\b/i
  ]
];
const NOISE =
  /\b(cookies?|privacy|javascript|newsletter|subscribe|sign up|log ?in|all rights reserved|terms of (?:use|service)|add to cart|skip to)\b|©/i;
const PAGE_PICKS = [
  /about|company|story|who-we-are/i,
  /pric|plans?\b|menu|rates/i,
  /features?|product|services?|what-we-do/i,
  /awards?|press|reviews?|testimonials?/i,
  /faq|why/i
];
const UNPITCHABLE = new Set(["reddit", "quora", "x", "facebook", "youtube", "tiktok", "wikipedia", "github"]);
const REVIEW_SITES = new Set(["g2", "capterra"]);

/** @param {unknown} text */
const words = (text) =>
  String(text || "")
    .split(/\s+/)
    .filter(Boolean);
/** @param {string} value */
const pathOf = (value) => {
  try {
    return new URL(value).pathname || "/";
  } catch {
    return String(value || "");
  }
};

/** @param {ReportPage} page @returns {ClaimPage} */
function pageFacts(page) {
  /** @type {PageFactsSource} */
  const facts = page?.rendered?.title ? page.rendered : page?.static || {};
  return {
    url: String(page?.finalUrl || page?.url || ""),
    title: String(facts.title || page?.static?.title || ""),
    h1: String((facts.h1s || page?.static?.h1s || [])[0] || ""),
    description: String(facts.description || page?.static?.description || ""),
    text: String(page?.rendered?.bodyText || page?.static?.bodyText || facts.leadText || "").slice(
      0,
      CONSENSUS_LIMITS.pageText
    )
  };
}

/** @param {ClaimsReport | null | undefined} report @returns {ClaimPage[]} */
function pickPages(report) {
  const pages = (Array.isArray(report?.pages) ? report.pages : []).map(pageFacts).filter((page) => page.url);
  if (!pages.length) {
    return (Array.isArray(report?.pageSummaries) ? report.pageSummaries : []).map((page) => ({
      url: String(page.url || ""),
      title: String(page.title || ""),
      h1: String(page.h1 || ""),
      description: String(page.description || ""),
      text: ""
    }));
  }
  const chosen = [pages[0]];
  for (const pattern of PAGE_PICKS) {
    const found = pages.find((page) => !chosen.includes(page) && pattern.test(pathOf(page.url)));
    if (found) chosen.push(found);
  }
  for (const page of pages) {
    if (chosen.length >= CONSENSUS_LIMITS.pages) break;
    if (!chosen.includes(page)) chosen.push(page);
  }
  return chosen.slice(0, CONSENSUS_LIMITS.pages);
}

/** @param {unknown} text */
function splitSentences(text) {
  return String(text || "")
    .split(/(?<=[.!?])\s+(?=["“(]?[\p{Lu}\p{N}$€£])|\s*[\n|•·]\s*/u)
    .map((part) => cleanText(part, 400))
    .filter(Boolean);
}

/** @param {string} sentence @returns {string} */
export function claimKind(sentence) {
  return KIND_TESTS.find(([, pattern]) => pattern.test(sentence))?.[0] || "";
}

/** @param {Brand} [brand] */
function brandTokens(brand = {}) {
  const host = String(brand.host || "").split(".")[0] || "";
  return new Set(factKey([brand.name, ...(brand.aliases || []), host].join(" ")));
}

/** @param {string} text */
function mainClause(text) {
  const [first] = String(text).split(/,\s+|\s+[-–—]\s+|;\s+/);
  return words(first).length >= 4 ? first : text;
}

/** @param {string} text @param {Set<string>} brandKey */
function claimKey(text, brandKey) {
  return factKey(mainClause(text)).filter((token) => !brandKey.has(token));
}

/** @param {ClaimsReport | null | undefined} report a saved site report @param {{ brand?: Brand, facts?: string }} [site]
 * @returns {Claim[]} */
export function extractClaims(report, site = {}) {
  const brandKey = brandTokens(site.brand);
  /** @type {{ text: string, kind: string, page: string }[]} */
  const candidates = [];
  const pages = pickPages(report);
  const home = pages[0];
  if (home) {
    const what = [home.description, home.h1, home.title]
      .map((value) => cleanText(value, 300))
      .find((value) => {
        const count = words(value).length;
        return count >= 4 && !NOISE.test(value);
      });
    if (what) candidates.push({ text: what, kind: "what", page: home.url });
  }
  const ownerFacts = splitSentences(site.facts || "").map((text) => ({ text, page: "" }));
  const pageLines = pages.flatMap((page) =>
    [page.h1, page.description, ...splitSentences(page.text)].map((text) => ({ text, page: page.url }))
  );
  for (const line of [...ownerFacts, ...pageLines]) {
    const text = cleanText(line.text, 400);
    const count = words(text).length;
    if (count < CONSENSUS_LIMITS.minWords || count > CONSENSUS_LIMITS.claimWords * 2 || NOISE.test(text)) continue;
    const kind = claimKind(text);
    if (!kind) continue;
    candidates.push({ text: words(text).slice(0, CONSENSUS_LIMITS.claimWords).join(" "), kind, page: line.page });
  }
  /** @type {Claim[]} */
  const claims = [];
  for (const candidate of candidates) {
    const key = claimKey(candidate.text, brandKey);
    if (key.filter((token) => !/\d/.test(token)).length < 2) continue;
    const keySet = new Set(key);
    const duplicate = claims.some((claim) => {
      const shared = claim.key.filter((token) => keySet.has(token)).length;
      return shared / Math.min(claim.key.length, key.length) >= 0.6;
    });
    if (duplicate) continue;
    claims.push({ ...candidate, key });
  }
  return claims
    .map((claim, index) => ({ claim, index }))
    .sort((a, b) => KIND_ORDER.indexOf(a.claim.kind) - KIND_ORDER.indexOf(b.claim.kind) || a.index - b.index)
    .slice(0, CONSENSUS_LIMITS.claims)
    .map(({ claim }) => claim);
}

/** @param {{ key: string[] }} claim @param {string} text */
export function claimMatches(claim, text) {
  const tokens = new Set(factKey(text));
  const numbers = claim.key.filter((token) => /\d/.test(token));
  const plain = claim.key.filter((token) => !/\d/.test(token));
  if (numbers.length && !numbers.every((token) => tokens.has(token))) return false;
  const shared = plain.filter((token) => tokens.has(token)).length;
  if (numbers.length) return shared >= Math.min(1, plain.length);
  const need = plain.length <= 3 ? plain.length : Math.max(3, Math.ceil(plain.length * 0.35));
  return shared >= need;
}

/** @param {unknown} value */
function domainOf(value) {
  return registrableDomain(
    String(value || "")
      .replace(/^https?:\/\//i, "")
      .split("/")[0]
  );
}

/** @param {Brand} [brand] */
function brandNames(brand = {}) {
  return [brand.name, ...(brand.aliases || []), brand.host].filter(Boolean);
}

/** @param {AnswerSample[]} samples @param {{ own: string, rivals: Set<string> }} context @returns {PoolEntry[]} */
function citedPool(samples, { own, rivals }) {
  /** @type {Map<string, PoolEntry>} */
  const pool = new Map();
  for (const sample of samples) {
    if (sample.error) continue;
    for (const citation of sample.citations || []) {
      const host = citationHost(citation);
      const domain = registrableDomain(host);
      if (!domain || domain === own || rivals.has(domain) || SKIP_DOMAINS.has(domain)) continue;
      const platform = sourcePlatform(host);
      if (UNPITCHABLE.has(platform)) continue;
      const entry = pool.get(domain) || {
        domain,
        url: String(citation.url || ""),
        title: cleanText(citation.title, 160),
        cited: 0,
        list: false,
        review: REVIEW_SITES.has(platform),
        prompts: new Set()
      };
      entry.cited += 1;
      entry.prompts.add(String(sample.prompt || ""));
      if (!entry.list && looksLikeList(citation)) {
        entry.list = true;
        entry.url = String(citation.url || entry.url);
        entry.title = cleanText(citation.title, 160) || entry.title;
      }
      pool.set(domain, entry);
    }
  }
  return [...pool.values()];
}

/** @param {Claim} claim @param {PoolEntry[]} pool @param {{ backers: Map<string, Backer>, linked: Set<string> }} context */
function pitchFor(claim, pool, { backers, linked }) {
  const claimTokens = new Set(claim.key.filter((token) => !/\d/.test(token)));
  const scored = pool
    .filter((entry) => !backers.has(entry.domain))
    .map((entry) => {
      const related = [...entry.prompts].filter((prompt) => factKey(prompt).some((token) => claimTokens.has(token)));
      const score = related.length * 3 + (entry.list ? 2 : 0) + (entry.review ? 2 : 0) + Math.min(entry.cited, 5) * 0.5;
      return { entry, related, score };
    })
    .sort((a, b) => b.score - a.score || b.entry.cited - a.entry.cited || a.entry.domain.localeCompare(b.entry.domain));
  return scored.slice(0, CONSENSUS_LIMITS.pitchMax).map(({ entry, related }) => ({
    domain: entry.domain,
    url: entry.url,
    title: entry.title,
    cited: entry.cited,
    kind: entry.review ? "review" : entry.list ? "list" : "editorial",
    prompts: (related.length ? related : [...entry.prompts]).slice(0, CONSENSUS_LIMITS.prompts),
    linksToYou: linked.has(entry.domain)
  }));
}

/** @param {{ claims?: Claim[], samples?: AnswerSample[], mentions?: Mention[], backlinks?: Backlink[], host?: string, brand?: Brand, competitors?: Array<{ host?: string } | null | undefined> }} [input] */
export function consensusCheck({
  claims = [],
  samples = [],
  mentions = [],
  backlinks = [],
  host = "",
  brand = {},
  competitors = []
} = {}) {
  const own = registrableDomain(host || brand.host || "");
  const rivals = new Set(competitors.map((rival) => registrableDomain(rival?.host || "")).filter(Boolean));
  /** @param {string} domain */
  const outside = (domain) => Boolean(domain) && domain !== own && !rivals.has(domain);
  const names = brandNames({ ...brand, host: brand.host || host });
  const answered = samples.filter((sample) => !sample.error);
  const linked = new Set(backlinks.map((row) => domainOf(row.source_host || row.source_url)).filter(outside));
  const pool = citedPool(samples, { own, rivals });
  const rows = claims.map((claim) => {
    /** @type {Map<string, Backer>} */
    const backers = new Map();
    /** @param {string} domain @param {string} via @param {unknown} url */
    const add = (domain, via, url) => {
      if (!outside(domain) || backers.has(domain)) return;
      backers.set(domain, { domain, via, url: String(url || "") });
    };
    /** @type {Set<string | undefined>} */
    const engines = new Set();
    let repeats = 0;
    let ownOnly = 0;
    for (const sample of answered) {
      if (sample.mentioned === false) continue;
      const lines = brandSentences(sample.excerpt || sample.text || "", names);
      if (!lines.some((line) => claimMatches(claim, line))) continue;
      repeats += 1;
      engines.add(sample.provider);
      const cited = (sample.citations || [])
        .map((citation) => ({ domain: registrableDomain(citationHost(citation)), url: citation.url }))
        .filter((row) => outside(row.domain));
      if (!cited.length) ownOnly += 1;
      for (const row of cited) add(row.domain, "ai", row.url);
    }
    for (const row of mentions) {
      if (claimMatches(claim, `${row.title || ""} ${row.snippet || ""}`))
        add(domainOf(row.domain || row.url), "mention", row.url);
    }
    for (const row of backlinks) {
      if (row.anchor_text && claimMatches(claim, row.anchor_text))
        add(domainOf(row.source_host || row.source_url), "link", row.source_url);
    }
    const count = backers.size;
    /** @type {ConsensusStatus} */
    const status = count >= 2 ? "backed" : count === 1 ? "thin" : "only_you";
    return {
      text: claim.text,
      kind: claim.kind,
      page: claim.page || "",
      status,
      label: CONSENSUS_STATUS[status],
      sources: count,
      backers: [...backers.values()].slice(0, CONSENSUS_LIMITS.backers),
      ai: { repeats, ownOnly, engines: [...engines].sort() },
      pitch: status === "backed" ? [] : pitchFor(claim, pool, { backers, linked })
    };
  });
  const rank = { only_you: 0, thin: 1, backed: 2 };
  rows.sort((a, b) => rank[a.status] - rank[b.status]);
  return {
    claims: rows,
    counts: {
      claims: rows.length,
      onlyYou: rows.filter((row) => row.status === "only_you").length,
      thin: rows.filter((row) => row.status === "thin").length,
      backed: rows.filter((row) => row.status === "backed").length
    },
    checked: { answers: answered.length, mentions: mentions.length, links: backlinks.length, pitchPool: pool.length }
  };
}
