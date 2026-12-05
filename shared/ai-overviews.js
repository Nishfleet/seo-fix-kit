import { registrableDomain } from "./link-graph.js";

function reference(row) {
  const url = String(row?.url || row?.link || "");
  const domain = registrableDomain(url) || registrableDomain(`https://${String(row?.domain || "")}/`);
  if (!domain) return null;
  return { url: url.slice(0, 500), domain, title: String(row?.title || row?.source || "").slice(0, 200) };
}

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

function collectDataForSeoReferences(item) {
  const nested = Array.isArray(item?.items) ? item.items.flatMap((child) => child?.references || []) : [];
  return [...(Array.isArray(item?.references) ? item.references : []), ...nested];
}

function overviewText(item) {
  const own = String(item?.markdown || item?.text || "");
  const nested = Array.isArray(item?.items) ? item.items.map((child) => child?.text || "").join(" ") : "";
  return (own || nested).replace(/\s+/g, " ").trim().slice(0, 600);
}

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
          references: uniqueReferences(collectDataForSeoReferences(overview))
        }
      : { shown: false, text: "", references: [] }
  };
}

export function parseDataForSeoAiMode(payload) {
  const items = payload?.tasks?.[0]?.result?.[0]?.items;
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) return { shown: false, text: "", references: [] };
  const answer = rows.find((row) => row?.type === "ai_overview") || rows[0];
  return {
    shown: true,
    text: overviewText(answer),
    references: uniqueReferences(rows.flatMap(collectDataForSeoReferences))
  };
}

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
    references: uniqueReferences(Array.isArray(refs) ? refs : [])
  };
}

export function overviewCitation(overview, domain) {
  if (!overview?.shown) return { cited: false, rank: 0, url: "" };
  const index = overview.references.findIndex((ref) => ref.domain === domain);
  return index < 0
    ? { cited: false, rank: 0, url: "" }
    : { cited: true, rank: index + 1, url: overview.references[index].url };
}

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
