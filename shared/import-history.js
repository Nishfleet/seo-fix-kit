const LIST = 10;
const MOVE = 3;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

export function compareBacklinkImports(previous = [], current = [], previousImportedAt = "") {
  const domains = (rows) =>
    new Set(
      rows
        .map((row) => (row.source_host ? row.source_host.replace(/^www\./i, "").toLowerCase() : hostOf(row.source_url)))
        .filter(Boolean)
    );
  const before = domains(previous);
  const now = domains(current);
  if (!before.size || !now.size) return null;
  const added = [...now].filter((domain) => !before.has(domain)).sort();
  const gone = [...before].filter((domain) => !now.has(domain)).sort();
  return {
    status: "ready",
    previousImportedAt,
    previousDomains: before.size,
    domains: now.size,
    newCount: added.length,
    lostCount: gone.length,
    newDomains: added.slice(0, LIST),
    lostDomains: gone.slice(0, LIST)
  };
}

export function compareKeywordImports(previous = [], current = [], previousImportedAt = "") {
  const byQuery = (rows) => {
    const map = new Map();
    for (const row of rows) {
      const query = String(row.normalized_query || row.query || "")
        .trim()
        .toLowerCase();
      if (!query) continue;
      const old = map.get(query);
      const clicks = Number(row.clicks) || 0;
      const position = Number(row.position) || 0;
      if (!old || clicks > old.clicks) map.set(query, { query, clicks, position });
    }
    return map;
  };
  const before = byQuery(previous);
  const now = byQuery(current);
  if (!before.size || !now.size) return null;
  const moved = [...now.values()]
    .filter((row) => before.has(row.query) && row.position > 0 && before.get(row.query).position > 0)
    .map((row) => ({ query: row.query, from: before.get(row.query).position, to: row.position }))
    .map((row) => ({ ...row, from: Math.round(row.from * 10) / 10, to: Math.round(row.to * 10) / 10 }));
  const improved = moved.filter((row) => row.from - row.to >= MOVE).sort((a, b) => b.from - b.to - (a.from - a.to));
  const declined = moved.filter((row) => row.to - row.from >= MOVE).sort((a, b) => b.to - b.from - (a.to - a.from));
  const added = [...now.keys()].filter((query) => !before.has(query));
  const gone = [...before.keys()].filter((query) => !now.has(query));
  const total = (map) => [...map.values()].reduce((sum, row) => sum + row.clicks, 0);
  return {
    status: "ready",
    previousImportedAt,
    clicks: Math.round(total(now)),
    previousClicks: Math.round(total(before)),
    newCount: added.length,
    lostCount: gone.length,
    newQueries: added.sort().slice(0, LIST),
    lostQueries: gone.sort().slice(0, LIST),
    improved: improved.slice(0, LIST),
    declined: declined.slice(0, LIST)
  };
}
