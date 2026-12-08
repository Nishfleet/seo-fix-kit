import { hasNoindex } from "./robots-directives.js";
import { pageKey } from "./search-data.js";

export const GOLDEN_MAX_POSITION = 10;
export const GOLDEN_CURVE_POSITIONS = 20;
export const GOLDEN_BUCKET_MIN_IMPRESSIONS = 100;
export const GOLDEN_PAGE_LIMIT = 15;
export const GOLDEN_QUERY_LIMIT = 5;
export const GOLDEN_WINDOW_DAYS = 28;
export const GOLDEN_MIN_DAYS_AFTER = 7;
const FALLBACK_CTR = [0.28, 0.155, 0.11, 0.08, 0.06, 0.045, 0.035, 0.028, 0.023, 0.02];
const DAY_MS = 86_400_000;

const fallbackCtr = (rank) => (rank <= FALLBACK_CTR.length ? FALLBACK_CTR[rank - 1] : 0.01);
const rankOf = (position) => Math.min(GOLDEN_CURVE_POSITIONS, Math.max(1, Math.round(Number(position) || 0)));
const round1 = (value) => Math.round(value * 10) / 10;
const round4 = (value) => Math.round(value * 10000) / 10000;

export function siteCtrCurve(rows = []) {
  const buckets = Array.from({ length: GOLDEN_CURVE_POSITIONS }, () => ({ clicks: 0, impressions: 0 }));
  for (const row of rows) {
    if (!(row.position >= 1) || !(row.impressions > 0)) continue;
    const bucket = buckets[rankOf(row.position) - 1];
    bucket.clicks += row.clicks;
    bucket.impressions += row.impressions;
  }
  const measured = buckets.map((bucket) =>
    bucket.impressions >= GOLDEN_BUCKET_MIN_IMPRESSIONS ? bucket.clicks / bucket.impressions : null
  );
  let siteWeight = 0;
  let typicalWeight = 0;
  measured.forEach((ctr, index) => {
    if (ctr === null) return;
    siteWeight += ctr * buckets[index].impressions;
    typicalWeight += fallbackCtr(index + 1) * buckets[index].impressions;
  });
  const scale = typicalWeight > 0 ? Math.min(3, Math.max(0.2, siteWeight / typicalWeight)) : 1;
  const points = [];
  let ceiling = 1;
  for (let index = 0; index < GOLDEN_CURVE_POSITIONS; index += 1) {
    const fromSite = measured[index] !== null;
    const raw = fromSite ? measured[index] : fallbackCtr(index + 1) * scale;
    const ctr = Math.min(ceiling, raw);
    ceiling = ctr;
    points.push({
      position: index + 1,
      ctr: round4(ctr),
      impressions: buckets[index].impressions,
      source: fromSite ? "site" : "estimated"
    });
  }
  return { points, measuredPositions: measured.filter((ctr) => ctr !== null).length, scale: round4(scale) };
}

export const curveCtr = (curve, position) => curve?.points?.[rankOf(position) - 1]?.ctr || 0;

function inspectionGate(inspection) {
  if (!inspection) return null;
  if (!inspection.indexed) return inspection.problems?.[0] || "Google has not indexed it";
  if (inspection.googleCanonical && pageKey(inspection.googleCanonical) !== pageKey(inspection.url))
    return "Google treats another URL as the main version";
  if (inspection.problems?.length) return inspection.problems[0];
  return null;
}

const notBrand = (/** @type {string} */ query) => query === null;

export function goldenPages(rows = [], { brandMatch = notBrand, inspections = [], minImpressions = 100 } = {}) {
  const nonBrand = rows.filter((row) => !brandMatch(row.query));
  const curve = siteCtrCurve(nonBrand);
  const pages = new Map();
  for (const row of nonBrand) {
    if (!(row.position >= 1) || row.position > GOLDEN_MAX_POSITION || !(row.impressions > 0)) continue;
    const key = pageKey(row.page);
    if (!key) continue;
    const page = pages.get(key) || { url: row.page, impressions: 0, clicks: 0, weighted: 0, expected: 0, queries: [] };
    page.impressions += row.impressions;
    page.clicks += row.clicks;
    page.weighted += row.position * row.impressions;
    page.expected += curveCtr(curve, row.position) * row.impressions;
    page.queries.push({
      query: row.query,
      impressions: row.impressions,
      clicks: row.clicks,
      position: round1(row.position)
    });
    pages.set(key, page);
  }
  const inspected = new Map(inspections.map((entry) => [pageKey(entry.url), entry]));
  const scored = [];
  const blocked = [];
  for (const [key, page] of pages) {
    if (page.impressions < minImpressions) continue;
    const ctr = page.clicks / page.impressions;
    const expectedCtr = page.expected / page.impressions;
    const missedClicks = page.impressions * (expectedCtr - ctr);
    if (missedClicks < 1) continue;
    const item = {
      url: page.url,
      impressions: page.impressions,
      clicks: page.clicks,
      position: round1(page.weighted / page.impressions),
      ctr: round4(ctr),
      expectedCtr: round4(expectedCtr),
      missedClicks: Math.round(missedClicks),
      queries: [...page.queries].sort((a, b) => b.impressions - a.impressions).slice(0, GOLDEN_QUERY_LIMIT),
      indexChecked: inspected.has(key)
    };
    const reason = inspectionGate(inspected.get(key));
    if (reason) blocked.push({ url: page.url, missedClicks: item.missedClicks, reason });
    else scored.push(item);
  }
  scored.sort((a, b) => b.missedClicks - a.missedClicks);
  blocked.sort((a, b) => b.missedClicks - a.missedClicks);
  return {
    curve,
    pages: scored.slice(0, GOLDEN_PAGE_LIMIT),
    blocked: blocked.slice(0, GOLDEN_PAGE_LIMIT),
    candidates: scored.length
  };
}

function crawlGate(page) {
  if (!page) return null;
  const status = Number(page.status ?? 200);
  if (status < 200 || status >= 300) return `It returns HTTP ${status}`;
  const noindex = page.indexability?.reasons?.some((reason) => reason?.code === "noindex");
  if (
    noindex ||
    [page.rendered?.robots, page.static?.robots, page.headers?.["x-robots-tag"]].some((value) => hasNoindex(value))
  )
    return "It is marked noindex";
  const finalUrl = page.finalUrl || page.url;
  if (page.url && finalUrl && pageKey(finalUrl) !== pageKey(page.url)) return "It redirects to another URL";
  const canonical = page.rendered?.canonical || page.static?.canonical || page.canonical || "";
  if (canonical && pageKey(canonical) && pageKey(canonical) !== pageKey(finalUrl))
    return "Its canonical tag points to another URL";
  return null;
}

export function gateGoldenPages(golden, crawled = []) {
  if (!golden?.pages) return golden || null;
  const byKey = new Map();
  for (const page of crawled || []) {
    for (const url of [page?.url, page?.finalUrl]) {
      const key = pageKey(url);
      if (key && !byKey.has(key)) byKey.set(key, page);
    }
  }
  const pages = [];
  const blocked = [...(golden.blocked || [])];
  for (const item of golden.pages) {
    const page = byKey.get(pageKey(item.url));
    const reason = crawlGate(page);
    if (reason) blocked.push({ url: item.url, missedClicks: item.missedClicks, reason });
    else pages.push({ ...item, crawled: Boolean(page), pageUrl: page ? page.finalUrl || page.url : "" });
  }
  blocked.sort((a, b) => b.missedClicks - a.missedClicks);
  return { ...golden, pages, blocked: blocked.slice(0, GOLDEN_PAGE_LIMIT) };
}

export function goldenQueryHints(report = {}) {
  const hints = new Map();
  for (const page of report?.searchOpportunities?.goldenPages?.pages || []) {
    const queries = (page.queries || []).map((query) => String(query.query || "")).filter(Boolean);
    if (!queries.length) continue;
    hints.set(pageKey(page.pageUrl || page.url), queries.slice(0, GOLDEN_QUERY_LIMIT));
  }
  return hints;
}

const dayNumber = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export function measureGoldenPage(baseline, { appliedAt = null, daily = [], now = Date.now(), lagDays = 3 } = {}) {
  const before = {
    clicks: Number(baseline.clicks) || 0,
    impressions: Number(baseline.impressions) || 0,
    ctr: Number(baseline.impressions) ? round4(Number(baseline.clicks) / Number(baseline.impressions)) : 0
  };
  if (!appliedAt) return { status: "not-applied", before, after: null, change: null };
  const start = dayNumber(isoDay(Date.parse(appliedAt))) + 1;
  const lastComplete = dayNumber(isoDay(now - lagDays * DAY_MS));
  const end = Math.min(start + GOLDEN_WINDOW_DAYS - 1, lastComplete);
  const days = Math.max(0, end - start + 1);
  if (days < GOLDEN_MIN_DAYS_AFTER) return { status: "waiting", days, before, after: null, change: null };
  const key = pageKey(baseline.pageUrl);
  let clicks = 0;
  let impressions = 0;
  for (const row of daily) {
    if (pageKey(row.page) !== key) continue;
    const day = dayNumber(row.day);
    if (day < start || day > end) continue;
    clicks += Number(row.clicks) || 0;
    impressions += Number(row.impressions) || 0;
  }
  const after = { clicks, impressions, ctr: impressions ? clicks / impressions : 0, days };
  const scale = GOLDEN_WINDOW_DAYS / days;
  return {
    status: days >= GOLDEN_WINDOW_DAYS ? "done" : "measuring",
    days,
    before,
    after: { ...after, ctr: round4(after.ctr) },
    change: {
      ctrPoints: round4(after.ctr - before.ctr),
      clicksPer28Days: Math.round(clicks * scale - before.clicks)
    }
  };
}
