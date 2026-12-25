/** @typedef {{ year?: number, month?: number, day?: number }} CruxDate */
/** @typedef {{ record?: { collectionPeriods?: { lastDate?: CruxDate }[], metrics?: Record<string, { percentilesTimeseries?: { p75s?: unknown } } | undefined> } }} CruxHistoryPayload */
/** @typedef {{ latest: number | null, before: number | null, rating: string, change: number | null }} TrendRow */
/** @typedef {{ origin?: string, domain?: string, own?: boolean, trend: Record<string, TrendRow>, lcpParts?: Record<string, number> }} CruxSite */
/** @typedef {{ status?: string, sites: CruxSite[] }} CruxHistoryReport */

/** @template T @param {(T | null)[]} [values] @returns {T | null} */
const lastValue = (values = []) => {
  for (let index = values.length - 1; index >= 0; index -= 1) if (values[index] !== null) return values[index];
  return null;
};

export const CRUX_METRICS = Object.freeze({
  largest_contentful_paint: { key: "lcp", label: "Largest Contentful Paint", good: 2500, poor: 4000, unit: "ms" },
  interaction_to_next_paint: { key: "inp", label: "Interaction to Next Paint", good: 200, poor: 500, unit: "ms" },
  cumulative_layout_shift: { key: "cls", label: "Cumulative Layout Shift", good: 0.1, poor: 0.25, unit: "" }
});

export const LCP_PARTS = Object.freeze({
  largest_contentful_paint_image_time_to_first_byte: {
    key: "ttfb",
    label: "Time to first byte",
    fix: "The server or CDN answers slowly: cache the HTML at the edge, cut redirects and speed up the server response."
  },
  largest_contentful_paint_image_resource_load_delay: {
    key: "loadDelay",
    label: "Image found late",
    fix: 'The browser finds the main image late: put it in the HTML as a plain <img> (not injected by JavaScript or set in CSS), add fetchpriority="high" and preload it.'
  },
  largest_contentful_paint_image_resource_load_duration: {
    key: "loadDuration",
    label: "Image download",
    fix: "The main image takes long to download: serve it smaller, at the size it is shown, in AVIF or WebP, from a CDN."
  },
  largest_contentful_paint_image_element_render_delay: {
    key: "renderDelay",
    label: "Shown late after download",
    fix: "The image is downloaded but shown late: cut render-blocking CSS and scripts, and don't hide the hero until JavaScript runs."
  }
});

/** @param {CruxDate} [value] */
const dateOf = (value) =>
  value?.year ? `${value.year}-${String(value.month).padStart(2, "0")}-${String(value.day).padStart(2, "0")}` : "";

/** @param {unknown} value */
const numberOrNull = (value) => {
  const number = Number(value);
  return value === null || value === undefined || value === "NaN" || !Number.isFinite(number) ? null : number;
};

/** @param {string} metric @param {number | null} value */
export function rating(metric, value) {
  const spec = Object.values(CRUX_METRICS).find((row) => row.key === metric);
  if (!spec || value === null) return "";
  return value <= spec.good ? "good" : value <= spec.poor ? "needs-improvement" : "poor";
}

/** @param {unknown} payload */
export function parseCruxHistory(payload) {
  /** @description The Chrome UX Report answer as parsed JSON: every read below is optional or checked with Array.isArray. */
  const record = /** @type {CruxHistoryPayload | null | undefined} */ (payload)?.record;
  if (!record?.metrics) return null;
  const periods = (record.collectionPeriods || []).map((period) => dateOf(period.lastDate));
  /** @type {Record<string, (number | null)[]>} */
  const series = {};
  for (const [name, spec] of Object.entries(CRUX_METRICS)) {
    const values = record.metrics[name]?.percentilesTimeseries?.p75s;
    if (Array.isArray(values)) series[spec.key] = values.map(numberOrNull);
  }
  /** @type {Record<string, (number | null)[]>} */
  const parts = {};
  for (const [name, spec] of Object.entries(LCP_PARTS)) {
    const values = record.metrics[name]?.percentilesTimeseries?.p75s;
    if (Array.isArray(values)) parts[spec.key] = values.map(numberOrNull);
  }
  return Object.keys(series).length ? { periods, series, ...(Object.keys(parts).length ? { parts } : {}) } : null;
}

/** @param {{ parts?: Record<string, (number | null)[]> }} history one origin's parsed history
 * @returns {Record<string, number> | null} the latest 75th percentile of each part of an image LCP (time to first byte,
 *   image found late, image download, shown late), or null when Chrome publishes none for the site
 */
export function lcpParts(history) {
  /** @type {Record<string, number>} */
  const latest = {};
  for (const [key, values] of Object.entries(history?.parts || {})) {
    const value = lastValue(values);
    if (value !== null) latest[key] = value;
  }
  return Object.keys(latest).length ? latest : null;
}

/** @param {Record<string, number> | null | undefined} parts the latest LCP parts
 * @returns {{ key: string, label: string, fix: string, value: number } | null} the part that takes longest
 */
export function slowestLcpPart(parts) {
  const ranked = Object.values(LCP_PARTS)
    .filter((spec) => Number.isFinite(parts?.[spec.key]))
    .map((spec) => ({ ...spec, value: /** @type {number} */ (parts?.[spec.key]) }))
    .sort((a, b) => b.value - a.value);
  return ranked[0] || null;
}

/** @param {{ series: Record<string, (number | null)[]> }} history @param {number} [weeksBack] */
export function siteTrend(history, weeksBack = 12) {
  /** @type {Record<string, TrendRow>} */
  const out = {};
  for (const [metric, values] of Object.entries(history.series)) {
    const latest = lastValue(values);
    const earlierValues = values.slice(0, Math.max(0, values.length - weeksBack));
    const before = lastValue(earlierValues);
    out[metric] = {
      latest,
      before,
      rating: rating(metric, latest),
      change: latest !== null && before !== null ? Number((latest - before).toFixed(3)) : null
    };
  }
  return out;
}

/** @param {string} metric @param {number | null} value */
const shown = (metric, value) =>
  value === null ? "no data" : metric === "cls" ? value.toFixed(2) : `${(value / 1000).toFixed(2)} s`;

/** @param {CruxHistoryReport | null} [history] */
export function cruxHistoryFindings(history) {
  if (history?.status !== "ready") return [];
  const [site, ...rivals] = history.sites;
  if (!site?.own) return [];
  const findings = [];
  const slowest = slowestLcpPart(site.lcpParts);
  for (const spec of Object.values(CRUX_METRICS)) {
    const mine = site.trend[spec.key];
    if (!mine || mine.latest === null) continue;
    const mineLatest = mine.latest;
    const better = rivals.filter((rival) => {
      const theirs = rival.trend[spec.key]?.latest;
      return theirs !== null && theirs !== undefined && theirs < mineLatest && rating(spec.key, theirs) === "good";
    });
    const worsening = mine.change !== null && mine.change > (spec.key === "cls" ? 0.05 : spec.good * 0.2);
    if (mine.rating === "good" && !worsening) continue;
    if (!better.length && !worsening && mine.rating !== "poor") continue;
    findings.push({
      type: "issue",
      severity: mine.rating === "poor" ? "warning" : "notice",
      title: worsening
        ? `Real visitors' ${spec.label} got worse over the last 12 weeks`
        : `Real visitors see a slower ${spec.label} than on competing sites`,
      why: "Chrome's field data from real visitors is what Google uses for the page experience signals, and it is what people feel.",
      evidence: [
        `Your site, phones, 75th percentile: ${shown(spec.key, mine.latest)} (${shown(spec.key, mine.before)} 12 weeks ago).`,
        ...better.map((rival) => `${rival.domain}: ${shown(spec.key, rival.trend[spec.key].latest)}.`),
        ...(spec.key === "lcp" && slowest
          ? [
              `Where the time goes on pages whose main element is an image: ${Object.values(LCP_PARTS)
                .filter((part) => Number.isFinite(site.lcpParts?.[part.key]))
                .map(
                  (part) =>
                    `${part.label.toLowerCase()} ${shown("lcp", /** @type {number} */ (site.lcpParts?.[part.key]))}`
                )
                .join(", ")}.`
            ]
          : [])
      ].join(" "),
      fix:
        spec.key === "lcp"
          ? slowest
            ? `${slowest.label} takes the most time. ${slowest.fix}`
            : "Make the main image or heading load first: preload the hero image, serve it at the right size in a modern format, and cut render-blocking CSS and scripts."
          : spec.key === "inp"
            ? "Break up long JavaScript tasks, load third-party scripts later, and keep click handlers short."
            : "Give images, embeds and ads fixed sizes, and don't insert content above what is already shown.",
      acceptance: `The 75th percentile on phones is ${spec.key === "cls" ? spec.good : `${spec.good / 1000} s`} or better in Chrome's field data.`,
      source: "https://developer.chrome.com/docs/crux/history-api",
      workType: "performance",
      effort: "half a day"
    });
  }
  return findings;
}

/** @param {CruxHistoryReport | null} [history] */
export function cruxHistoryTeaser(history) {
  if (history?.status !== "ready") return null;
  const site = history.sites.find((row) => row.own);
  if (!site) return null;
  return {
    status: "locked",
    poor: Object.values(site.trend).filter((row) => row.rating === "poor").length,
    competitors: history.sites.length - 1
  };
}
