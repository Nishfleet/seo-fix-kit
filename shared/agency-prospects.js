/** @typedef {{ status: string, host?: unknown, need?: number | null, score?: number | null, critical?: number | null, warnings?: number | null, notices?: number | null, top?: { title: string }[] | null }} ProspectRow */

/** @template {ProspectRow} T @param {T[]} [rows] @returns {T[]} */
export function rankProspects(rows = []) {
  /** @type {Record<string, number>} */
  const order = { done: 0, running: 1, queued: 2, failed: 3 };
  return [...rows].sort(
    (a, b) =>
      (order[a.status] ?? 4) - (order[b.status] ?? 4) ||
      (b.need || 0) - (a.need || 0) ||
      String(a.host).localeCompare(String(b.host))
  );
}

/** @param {ProspectRow[]} [rows] */
export function prospectRows(rows = []) {
  return [
    ["rank", "site", "need", "score", "critical", "warnings", "notices", "top problems", "status"],
    ...rankProspects(rows).map((row, index) => [
      index + 1,
      row.host,
      row.status === "done" ? row.need : "",
      row.score ?? "",
      row.critical,
      row.warnings,
      row.notices,
      (row.top || []).map((item) => item.title).join(" | "),
      row.status
    ])
  ];
}
