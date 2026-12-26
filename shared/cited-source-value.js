import { CITATION_DIRECTORIES } from "./citation-directories.js";
import { registrableDomain } from "./link-graph.js";
import { sourcePlatform } from "./ai-visibility-depth.js";

export const CITED_SOURCE_LIMITS = Object.freeze({ rows: 25, checked: 10, priced: 6 });
export const TIME_COST_USD = 25;
export const PAID_POST_ESTIMATE_USD = 300;
const MIN_PRICE_USD = 20;
const MAX_PRICE_USD = 20_000;

const COMMUNITY = new Set(["reddit", "quora", "youtube", "linkedin", "x", "facebook", "medium", "github", "tiktok"]);
const REVIEW_SITES = new Set(["g2", "capterra", "trustpilot"]);
const DIRECTORY_NAMES = new Set(
  CITATION_DIRECTORIES.filter((row) => registrableDomain(row.domain) === row.domain)
    .map((row) => row.domain.split(".")[0])
    .filter((name) => name.length > 3)
);
const SKIP = new Set(["google.com", "bing.com", "vertexaisearch.cloud.google.com", "googleusercontent.com"]);

export const COST_TIERS = Object.freeze({
  community: { label: "Free: post it yourself", basis: "Anyone can post or answer here" },
  listing: { label: "Free listing", basis: "A free basic profile or listing; paid upgrades are optional" },
  editorial: {
    label: "Free editorial",
    basis: "No sign they sell posts: pitch the editor with data, a quote or a tool"
  },
  paid: { label: "Paid post", basis: "They sell posts" }
});

/** @param {string} value */
function cleanUrl(value) {
  try {
    const url = new URL(value);
    url.hash = "";
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

/** @param {any[]} samples stored answers
 * @param {(citation: any) => string} hostOf
 * @param {{ ownHost?: string, competitorHosts?: string[] }} [options]
 * @returns {any[]} third-party domains the answers cite, most cited first */
export function citedSourceDomains(samples, hostOf, { ownHost = "", competitorHosts = [] } = {}) {
  const own = registrableDomain(ownHost);
  const rivals = new Set(competitorHosts.map((host) => registrableDomain(host)).filter(Boolean));
  const domains = new Map();
  for (const sample of samples || []) {
    if (sample.error) continue;
    const seen = new Set();
    for (const citation of sample.citations || []) {
      const host = hostOf(citation);
      const domain = registrableDomain(host);
      const url = cleanUrl(citation?.url);
      if (!domain || domain === own || rivals.has(domain) || SKIP.has(domain)) continue;
      const entry = domains.get(domain) || {
        domain,
        host,
        answers: 0,
        prompts: new Set(),
        engines: new Set(),
        urls: new Map(),
        named: 0
      };
      if (url) entry.urls.set(url, (entry.urls.get(url) || 0) + 1);
      if (!seen.has(domain)) {
        seen.add(domain);
        entry.answers += 1;
        if (sample.mentioned) entry.named += 1;
        if (sample.prompt) entry.prompts.add(sample.prompt);
        if (sample.provider) entry.engines.add(sample.provider);
      }
      domains.set(domain, entry);
    }
  }
  return [...domains.values()]
    .sort((a, b) => b.answers - a.answers || b.prompts.size - a.prompts.size || a.domain.localeCompare(b.domain))
    .slice(0, CITED_SOURCE_LIMITS.rows)
    .map((entry) => ({
      domain: entry.domain,
      answers: entry.answers,
      prompts: entry.prompts.size,
      examplePrompts: [...entry.prompts].slice(0, 3),
      engines: [...entry.engines].sort(),
      namedInAnswers: entry.named,
      urls: [...entry.urls.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([url]) => url),
      platform: sourcePlatform(entry.host) || sourcePlatform(entry.domain)
    }));
}

const PRICE = /(?:(?:US)?\$|USD\s?)\s?(\d{1,3}(?:,\d{3})+|\d{2,5})(?:\.\d{2})?|(\d{2,5})\s?(?:USD|dollars)\b/gi;
const PRICE_CONTEXT = /\b(post|article|sponsor|guest|link|placement|publish|listing|feature|advertis)/i;

/** @param {string} text a page's visible text
 * @returns {number | null} the lowest US dollar price stated next to post, link or sponsorship words */
export function salePagePrice(text) {
  const source = String(text || "");
  let best = null;
  for (const match of source.matchAll(PRICE)) {
    const value = Number(String(match[1] || match[2]).replace(/,/g, ""));
    if (!(value >= MIN_PRICE_USD && value <= MAX_PRICE_USD)) continue;
    const around = source.slice(Math.max(0, match.index - 120), match.index + match[0].length + 120);
    if (!PRICE_CONTEXT.test(around)) continue;
    if (best === null || value < best) best = value;
  }
  return best;
}

export const PAID_SPOT_NOTE =
  "A post labelled as sponsored may carry less weight than an editorial mention, so ask the same site about an editorial mention first";

/** @param {any} row a cited domain, after any page check
 * @returns {{ tier: string, label: string, costUsd: number, costSource: string, basis: string }} */
export function placementCost(row) {
  if (row.sellsPosts?.length) {
    const priced = Number(row.price) > 0;
    return {
      tier: "paid",
      label: COST_TIERS.paid.label,
      costUsd: priced ? Number(row.price) : PAID_POST_ESTIMATE_USD,
      costSource: priced ? "their page" : "estimate",
      basis: `${
        priced
          ? `${row.sellsPosts.join(", ")}; price stated on ${row.pricePage || "their page"}`
          : `${row.sellsPosts.join(", ")}; no price on their page, so a typical $${PAID_POST_ESTIMATE_USD} sponsored post is assumed`
      }. ${PAID_SPOT_NOTE}`
    };
  }
  const tier = COMMUNITY.has(row.platform)
    ? "community"
    : REVIEW_SITES.has(row.platform) || DIRECTORY_NAMES.has(row.domain.split(".")[0])
      ? "listing"
      : "editorial";
  const basis =
    tier === "editorial" && row.checked === false ? "Not checked for paid posts yet" : COST_TIERS[tier].basis;
  return { tier, label: COST_TIERS[tier].label, costUsd: 0, costSource: "estimate", basis };
}

/** @param {any[]} rows cited domains, after any page check
 * @returns {any[]} cheapest per citation first, with costPerCitation and valueScore (citations per $100; free
 *   placements counted at TIME_COST_USD of your time) */
export function rankCitedSources(rows) {
  return (rows || [])
    .map((row) => {
      const cost = placementCost(row);
      const effective = Math.max(cost.costUsd, TIME_COST_USD);
      return {
        ...row,
        cost,
        costPerCitation: Math.round((cost.costUsd / Math.max(row.answers, 1)) * 100) / 100,
        valueScore: Math.round(((row.answers * 100) / effective) * 10) / 10
      };
    })
    .sort(
      (a, b) =>
        a.costPerCitation - b.costPerCitation ||
        b.valueScore - a.valueScore ||
        b.prompts - a.prompts ||
        a.domain.localeCompare(b.domain)
    );
}
