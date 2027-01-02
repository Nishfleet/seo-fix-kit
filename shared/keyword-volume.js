/** @typedef {{ year: number, month: number, count: number }} SeriesMonth */
/** @typedef {{ peakMonth: string, lowMonth: string, swing: number, index: number[], yearOverYear: number | null }} Seasonality */
/** @typedef {{ monthly: number, latest: number, months: number, seasonality: Seasonality | null }} SeriesSummary */
/** @typedef {Map<string, SeriesSummary>} ProviderVolumes */
/** @typedef {{ query?: string, keyword?: string, impressions?: unknown }} VolumeKeywordRow */
/** @typedef {{ source?: string, query?: string, position?: unknown, impressions?: unknown }} MeasuredRow */
/** @typedef {ReturnType<typeof calibrate>} VolumeCalibration */
/** @typedef {ReturnType<typeof estimateFromBing>} VolumeEstimate */
/** @typedef {{ source: string, monthly: number }} VolumePoint */
/** @typedef {{ samples: number, ratio: number }} SourceCheck */
/** @typedef {{ monthly?: number, low?: number, high?: number, confidence?: string, sources?: VolumePoint[], agreement?: string }} VolumeLabelRow */
/** @typedef {{ market?: string, keywords?: string[], bing?: ProviderVolumes, googleAds?: ProviderVolumes, dataForSeo?: ProviderVolumes, searchConsoleRows?: MeasuredRow[], pooledLogRatios?: number[], cap?: number, providers?: string[], warnings?: string[] }} KeywordVolumeInput */
/** @typedef {ReturnType<typeof buildKeywordVolumes>} KeywordVolumes */
/** @typedef {KeywordVolumes["keywords"][number]} KeywordVolumeRow */
/** @typedef {{ status: "skipped", warnings?: string[] }} SkippedKeywordVolumes */
/** @typedef {{ language: string, prior: number, googleGeo: number, googleLanguage: number }} KeywordMarket */
/** @typedef {{ text?: string, keywordIdeaMetrics?: { avgMonthlySearches?: unknown, competition?: string, competitionIndex?: unknown, highTopOfPageBidMicros?: unknown } }} KeywordIdeaResult */

import { forCount } from "./for-count.js";

const DAYS_PER_MONTH = 30.44;
const MEASURED_MAX_POSITION = 3;
const MEASURED_MIN_IMPRESSIONS = 20;
const CALIBRATION_MIN_BING = 10;
const RATIO_MIN = 0.5;
const RATIO_MAX = 200;
const PRIOR_WEIGHT = 3;
const POOLED_MIN_SITES = 5;
const MIN_SPREAD = Math.log(1.25);
const PRIOR_SPREAD = Math.log(2.5);
const POOLED_SPREAD = Math.log(1.8);
const MEASURED_HIGH = 1.3;
const GOOGLE_ADS_SPREAD = 0.15;
const KEYWORD_MAX_LENGTH = 100;
const AGREE_RATIO = 1.5;
const DIFFER_RATIO = 3;
const CHECK_MIN_SAMPLES = 3;

/** @type {Readonly<Record<string, string>>} */
export const VOLUME_SOURCE_LABELS = Object.freeze({
  google_ads: "Google Keyword Planner",
  dataforseo: "DataForSEO",
  search_console: "your Search Console",
  bing: "Bing, scaled to Google"
});
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

export const KEYWORD_VOLUME_CAPS = Object.freeze({
  founder: 250,
  agency_workspace: 250,
  proof_monitoring: 150,
  fix_pack: 50
});

export const KEYWORD_IDEA_CAPS = Object.freeze({
  founder: 100,
  agency_workspace: 100,
  proof_monitoring: 50,
  fix_pack: 25
});

/** @type {Record<string, string>} */
const COMPETITION = { LOW: "low", MEDIUM: "medium", HIGH: "high" };

/** @param {{ results?: (KeywordIdeaResult | null)[] } | null | undefined} payload @param {Iterable<string>} [known] @param {number} [cap] */
export function parseKeywordIdeas(payload, known = [], cap = 0) {
  const seen = new Set(known);
  const ideas = [];
  for (const result of payload?.results || []) {
    const keyword = normalizeKeyword(result?.text);
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    const metrics = result?.keywordIdeaMetrics || {};
    const monthly = positive(metrics.avgMonthlySearches);
    if (!monthly) continue;
    ideas.push({
      keyword,
      monthly,
      competition: COMPETITION[String(metrics.competition || "")] || "unknown",
      competitionIndex: Number.isFinite(Number(metrics.competitionIndex)) ? Number(metrics.competitionIndex) : null,
      topOfPageBid:
        Number(metrics.highTopOfPageBidMicros) > 0
          ? Math.round(Number(metrics.highTopOfPageBidMicros) / 1e4) / 100
          : null
    });
  }
  return ideas
    .sort((a, b) => b.monthly - a.monthly || a.keyword.localeCompare(b.keyword))
    .slice(0, Math.max(0, Math.floor(Number(cap) || 0)));
}

export const KEYWORD_MARKETS = Object.freeze({
  US: { language: "English", prior: 7, googleGeo: 2840, googleLanguage: 1000 },
  GB: { language: "English", prior: 9, googleGeo: 2826, googleLanguage: 1000 },
  CA: { language: "English", prior: 8, googleGeo: 2124, googleLanguage: 1000 },
  AU: { language: "English", prior: 10, googleGeo: 2036, googleLanguage: 1000 },
  NZ: { language: "English", prior: 10, googleGeo: 2554, googleLanguage: 1000 },
  IE: { language: "English", prior: 10, googleGeo: 2372, googleLanguage: 1000 },
  IN: { language: "English", prior: 25, googleGeo: 2356, googleLanguage: 1000 },
  SG: { language: "English", prior: 12, googleGeo: 2702, googleLanguage: 1000 },
  DE: { language: "German", prior: 10, googleGeo: 2276, googleLanguage: 1001 },
  AT: { language: "German", prior: 10, googleGeo: 2040, googleLanguage: 1001 },
  CH: { language: "German", prior: 10, googleGeo: 2756, googleLanguage: 1001 },
  FR: { language: "French", prior: 12, googleGeo: 2250, googleLanguage: 1002 },
  BE: { language: "French", prior: 12, googleGeo: 2056, googleLanguage: 1002 },
  ES: { language: "Spanish", prior: 15, googleGeo: 2724, googleLanguage: 1003 },
  MX: { language: "Spanish", prior: 15, googleGeo: 2484, googleLanguage: 1003 },
  IT: { language: "Italian", prior: 15, googleGeo: 2380, googleLanguage: 1004 },
  NL: { language: "Dutch", prior: 12, googleGeo: 2528, googleLanguage: 1010 },
  BR: { language: "Portuguese", prior: 20, googleGeo: 2076, googleLanguage: 1014 },
  PT: { language: "Portuguese", prior: 15, googleGeo: 2620, googleLanguage: 1014 },
  SE: { language: "Swedish", prior: 12, googleGeo: 2752, googleLanguage: 1015 },
  DK: { language: "Danish", prior: 12, googleGeo: 2208, googleLanguage: 1009 },
  NO: { language: "Norwegian", prior: 12, googleGeo: 2578, googleLanguage: 1013 },
  FI: { language: "Finnish", prior: 12, googleGeo: 2246, googleLanguage: 1011 }
});
/** @type {Readonly<Record<string, KeywordMarket | undefined>>} */
const MARKET_LOOKUP = KEYWORD_MARKETS;

/** @type {Record<string, string>} */
const TLD_COUNTRY = { uk: "GB", gb: "GB" };

/** @param {string | null} [host] @param {string | null} [fallback] */
export function marketFor(host = "", fallback = "US") {
  const tld = String(host || "")
    .toLowerCase()
    .split(".")
    .pop();
  const country = TLD_COUNTRY[String(tld)] || String(tld || "").toUpperCase();
  if (country.length === 2 && MARKET_LOOKUP[country]) return country;
  const chosen = String(fallback || "US").toUpperCase();
  return MARKET_LOOKUP[chosen] ? chosen : "US";
}

/** @param {unknown} value */
export function normalizeKeyword(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s'&.-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, KEYWORD_MAX_LENGTH)
    .trim();
}

/** @param {(VolumeKeywordRow | null | undefined)[] | null} [rows] @param {number} [cap] */
export function pickVolumeKeywords(rows = [], cap = 0) {
  /** @type {Map<string, number>} */
  const best = new Map();
  for (const row of rows || []) {
    const keyword = normalizeKeyword(row?.query ?? row?.keyword);
    if (!keyword) continue;
    const impressions = positive(row?.impressions);
    if (!best.has(keyword) || impressions > Number(best.get(keyword))) best.set(keyword, impressions);
  }
  return [...best.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(0, Math.floor(Number(cap) || 0)))
    .map(([keyword]) => keyword);
}

/** @param {SeriesMonth[] | null} [series] @returns {SeriesSummary | null} */
export function summarizeSeries(series = []) {
  const months = [...(series || [])]
    .filter((row) => Number.isInteger(row?.year) && row.month >= 1 && row.month <= 12)
    .map((row) => ({ year: row.year, month: row.month, count: positive(row.count) }))
    .sort((a, b) => a.year - b.year || a.month - b.month);
  if (!months.length) return null;
  const last12 = months.slice(-12);
  const average = last12.reduce((sum, row) => sum + row.count, 0) / last12.length;
  const latest = months[months.length - 1];
  /** @type {SeriesSummary} */
  const summary = { monthly: average, latest: latest.count, months: months.length, seasonality: null };
  if (last12.length === 12 && average > 0) {
    const index = Array.from({ length: 12 }, () => 0);
    for (const row of last12) index[row.month - 1] = row.count / average;
    const peak = index.indexOf(Math.max(...index));
    const low = index.indexOf(Math.min(...index));
    const recent = months.slice(-3).reduce((sum, row) => sum + row.count, 0);
    const yearAgo = months.length >= 15 ? months.slice(-15, -12).reduce((sum, row) => sum + row.count, 0) : 0;
    summary.seasonality = {
      peakMonth: MONTH_NAMES[peak],
      lowMonth: MONTH_NAMES[low],
      swing: round2(index[peak] - index[low]),
      index: index.map(round2),
      yearOverYear: yearAgo > 0 ? round2(recent / yearAgo - 1) : null
    };
  }
  return summary;
}

/** @param {(MeasuredRow | null | undefined)[] | null} [rows] */
export function measuredGoogleVolumes(rows = []) {
  /** @type {Map<string, number>} */
  const measured = new Map();
  for (const row of rows || []) {
    if (row?.source !== "search-console-api") continue;
    const position = positive(row.position);
    const impressions = positive(row.impressions);
    if (!position || position > MEASURED_MAX_POSITION || impressions < MEASURED_MIN_IMPRESSIONS) continue;
    const keyword = normalizeKeyword(row.query);
    if (!keyword) continue;
    const monthly = (impressions * DAYS_PER_MONTH) / 28;
    measured.set(keyword, Math.max(measured.get(keyword) || 0, monthly));
  }
  return measured;
}

/** @param {Map<string, number>} measured @param {ProviderVolumes} bing */
export function calibrationLogRatios(measured, bing) {
  const ratios = [];
  for (const [keyword, google] of measured) {
    const latest = bing.get(keyword)?.latest || 0;
    if (latest < CALIBRATION_MIN_BING) continue;
    ratios.push(Math.log(clamp(google / latest, RATIO_MIN, RATIO_MAX)));
  }
  return ratios.sort((a, b) => a - b);
}

/** @param {{ siteLogRatios?: unknown[], pooledLogRatios?: unknown[], prior?: number }} input */
export function calibrate({ siteLogRatios = [], pooledLogRatios = [], prior }) {
  const site = finite(siteLogRatios).sort((a, b) => a - b);
  const pooled = finite(pooledLogRatios).sort((a, b) => a - b);
  const usePooled = pooled.length >= POOLED_MIN_SITES;
  const baseCenter = usePooled ? quantile(pooled, 0.5) : Math.log(clamp(prior || 10, RATIO_MIN, RATIO_MAX));
  const baseSpread = usePooled ? Math.max(POOLED_SPREAD, spreadOf(pooled)) : PRIOR_SPREAD;
  const n = site.length;
  const weight = n / (n + PRIOR_WEIGHT);
  const siteSpread = n >= 4 ? spreadOf(site) : PRIOR_SPREAD;
  const center = n ? weight * quantile(site, 0.5) + (1 - weight) * baseCenter : baseCenter;
  const spread = Math.max(MIN_SPREAD, n ? weight * siteSpread + (1 - weight) * baseSpread : baseSpread);
  return {
    multiplier: round2(Math.exp(center)),
    low: round2(Math.exp(center - spread)),
    high: round2(Math.exp(center + spread)),
    sites: pooled.length,
    samples: n,
    source: n >= 5 ? "search_console" : n ? "search_console_few" : usePooled ? "pooled" : "prior"
  };
}

/** @param {unknown} bing @param {VolumeCalibration} calibration */
export function estimateFromBing(bing, calibration) {
  const base = positive(bing);
  const low = Math.min(calibration.low, calibration.multiplier);
  const high = Math.max(calibration.high, calibration.multiplier);
  return {
    monthly: roundVolume(base * calibration.multiplier),
    low: roundVolume(base * low, "down"),
    high: roundVolume(base * high, "up"),
    confidence: /** @type {"high" | "medium" | "low"} */ (calibration.source === "search_console" ? "medium" : "low"),
    basis:
      calibration.source === "search_console" || calibration.source === "search_console_few"
        ? "bing_calibrated"
        : calibration.source === "pooled"
          ? "bing_pooled"
          : "bing_prior"
  };
}

/** @param {number} monthly @returns {VolumeEstimate} */
export function estimateFromMeasured(monthly) {
  return {
    monthly: roundVolume(monthly),
    low: roundVolume(monthly, "down"),
    high: roundVolume(monthly * MEASURED_HIGH, "up"),
    confidence: "high",
    basis: "search_console"
  };
}

/** @param {number} monthly @returns {VolumeEstimate} */
export function estimateFromGoogleAds(monthly) {
  return {
    monthly: roundVolume(monthly),
    low: roundVolume(monthly * (1 - GOOGLE_ADS_SPREAD), "down"),
    high: roundVolume(monthly * (1 + GOOGLE_ADS_SPREAD), "up"),
    confidence: "high",
    basis: "google_ads"
  };
}

/** @param {number} monthly @returns {VolumeEstimate} */
export function estimateFromDataForSeo(monthly) {
  return { ...estimateFromGoogleAds(monthly), basis: "dataforseo" };
}

/** @type {Record<string, "medium" | "low">} */
const LOWER = { high: "medium", medium: "low", low: "low" };

/** @param {VolumeEstimate} estimate @param {VolumePoint[]} [points] */
export function blendVolumeSources(estimate, points = []) {
  const sources = points.filter((point) => point.monthly > 0);
  if (sources.length < 2) return { ...estimate, sources, agreement: sources.length ? "single" : "none" };
  const values = sources.map((point) => point.monthly);
  const spread = Math.max(...values) / Math.min(...values);
  const agreement = spread <= AGREE_RATIO ? "agree" : spread <= DIFFER_RATIO ? "differ" : "conflict";
  return {
    ...estimate,
    low: Math.min(estimate.low, roundVolume(Math.min(...values), "down")),
    high: Math.max(estimate.high, roundVolume(Math.max(...values), "up")),
    confidence: agreement === "conflict" ? LOWER[estimate.confidence] : estimate.confidence,
    sources,
    agreement,
    spread: round2(spread)
  };
}

/** @param {Map<string, number>} measured @param {Record<string, ProviderVolumes | null | undefined>} [providers] */
export function sourceChecks(measured, providers = {}) {
  /** @type {Record<string, SourceCheck>} */
  const checks = {};
  for (const [source, map] of Object.entries(providers)) {
    const ratios = [];
    for (const [keyword, google] of measured) {
      const value = map?.get(keyword)?.monthly || 0;
      if (value >= CALIBRATION_MIN_BING) ratios.push(Math.log(clamp(google / value, 1 / RATIO_MAX, RATIO_MAX)));
    }
    if (ratios.length < CHECK_MIN_SAMPLES) continue;
    ratios.sort((a, b) => a - b);
    checks[source] = { samples: ratios.length, ratio: round2(Math.exp(quantile(ratios, 0.5))) };
  }
  return checks;
}

/** @param {unknown} value @param {"nearest" | "down" | "up"} [mode] */
export function roundVolume(value, mode = "nearest") {
  const number = positive(value);
  if (!number) return 0;
  const step = number < 100 ? 1 : 10 ** (magnitude(number) - 1);
  const scaled = number / step;
  const whole = mode === "down" ? Math.floor(scaled) : mode === "up" ? Math.ceil(scaled) : Math.round(scaled);
  return whole * step;
}

/** @param {KeywordVolumeInput} input */
export function buildKeywordVolumes(input) {
  const market = input.market && MARKET_LOOKUP[input.market] ? input.market : "US";
  const marketInfo = /** @type {KeywordMarket} market is US or was just found in MARKET_LOOKUP */ (
    MARKET_LOOKUP[market]
  );
  /** @type {ProviderVolumes} */
  const bing = input.bing || new Map();
  /** @type {ProviderVolumes} */
  const googleAds = input.googleAds || new Map();
  const measured = measuredGoogleVolumes(input.searchConsoleRows || []);
  const siteLogRatios = calibrationLogRatios(measured, bing);
  const calibration = calibrate({
    siteLogRatios,
    pooledLogRatios: input.pooledLogRatios || [],
    prior: marketInfo.prior
  });
  /** @type {ProviderVolumes} */
  const dataForSeo = input.dataForSeo || new Map();
  const keywords = [];
  for (const keyword of input.keywords || []) {
    const fromAds = googleAds.get(keyword);
    const fromDataForSeo = dataForSeo.get(keyword);
    const fromBing = bing.get(keyword);
    const fromConsole = measured.get(keyword);
    let estimate = null;
    if (fromAds) estimate = estimateFromGoogleAds(fromAds.monthly);
    else if (fromDataForSeo) estimate = estimateFromDataForSeo(fromDataForSeo.monthly);
    else if (fromConsole) estimate = estimateFromMeasured(fromConsole);
    else if (fromBing) estimate = estimateFromBing(fromBing.monthly, calibration);
    if (!estimate) continue;
    const points = /** @type {VolumePoint[]} filter(Boolean) drops the sources with no number */ (
      [
        fromAds && { source: "google_ads", monthly: roundVolume(fromAds.monthly) },
        fromDataForSeo && { source: "dataforseo", monthly: roundVolume(fromDataForSeo.monthly) },
        fromConsole && { source: "search_console", monthly: roundVolume(fromConsole) },
        fromBing && { source: "bing", monthly: roundVolume(fromBing.monthly * calibration.multiplier) }
      ].filter(Boolean)
    );
    keywords.push({
      keyword,
      ...blendVolumeSources(estimate, points),
      bingMonthly: fromBing ? Math.round(fromBing.monthly) : null,
      seasonality: fromAds?.seasonality || fromDataForSeo?.seasonality || fromBing?.seasonality || null
    });
  }
  keywords.sort((a, b) => b.monthly - a.monthly || a.keyword.localeCompare(b.keyword));
  return {
    status: /** @type {"ready" | "skipped"} */ (keywords.length ? "ready" : "skipped"),
    market,
    language: marketInfo.language,
    providers: input.providers || [],
    cap: input.cap || 0,
    requested: (input.keywords || []).length,
    calibration,
    siteLogRatioMedian: siteLogRatios.length ? quantile(siteLogRatios, 0.5) : null,
    sourceChecks: sourceChecks(measured, { google_ads: googleAds, dataforseo: dataForSeo }),
    keywords,
    warnings: input.warnings || [],
    note: "Estimates from Bing are scaled by a Google-to-Bing ratio learned from your Search Console data and typically land within 20 to 50% of Google's number; the range shows the likely spread. Search Console, Google Ads and DataForSEO numbers are marked high confidence. When sources disagree, the range covers all of them, and a gap over 3x lowers the confidence."
  };
}

/** @param {KeywordVolumes | SkippedKeywordVolumes | null | undefined} volumes */
export function volumeIndex(volumes) {
  /** @type {Map<string, KeywordVolumeRow>} */
  const index = new Map();
  if (volumes?.status !== "ready") return index;
  for (const row of volumes.keywords || []) index.set(row.keyword, row);
  return index;
}

/** @param {VolumeLabelRow | null | undefined} row */
export function volumeLabel(row) {
  if (!row) return "";
  const range = row.low === row.high ? "" : ` (${formatCount(row.low)}-${formatCount(row.high)})`;
  const sources = Number(row.sources?.length) > 1 ? `; ${sourceAgreementLabel(row)}` : "";
  return `~${formatCount(row.monthly)}/mo${range}, ${row.confidence} confidence${sources}`;
}

/** @param {VolumeLabelRow | null | undefined} row */
export function sourceAgreementLabel(row) {
  const list = (row?.sources || [])
    .map((point) => `${VOLUME_SOURCE_LABELS[point.source] || point.source} ${formatCount(point.monthly)}`)
    .join(", ");
  if (!list) return "";
  const verdict =
    row?.agreement === "agree" ? "sources agree" : row?.agreement === "differ" ? "sources differ" : "sources disagree";
  return `${verdict}: ${list}`;
}

/** @param {Record<string, SourceCheck>} [checks] */
export function sourceCheckLines(checks = {}) {
  return Object.entries(checks).map(
    ([source, check]) =>
      `${VOLUME_SOURCE_LABELS[source] || source} vs your Search Console: your measured searches are ${check.ratio}x its number (median of ${check.samples} top-3 queries).`
  );
}

/** @param {KeywordVolumes | SkippedKeywordVolumes | null | undefined} volumes */
export function keywordVolumeBriefLines(volumes) {
  if (volumes?.status !== "ready") return [];
  const calibration = volumes.calibration;
  const lines = [
    "## Search volumes",
    "",
    `Market: ${volumes.market} (${volumes.language}). Google-to-Bing ratio ${calibration.multiplier}x (${calibration.low}x-${calibration.high}x), from ${calibrationSourceLabel(calibration)}.`,
    ""
  ];
  for (const row of volumes.keywords.slice(0, 15)) {
    const season = row.seasonality ? `, peaks in ${row.seasonality.peakMonth}` : "";
    lines.push(`- "${row.keyword}": ${volumeLabel(row)}${season}`);
  }
  lines.push("", volumes.note, ...sourceCheckLines(volumes.sourceChecks), "");
  return lines;
}

/** @param {Pick<VolumeCalibration, "source" | "samples" | "sites"> | null | undefined} calibration */
export function calibrationSourceLabel(calibration) {
  switch (calibration?.source) {
    case "search_console":
      return `${calibration.samples} of your top-3 Search Console queries`;
    case "search_console_few":
      return `${calibration.samples} of your top-3 Search Console ${calibration.samples === 1 ? "query" : "queries"}, blended with the market average`;
    case "pooled":
      return `the average across ${calibration.sites} ${forCount(calibration.sites, "site", "sites")} in this market`;
    default:
      return "a rough country average until Search Console data is connected";
  }
}

/** @param {number} number */
function magnitude(number) {
  let exponent = Math.floor(Math.log10(number));
  if (10 ** exponent > number) exponent -= 1;
  else if (10 ** (exponent + 1) <= number) exponent += 1;
  return exponent;
}

/** @param {number[]} sorted */
const spreadOf = (sorted) => (quantile(sorted, 0.8) - quantile(sorted, 0.2)) / 2;

/** @param {number[]} sorted @param {number} q */
function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * q;
  const lower = Math.floor(at);
  const upper = Math.ceil(at);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (at - lower);
}

/** @param {unknown[] | null | undefined} values */
const finite = (values) => (values || []).map(Number).filter(Number.isFinite);

/** @param {unknown} value */
function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** @param {number} value @param {number} min @param {number} max */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** @param {number} value */
const round2 = (value) => Math.round(value * 100) / 100;

/** @param {unknown} value */
const formatCount = (value) => Number(value || 0).toLocaleString("en-US");

/** @param {unknown} lang */
export function marketFromLang(lang) {
  const region = /^[a-z]{2,3}[-_]([a-z]{2})\b/i.exec(String(lang || "").trim())?.[1]?.toUpperCase() || "";
  const code = region === "UK" ? "GB" : region;
  return MARKET_LOOKUP[code] ? code : "";
}
