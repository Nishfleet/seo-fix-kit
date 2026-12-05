const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const MIN_PAGE_CHANGE = 3;

export function pacificDate(now, daysBack = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(now - daysBack * DAY_MS));
}

export function searchPulseRanges(now = Date.now()) {
  return {
    hours: { startDate: pacificDate(now, 9), endDate: pacificDate(now) },
    day: { startDate: pacificDate(now, 1), endDate: pacificDate(now, 1) },
    weekBefore: { startDate: pacificDate(now, 8), endDate: pacificDate(now, 8) }
  };
}

const total = (rows) =>
  rows.reduce((sum, row) => ({ clicks: sum.clicks + row.clicks, impressions: sum.impressions + row.impressions }), {
    clicks: 0,
    impressions: 0
  });

function hourRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      at: Date.parse(String(row?.keys?.[0] || "")),
      hour: String(row?.keys?.[0] || ""),
      clicks: Number(row?.clicks) || 0,
      impressions: Number(row?.impressions) || 0
    }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => a.at - b.at);
}

function pageChanges(day, weekBefore) {
  const clicks = (rows) => {
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      const page = String(row?.keys?.[0] || "");
      if (page) map.set(page, (map.get(page) || 0) + (Number(row?.clicks) || 0));
    }
    return map;
  };
  const now = clicks(day);
  const before = clicks(weekBefore);
  const changes = [...new Set([...now.keys(), ...before.keys()])]
    .map((page) => ({ page, clicks: now.get(page) || 0, previousClicks: before.get(page) || 0 }))
    .map((row) => ({ ...row, change: row.clicks - row.previousClicks }))
    .filter((row) => Math.abs(row.change) >= MIN_PAGE_CHANGE);
  return {
    rising: changes
      .filter((row) => row.change > 0)
      .sort((a, b) => b.change - a.change || a.page.localeCompare(b.page))
      .slice(0, 5),
    falling: changes
      .filter((row) => row.change < 0)
      .sort((a, b) => a.change - b.change || a.page.localeCompare(b.page))
      .slice(0, 5)
  };
}

export function buildSearchPulse({ hours, day, weekBefore, ranges }) {
  const rows = hourRows(hours);
  if (!rows.length) return null;
  const latest = rows.at(-1).at;
  const last24 = total(rows.filter((row) => row.at > latest - DAY_MS));
  const weekAgo24 = total(rows.filter((row) => row.at > latest - DAY_MS - WEEK_MS && row.at <= latest - WEEK_MS));
  const hasWeekAgo = rows[0].at <= latest - WEEK_MS - DAY_MS + HOUR_MS;
  return {
    updatedThrough: rows.at(-1).hour,
    last24,
    weekAgo24: hasWeekAgo ? weekAgo24 : null,
    hours: rows
      .filter((row) => row.at > latest - 2 * DAY_MS)
      .map(({ hour, clicks, impressions }) => ({ hour, clicks, impressions })),
    day: ranges?.day?.startDate || "",
    weekBeforeDay: ranges?.weekBefore?.startDate || "",
    pages: pageChanges(day, weekBefore)
  };
}
