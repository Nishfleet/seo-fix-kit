export const CRUX_METRICS = Object.freeze({
  largest_contentful_paint: { key: "lcp", label: "Largest Contentful Paint", good: 2500, poor: 4000, unit: "ms" },
  interaction_to_next_paint: { key: "inp", label: "Interaction to Next Paint", good: 200, poor: 500, unit: "ms" },
  cumulative_layout_shift: { key: "cls", label: "Cumulative Layout Shift", good: 0.1, poor: 0.25, unit: "" }
});

const dateOf = (value) =>
  value?.year ? `${value.year}-${String(value.month).padStart(2, "0")}-${String(value.day).padStart(2, "0")}` : "";

const numberOrNull = (value) => {
  const number = Number(value);
  return value === null || value === undefined || value === "NaN" || !Number.isFinite(number) ? null : number;
};

export function rating(metric, value) {
  const spec = Object.values(CRUX_METRICS).find((row) => row.key === metric);
  if (!spec || value === null) return "";
  return value <= spec.good ? "good" : value <= spec.poor ? "needs-improvement" : "poor";
}

export function parseCruxHistory(payload) {
  const record = payload?.record;
  if (!record?.metrics) return null;
  const periods = (record.collectionPeriods || []).map((period) => dateOf(period.lastDate));
  const series = {};
  for (const [name, spec] of Object.entries(CRUX_METRICS)) {
    const values = record.metrics[name]?.percentilesTimeseries?.p75s;
    if (Array.isArray(values)) series[spec.key] = values.map(numberOrNull);
  }
  return Object.keys(series).length ? { periods, series } : null;
}

const lastValue = (values = []) => {
  for (let index = values.length - 1; index >= 0; index -= 1) if (values[index] !== null) return values[index];
  return null;
};

export function siteTrend(history, weeksBack = 12) {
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

const shown = (metric, value) =>
  value === null ? "no data" : metric === "cls" ? value.toFixed(2) : `${(value / 1000).toFixed(2)} s`;

export function cruxHistoryFindings(history) {
  if (history?.status !== "ready") return [];
  const [site, ...rivals] = history.sites;
  if (!site?.own) return [];
  const findings = [];
  for (const spec of Object.values(CRUX_METRICS)) {
    const mine = site.trend[spec.key];
    if (!mine || mine.latest === null) continue;
    const better = rivals.filter((rival) => {
      const theirs = rival.trend[spec.key]?.latest;
      return theirs !== null && theirs !== undefined && theirs < mine.latest && rating(spec.key, theirs) === "good";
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
        ...better.map((rival) => `${rival.domain}: ${shown(spec.key, rival.trend[spec.key].latest)}.`)
      ].join(" "),
      fix:
        spec.key === "lcp"
          ? "Make the main image or heading load first: preload the hero image, serve it at the right size in a modern format, and cut render-blocking CSS and scripts."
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
