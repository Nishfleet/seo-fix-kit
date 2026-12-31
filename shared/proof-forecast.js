/** @typedef {{ status?: string, range?: { startDate?: string, endDate?: string } | null, strikingDistance?: ReturnType<typeof import("./search-opportunities.js").strikingDistancePages> }} ForecastOpportunities */
/** @typedef {{ keywords?: { keyword?: string, aiOverview?: unknown }[] }} ForecastRankTracking */
/** @typedef {{ searchOpportunities?: ForecastOpportunities | null, search_opportunities?: ForecastOpportunities | null, rankTracking?: ForecastRankTracking | null, rank_tracking?: ForecastRankTracking | null }} ForecastReport */
/** @typedef {{ position: number, clicks: number, gain: number }} ForecastTarget */
/** @typedef {{ query: string, url: string, position: number, monthlyImpressions: number, clicksNow: number, aiOverview: boolean | null, targets: ForecastTarget[] }} ForecastRow */
/** @typedef {{ day: string, page?: string, clicks?: number, impressions?: number, keyEvents?: number, revenue?: number }} DailyRow */
/** @typedef {{ id?: string, label?: string, source?: string, appliedAt?: string, pages?: string[] }} FixApplication */
/** @typedef {{ startedAt?: string, endedAt?: string | null, testPages?: string[], controlPages?: string[] }} SplitTest */
/** @typedef {{ now?: number, windowDays?: number }} ImpactOptions */

const DAY_MS = 86_400_000;
export const IMPACT_WINDOW_DAYS = 28;
export const MIN_DAYS_AFTER = 7;
export const TYPICAL_CTR = [0.28, 0.155, 0.11, 0.08, 0.06, 0.045, 0.035, 0.028, 0.023, 0.02];
export const AI_OVERVIEW_SOURCE = "https://ahrefs.com/blog/ai-overviews-reduce-clicks-update/";
export const FORECAST_TARGETS = [3, 1];

/** @param {unknown} position */
export function typicalCtr(position) {
  const rank = Math.max(1, Math.round(Number(position) || 0));
  if (rank <= TYPICAL_CTR.length) return TYPICAL_CTR[rank - 1];
  return rank <= 20 ? 0.01 : 0.003;
}

/** @param {unknown} position */
export function aiOverviewFactor(position) {
  const rank = Math.max(1, Math.round(Number(position) || 1));
  if (rank === 1) return 0.42;
  if (rank >= 10) return 0.806;
  return 0.492 + ((0.806 - 0.492) * (rank - 2)) / 8;
}

/** @param {string} [value] */
export const pageKey = (value = "") => {
  try {
    const url = new URL(value);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
    return `${url.hostname.replace(/^www\./, "").toLowerCase()}${path}`;
  } catch {
    return "";
  }
};

/** @param {string | number} value */
const day = (value) => new Date(value).toISOString().slice(0, 10);
/** @param {string | number} value @param {number} days */
const addDays = (value, days) => day(Date.parse(`${day(value)}T00:00:00Z`) + days * DAY_MS);
/** @param {Record<string, unknown>[]} rows @param {string} field */
const sum = (rows, field) => rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
/** @param {number} value @param {number} [places] */
const rounded = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

/** @param {ForecastReport} [report] */
export function searchForecast(report = {}) {
  const opportunities = report.searchOpportunities || report.search_opportunities;
  if (opportunities?.status !== "ready") return { status: "skipped" };
  const range = opportunities.range || {};
  const days =
    range.startDate && range.endDate
      ? Math.max(1, Math.round((Date.parse(range.endDate) - Date.parse(range.startDate)) / DAY_MS) + 1)
      : IMPACT_WINDOW_DAYS;
  const perMonth = 30 / days;
  const tracked = new Map(
    ((report.rankTracking || report.rank_tracking)?.keywords || []).map((row) => [
      String(row.keyword || "").toLowerCase(),
      row
    ])
  );
  /** @type {ForecastRow[]} */
  const rows = [];
  for (const page of opportunities.strikingDistance || []) {
    for (const query of page.queries || []) {
      const monthlyImpressions = query.impressions * perMonth;
      const serp = tracked.get(String(query.query).toLowerCase());
      const aiOverview = serp ? Boolean(serp.aiOverview) : null;
      const now = monthlyImpressions * typicalCtr(query.position) * (aiOverview ? aiOverviewFactor(query.position) : 1);
      const targets = FORECAST_TARGETS.filter((target) => target < query.position).map((target) => {
        const clicks = monthlyImpressions * typicalCtr(target) * (aiOverview ? aiOverviewFactor(target) : 1);
        return { position: target, clicks: Math.round(clicks), gain: Math.max(0, Math.round(clicks - now)) };
      });
      if (!targets.length) continue;
      rows.push({
        query: query.query,
        url: page.url,
        position: query.position,
        monthlyImpressions: Math.round(monthlyImpressions),
        clicksNow: Math.round(now),
        aiOverview,
        targets
      });
    }
  }
  if (!rows.length) return { status: "empty" };
  rows.sort((a, b) => b.targets[0].gain - a.targets[0].gain);
  /** @param {number} position */
  const gainAt = (position) =>
    rows.reduce((total, row) => total + (row.targets.find((target) => target.position === position)?.gain || 0), 0);
  return {
    status: "ready",
    rows: rows.slice(0, 25),
    totals: {
      queries: rows.length,
      gainAtTop3: gainAt(3),
      gainAtTop1: gainAt(1),
      withAiOverview: rows.filter((row) => row.aiOverview).length
    },
    note: "Monthly clicks at the target position use typical click rates, lowered where Google shows an AI Overview for the search.",
    source: AI_OVERVIEW_SOURCE
  };
}

/** @param {{ id?: unknown, pageUrl?: string, pages?: string[] }[]} [findings] @param {{ status?: string, windowDays?: number, pages?: { url: string, clicks: number }[] } | null} [searchPerformance] */
export function clicksAtStake(findings = [], searchPerformance = null) {
  const pages = new Map(
    (searchPerformance?.status === "ready" ? searchPerformance.pages || [] : []).map((page) => [
      pageKey(page.url),
      page
    ])
  );
  const windowDays = Number(searchPerformance?.windowDays) || IMPACT_WINDOW_DAYS;
  /** @type {Map<string, number>} */
  const byFinding = new Map();
  /** @type {Set<string>} */
  const counted = new Set();
  let total = 0;
  if (!pages.size) return { byFinding, total };
  for (const finding of findings) {
    const urls = [finding.pageUrl, ...(finding.pages || [])].filter(Boolean);
    let clicks = 0;
    for (const url of new Set(urls.map(pageKey))) {
      const page = pages.get(url);
      if (!page) continue;
      const monthly = (page.clicks * 30) / windowDays;
      clicks += monthly;
      if (!counted.has(url)) {
        counted.add(url);
        total += monthly;
      }
    }
    if (clicks > 0) byFinding.set(String(finding.id), Math.round(clicks));
  }
  return { byFinding, total: Math.round(total) };
}

/** @param {DailyRow[]} rows @param {string} from @param {string} to */
function windowTotals(rows, from, to) {
  const inside = rows.filter((row) => row.day >= from && row.day <= to);
  return {
    clicks: sum(inside, "clicks"),
    impressions: sum(inside, "impressions"),
    keyEvents: sum(inside, "keyEvents")
  };
}

/** @param {FixApplication[]} [applications] @param {DailyRow[]} [daily] @param {ImpactOptions} [options] */
export function fixImpact(applications = [], daily = [], { now = Date.now(), windowDays = IMPACT_WINDOW_DAYS } = {}) {
  const today = day(now);
  const lastFullDay = addDays(today, -3);
  /** @type {Map<string, DailyRow[]>} */
  const byPage = new Map();
  for (const row of daily) {
    const key = pageKey(row.page);
    if (!key) continue;
    if (!byPage.has(key)) byPage.set(key, []);
    byPage.get(key)?.push(row);
  }
  return applications
    .filter((application) => application.appliedAt)
    .map((application) => {
      /** @description The filter above keeps only applications with an appliedAt. */
      const start = day(/** @type {string} */ (application.appliedAt));
      const after = Math.min(windowDays, Math.round((Date.parse(lastFullDay) - Date.parse(start)) / DAY_MS));
      const pages = [...new Set((application.pages || []).map(pageKey).filter(Boolean))];
      const rows = pages.flatMap((key) => byPage.get(key) || []);
      const base = {
        id: application.id,
        label: application.label,
        source: application.source,
        appliedAt: application.appliedAt,
        pages: pages.length,
        daysAfter: Math.max(0, after)
      };
      if (after < MIN_DAYS_AFTER) return { ...base, status: "waiting", readyOn: addDays(start, MIN_DAYS_AFTER + 3) };
      const beforeTotals = windowTotals(rows, addDays(start, -after), addDays(start, -1));
      const afterTotals = windowTotals(rows, addDays(start, 1), addDays(start, after));
      /** @param {"clicks" | "impressions" | "keyEvents"} field */
      const change = (field) =>
        beforeTotals[field] ? rounded(((afterTotals[field] - beforeTotals[field]) / beforeTotals[field]) * 100) : null;
      return {
        ...base,
        status: "measured",
        before: beforeTotals,
        after: afterTotals,
        clicksChange: change("clicks"),
        keyEventsChange: change("keyEvents"),
        verdict:
          beforeTotals.clicks + afterTotals.clicks < 20
            ? "too_little_data"
            : afterTotals.clicks >= beforeTotals.clicks * 1.1
              ? "up"
              : afterTotals.clicks <= beforeTotals.clicks * 0.9
                ? "down"
                : "flat"
      };
    });
}

/** @param {string} text */
const hash = (text) => {
  let value = 2166136261;
  for (const char of String(text)) value = Math.imul(value ^ char.charCodeAt(0), 16777619) >>> 0;
  return value;
};

/** @param {string[]} [pages] @param {string} [seed] */
export function splitTestGroups(pages = [], seed = "") {
  const unique = [
    ...new Map(
      pages.map((url) => /** @type {[string, string]} */ ([pageKey(url), url])).filter(([key]) => key)
    ).entries()
  ];
  const ordered = unique.sort((a, b) => hash(`${seed}:${a[0]}`) - hash(`${seed}:${b[0]}`) || a[0].localeCompare(b[0]));
  const half = Math.ceil(ordered.length / 2);
  return {
    test: ordered.slice(0, half).map(([, url]) => url),
    control: ordered.slice(half).map(([, url]) => url)
  };
}

/** @param {SplitTest & { startedAt: string }} test every stored split test has a start date @param {DailyRow[]} [daily] @param {ImpactOptions} [options] */
export function splitTestResult(test, daily = [], { now = Date.now(), windowDays = IMPACT_WINDOW_DAYS } = {}) {
  const start = day(test.startedAt);
  const end = test.endedAt ? day(test.endedAt) : addDays(day(now), -3);
  const after = Math.min(windowDays, Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS));
  /** @param {string[]} urls */
  const groupRows = (urls) => {
    const keys = new Set(urls.map(pageKey));
    return daily.filter((row) => keys.has(pageKey(row.page)));
  };
  if (after < MIN_DAYS_AFTER)
    return { status: "running", daysAfter: Math.max(0, after), readyOn: addDays(start, MIN_DAYS_AFTER + 3) };
  /** @param {DailyRow[]} rows */
  const measure = (rows) => ({
    before: windowTotals(rows, addDays(start, -after), addDays(start, -1)).clicks,
    after: windowTotals(rows, addDays(start, 1), addDays(start, after)).clicks
  });
  const testClicks = measure(groupRows(test.testPages || []));
  const controlClicks = measure(groupRows(test.controlPages || []));
  /** @param {{ before: number, after: number }} group */
  const ratio = (group) => (group.before ? group.after / group.before : null);
  const testRatio = ratio(testClicks);
  const controlRatio = ratio(controlClicks);
  const uplift = testRatio != null && controlRatio ? rounded((testRatio / controlRatio - 1) * 100) : null;
  const enough = testClicks.before + testClicks.after >= 50 && controlClicks.before + controlClicks.after >= 50;
  return {
    status: "measured",
    daysAfter: after,
    test: testClicks,
    control: controlClicks,
    uplift,
    verdict:
      !enough || uplift == null ? "too_little_data" : uplift >= 5 ? "winner" : uplift <= -5 ? "loser" : "no_difference"
  };
}

export const GOAL_METRICS = ["clicks", "keyEvents", "revenue"];

/** @param {{ metric?: string, target?: number, by?: string }} [goal] @param {{ history?: DailyRow[] | null, analytics?: DailyRow[] | null, now?: number }} [sources]
 *   a null source is one that isn't connected, so its goal has no current figure or percent */
export function goalProgress(goal = {}, { history = [], analytics = [], now = Date.now() } = {}) {
  const to = day(now);
  const from = addDays(to, -30);
  const field = goal.metric && GOAL_METRICS.includes(goal.metric) ? goal.metric : "clicks";
  const rows = field === "clicks" ? history : analytics;
  const current =
    rows &&
    sum(
      rows.filter((row) => row.day > from && row.day <= to),
      field
    );
  const target = Math.max(1, Number(goal.target) || 1);
  return {
    metric: field,
    target,
    by: goal.by || "",
    current,
    percent: current === null ? null : Math.min(100, Math.round((current / target) * 100)),
    daysLeft: goal.by ? Math.max(0, Math.round((Date.parse(goal.by) - Date.parse(to)) / DAY_MS)) : null
  };
}
