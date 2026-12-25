const count = (value) => Math.max(0, Math.floor(Number(value) || 0));

/** @param {{ area?: string, critical?: number, warning?: number, notice?: number }} row */
const areaTotal = (row) => count(row.critical) + count(row.warning) + count(row.notice);

/** @param {{ report?: any, locked?: any }} input */
export function teaserStakes({ report = {}, locked = {} } = {}) {
  const problems = Array.isArray(locked.problems) ? locked.problems : null;
  const total = problems ? problems.length : count(locked.total);
  const critical = problems ? problems.filter((item) => item?.severity === "critical").length : count(locked.critical);
  const areas = problems ? problemAreas(problems) : locked.areas || [];
  const projected = report.projectedScore;
  const from = Number(projected?.from);
  const to = Number(projected?.to);
  const score =
    Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to, fixes: count(projected.fixes) } : null;
  const top = [...areas]
    .filter((row) => row?.area && areaTotal(row) > 0)
    .sort((a, b) => count(b.critical) - count(a.critical) || areaTotal(b) - areaTotal(a))[0];
  return {
    total,
    lead: critical > 0 ? { count: critical, kind: "critical" } : { count: total, kind: "problem" },
    score,
    clicks: count(locked.clicksAtStake),
    pages: count(locked.pages),
    topArea: top && areas.length > 1 ? { area: top.area, count: areaTotal(top), critical: count(top.critical) } : null
  };
}

/** @param {{ area?: string, severity?: string }[]} problems */
export function problemAreas(problems) {
  /** @type {Map<string, { area: string, critical: number, warning: number, notice: number }>} */
  const rows = new Map();
  for (const item of problems) {
    if (!item?.area) continue;
    const row = rows.get(item.area) || { area: item.area, critical: 0, warning: 0, notice: 0 };
    if (item.severity === "critical" || item.severity === "warning" || item.severity === "notice")
      row[item.severity] += 1;
    rows.set(item.area, row);
  }
  return [...rows.values()].sort(
    (a, b) => b.critical - a.critical || b.warning - a.warning || b.notice - a.notice || a.area.localeCompare(b.area)
  );
}
