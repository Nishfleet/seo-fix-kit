import { contentTokens } from "./aeo-signals.js";

const MAX_QUESTIONS = 8;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

const pageKey = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "").toLowerCase()}${parsed.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return "";
  }
};

const ownHost = (host, domain) => Boolean(domain) && (host === domain || host.endsWith(`.${domain}`));

export function promptMatch(keyword, prompt) {
  const wanted = contentTokens(keyword);
  if (!wanted.length) return 0;
  if (String(prompt).toLowerCase().includes(String(keyword).trim().toLowerCase())) return 1;
  const words = new Set(contentTokens(prompt));
  const share = wanted.filter((token) => words.has(token)).length / wanted.length;
  return share >= 0.6 ? share * 0.9 : 0;
}

export function editorAiVisibility({
  keyword = "",
  url = "",
  host = "",
  samples = [],
  lostCitations = [],
  overview = null,
  trackedAt = ""
} = {}) {
  const domain = String(host)
    .replace(/^www\./, "")
    .toLowerCase();
  const page = url ? pageKey(url) : "";
  const matches = new Map();
  for (const sample of samples) {
    if (sample.error) continue;
    const score = promptMatch(keyword, sample.prompt);
    if (score) matches.set(sample.prompt, Math.max(matches.get(sample.prompt) || 0, score));
  }
  const prompts = [...matches.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_QUESTIONS)
    .map(([prompt]) => prompt);
  const chosen = new Set(prompts);
  const engines = new Map(prompts.map((prompt) => [prompt, new Map()]));
  const ownPages = new Map();
  const rivals = new Map();
  let pageCitations = 0;
  const pagePrompts = new Set();
  for (const sample of samples) {
    if (sample.error || !chosen.has(sample.prompt)) continue;
    const cell = engines.get(sample.prompt).get(sample.provider) || {
      provider: sample.provider,
      asks: 0,
      named: 0,
      cited: 0
    };
    cell.asks += 1;
    if (sample.mentioned) cell.named += 1;
    if (sample.cited) cell.cited += 1;
    engines.get(sample.prompt).set(sample.provider, cell);
    for (const citation of Array.isArray(sample.citations) ? sample.citations : []) {
      const citedHost = hostOf(citation.url);
      if (!citedHost) continue;
      const key = pageKey(citation.url);
      if (ownHost(citedHost, domain)) {
        ownPages.set(key, { url: citation.url, count: (ownPages.get(key)?.count || 0) + 1 });
        if (page && key === page) {
          pageCitations += 1;
          pagePrompts.add(sample.prompt);
        }
      } else {
        const entry = rivals.get(key) || {
          url: citation.url,
          host: citedHost,
          title: String(citation.title || "").slice(0, 160),
          count: 0
        };
        entry.count += 1;
        rivals.set(key, entry);
      }
    }
  }
  const rank = (map, limit) =>
    [...map.values()].sort((a, b) => b.count - a.count || a.url.localeCompare(b.url)).slice(0, limit);
  const lost = lostCitations
    .filter(
      (row) =>
        chosen.has(row.prompt) ||
        promptMatch(keyword, row.prompt) ||
        (page && row.lostPage && pageKey(row.lostPage.url) === page)
    )
    .slice(0, 5)
    .map((row) => ({
      source: row.source,
      prompt: row.prompt,
      lostPage: row.lostPage?.url || "",
      citesInstead: (row.replacedPages || []).map((item) => item.url).slice(0, 3),
      withinNoise: Boolean(row.withinNoise)
    }));
  return {
    keyword,
    trackedAt,
    questions: prompts.map((prompt) => ({ prompt, engines: [...engines.get(prompt).values()] })),
    ownPages: rank(ownPages, 5),
    rivalPages: rank(rivals, 8),
    page: page ? { url, citations: pageCitations, prompts: [...pagePrompts].slice(0, 5) } : null,
    lost,
    overview: overview
      ? {
          shown: Boolean(overview.shown),
          cited: Boolean(overview.cited),
          citedUrl: overview.citedUrl || "",
          pageCited: page && overview.citedUrl ? pageKey(overview.citedUrl) === page : null,
          sources: (overview.sources || []).slice(0, 8),
          checkedAt: overview.checkedAt || ""
        }
      : null
  };
}
