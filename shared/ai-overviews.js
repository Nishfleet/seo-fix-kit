import { registrableDomain } from "./link-graph.js";

/** @typedef {{ url: string, domain: string, title: string }} OverviewReference */

/** @param {any} row @returns {OverviewReference | null} */
function reference(row) {
  const url = String(row?.url || row?.link || "");
  const domain = registrableDomain(url) || registrableDomain(`https://${String(row?.domain || "")}/`);
  if (!domain) return null;
  return { url: url.slice(0, 500), domain, title: String(row?.title || row?.source || "").slice(0, 200) };
}

/** @param {any[]} rows @returns {OverviewReference[]} */
function uniqueReferences(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const ref = reference(row);
    if (!ref) continue;
    const key = ref.url || ref.domain;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out.slice(0, 20);
}

/** @param {any} item @returns {any[]} */
function collectDataForSeoReferences(item) {
  const nested = Array.isArray(item?.items)
    ? item.items.flatMap((/** @type {any} */ child) => child?.references || [])
    : [];
  return [...(Array.isArray(item?.references) ? item.references : []), ...nested];
}

export const OVERVIEW_FULL_TEXT = 4000;

/** @param {any} item @param {number} [limit] @returns {string} */
function overviewText(item, limit = 600) {
  const own = String(item?.markdown || item?.text || "");
  const nested = Array.isArray(item?.items)
    ? item.items.map((/** @type {any} */ child) => child?.text || "").join("\n")
    : "";
  const text = own || nested;
  return limit > 600 ? text.trim().slice(0, limit) : text.replace(/\s+/g, " ").trim().slice(0, limit);
}

/** @param {any} payload */
export function parseDataForSeoSerp(payload) {
  const items = payload?.tasks?.[0]?.result?.[0]?.items;
  const rows = Array.isArray(items) ? items : [];
  const organic = rows
    .filter((row) => row?.type === "organic")
    .map((row, index) => ({
      position: Number(row.rank_group) || index + 1,
      url: String(row.url || ""),
      domain: registrableDomain(row.url),
      title: String(row.title || "").slice(0, 200)
    }))
    .filter((row) => row.domain)
    .sort((a, b) => a.position - b.position)
    .slice(0, 10);
  const overview = rows.find((row) => row?.type === "ai_overview");
  return {
    organic,
    aiOverview: overview
      ? {
          shown: true,
          text: overviewText(overview),
          fullText: overviewText(overview, OVERVIEW_FULL_TEXT),
          references: uniqueReferences(collectDataForSeoReferences(overview))
        }
      : { shown: false, text: "", references: [] }
  };
}

const SITE_CARD_TYPES = /site|navigation|brand/i;

/** @param {any} row @returns {boolean} */
function isAnswer(row) {
  if (!row || typeof row !== "object") return false;
  if (row.type === "ai_overview") return true;
  if (SITE_CARD_TYPES.test(String(row.type || ""))) return false;
  return Boolean(overviewText(row)) || collectDataForSeoReferences(row).length > 0;
}

/** @param {any[]} rows */
function siteCardOf(rows) {
  const card = rows.find(
    (row) =>
      row && row.type !== "ai_overview" && SITE_CARD_TYPES.test(String(row.type || "")) && (row.url || row.domain)
  );
  if (!card) return { shown: false, domain: "", url: "", sitelinks: [] };
  const url = String(card.url || (card.domain ? `https://${card.domain}/` : "")).slice(0, 500);
  const links = [card.links, card.sitelinks, card.items].find(Array.isArray) || [];
  return {
    shown: true,
    domain: registrableDomain(url) || registrableDomain(`https://${String(card.domain || "")}/`),
    url,
    sitelinks: links
      .map((link) => ({ title: String(link?.title || "").slice(0, 120), url: String(link?.url || "").slice(0, 500) }))
      .filter((link) => link.url)
      .slice(0, 8)
  };
}

/** @param {any} payload */
export function parseDataForSeoAiMode(payload) {
  const items = payload?.tasks?.[0]?.result?.[0]?.items;
  const rows = Array.isArray(items) ? items : [];
  const siteCard = siteCardOf(rows);
  const answers = rows.filter(isAnswer);
  if (!answers.length) return { shown: false, text: "", references: [], siteCard };
  const answer = answers.find((row) => row.type === "ai_overview") || answers[0];
  return {
    shown: true,
    text: overviewText(answer),
    references: uniqueReferences(answers.flatMap(collectDataForSeoReferences)),
    siteCard
  };
}

/** @param {string} query @param {any} answer @param {string} domain @param {string[]} [competitors] */
export function brandSiteCard(query, answer, domain, competitors = []) {
  const card = answer?.siteCard || { shown: false, domain: "" };
  const owner = !card.shown
    ? "none"
    : card.domain === domain
      ? "you"
      : competitors.includes(card.domain)
        ? "rival"
        : "other";
  return {
    query,
    shown: Boolean(card.shown),
    owner,
    domain: card.domain || "",
    url: card.url || "",
    answerShown: Boolean(answer?.shown)
  };
}

/** @param {any} payload */
export function parseSerperOverview(payload) {
  const block = payload?.aiOverview || payload?.ai_overview || null;
  if (!block) return null;
  const refs = block.references || block.sources || block.citations || [];
  return {
    shown: true,
    text: String(block.text || block.snippet || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 600),
    fullText: String(block.text || block.snippet || "")
      .trim()
      .slice(0, OVERVIEW_FULL_TEXT),
    references: uniqueReferences(Array.isArray(refs) ? refs : [])
  };
}

/** @param {any} overview @param {string} domain @returns {{ cited: boolean, rank: number, url: string }} */
export function overviewCitation(overview, domain) {
  if (!overview?.shown) return { cited: false, rank: 0, url: "" };
  const index = overview.references.findIndex((/** @type {OverviewReference} */ ref) => ref.domain === domain);
  return index < 0
    ? { cited: false, rank: 0, url: "" }
    : { cited: true, rank: index + 1, url: overview.references[index].url };
}

/** @param {any[]} rows */
export function aiOverviewSummary(rows) {
  const known = rows.filter((row) => row.aiOverview);
  const shown = known.filter((row) => row.aiOverview.shown);
  const cited = shown.filter((row) => row.aiOverview.cited);
  const rivals = new Map();
  for (const row of shown) {
    for (const domain of row.aiOverview.rivalsCited || []) rivals.set(domain, (rivals.get(domain) || 0) + 1);
  }
  const sources = new Map();
  for (const row of shown) {
    for (const domain of new Set(row.aiOverview.sources || [])) sources.set(domain, (sources.get(domain) || 0) + 1);
  }
  return {
    checked: known.length,
    shown: shown.length,
    cited: cited.length,
    missed: shown.length - cited.length,
    rivals: [...rivals.entries()].sort((a, b) => b[1] - a[1]).map(([domain, count]) => ({ domain, count })),
    topSources: [...sources.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([domain, count]) => ({ domain, count }))
  };
}
