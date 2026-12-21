const count = (value) => Math.max(0, Math.floor(Number(value) || 0));

/** @param {{ area?: string, critical?: number, warning?: number, notice?: number }} row */
const areaTotal = (row) => count(row.critical) + count(row.warning) + count(row.notice);

/** @param {{ report?: any, locked?: any }} input */
export function teaserStakes({ report = {}, locked = {} } = {}) {
  const total = count(locked.total);
  const critical = count(locked.critical);
  const projected = report.projectedScore;
  const from = Number(projected?.from);
  const to = Number(projected?.to);
  const score =
    Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to, fixes: count(projected.fixes) } : null;
  const top = [...(locked.areas || [])]
    .filter((row) => row?.area && areaTotal(row) > 0)
    .sort((a, b) => count(b.critical) - count(a.critical) || areaTotal(b) - areaTotal(a))[0];
  return {
    total,
    lead: critical > 0 ? { count: critical, kind: "critical" } : { count: total, kind: "problem" },
    score,
    clicks: count(locked.clicksAtStake),
    pages: count(locked.pages),
    topArea:
      top && (locked.areas || []).length > 1
        ? { area: top.area, count: areaTotal(top), critical: count(top.critical) }
        : null
  };
}
