export const TRAFFIC_SOURCES = {
  dataforseo: "DataForSEO organic estimate",
  tranco: "Tranco top-sites rank",
  radar: "Cloudflare Radar rank",
  searchConsole: "Your Search Console clicks",
  aiReferrals: "Your AI assistant referrals"
};

const CALIBRATION_MIN = 0.2;
const CALIBRATION_MAX = 5;
/** @param {unknown} value */
const num = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null);

/** @param {{ ranks?: Array<{ date?: unknown, rank?: unknown } | null> } | null | undefined} payload */
export function parseTrancoRanks(payload) {
  const ranks = (Array.isArray(payload?.ranks) ? payload.ranks : [])
    .map((row) => ({ date: String(row?.date || ""), rank: num(row?.rank) }))
    .filter(
      (row) =>
        /^\d{4}-\d{2}-\d{2}$/.test(row.date) &&
        /** @type {number} @description an unset rank compares as none */ (row.rank) > 0
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!ranks.length) return null;
  const latest = /** @type {(typeof ranks)[number]} @description the list is not empty */ (ranks.at(-1));
  const first = ranks[0];
  return {
    rank: latest.rank,
    date: latest.date,
    since: first.date,
    change:
      first === latest
        ? null
        : /** @type {number} @description only positive ranks are kept */ (first.rank) -
          /** @type {number} @description only positive ranks are kept */ (latest.rank)
  };
}

/** @param {{ result?: { details_0?: { rank?: unknown, bucket?: unknown, categories?: Array<{ name?: unknown } | null> } } } | null |
 *   undefined} payload */
export function parseRadarRank(payload) {
  const details = payload?.result?.details_0;
  if (!details) return null;
  const rank = num(details.rank);
  const bucket = num(details.bucket);
  if (!rank && !bucket) return null;
  return {
    rank: rank || null,
    bucket: bucket || null,
    categories: (Array.isArray(details.categories) ? details.categories : [])
      .map((category) => String(category?.name || ""))
      .filter(Boolean)
      .slice(0, 3)
  };
}

export const TRAFFIC_COMPARE_MAX = 20;

/** @typedef {{ organic?: { etv?: unknown, count?: unknown }, paid?: { etv?: unknown } }} TrafficMetrics */
/** @typedef {{ domain: string, organic: number | null, organicKeywords?: number | null, paid?: number | null }} CompareRow */

/** @param {string[]} targets
 * @param {{ tasks?: Array<{ result?: Array<{ items?: Array<{ target?: unknown, metrics?: TrafficMetrics }> | null } | null> | null }> } |
 *   null | undefined} payload */
export function parseBulkTraffic(targets, payload) {
  /** @type {Map<string, TrafficMetrics>} */
  const rows = new Map();
  for (const item of payload?.tasks?.[0]?.result?.[0]?.items || []) {
    const key = String(item?.target || "").toLowerCase();
    if (key) rows.set(key, item?.metrics || {});
  }
  return targets.map((domain) => {
    const metrics = rows.get(domain) || /** @type {TrafficMetrics} @description no figures for this domain */ ({});
    const organic = num(metrics.organic?.etv);
    const paid = num(metrics.paid?.etv);
    return {
      domain,
      organic: organic === null ? null : Math.round(organic),
      organicKeywords: num(metrics.organic?.count),
      paid: paid === null ? null : Math.round(paid)
    };
  });
}

/** @template {{ domain: string, organic: number | null }} R
 * @param {R[]} rows
 * @param {string} [own]
 * @param {number | null} [calibration] */
export function compareRows(rows, own = "", calibration = null) {
  const factor = calibration ? clamp(calibration, CALIBRATION_MIN, CALIBRATION_MAX) : null;
  return rows.map((row) => {
    if (row.organic === null) return { ...row, estimate: null };
    const isOwn = row.domain === own;
    const monthly = factor && !isOwn ? Math.round(row.organic * factor) : row.organic;
    const spread = factor && !isOwn ? 1.5 : 2;
    return {
      ...row,
      isOwn,
      estimate: {
        monthly,
        low: Math.round(monthly / spread),
        high: Math.round(monthly * spread),
        confidence: factor && !isOwn ? "medium" : "low",
        basis: factor && !isOwn ? "calibrated" : "model"
      }
    };
  });
}

/** @typedef {{ totals?: { clicks?: unknown } | null, windowDays?: unknown, sources?: { searchConsole?: unknown } | null,
 *   aiReferrals?: { sessions?: unknown } | null }} SearchPerformance */
/** @typedef {{ searchClicks?: number | null, aiSessions?: number, windowDays?: number }} Measured */

/** @param {SearchPerformance | null | undefined} searchPerformance */
export function measuredTraffic(searchPerformance) {
  const totals = searchPerformance?.totals;
  const days = num(searchPerformance?.windowDays) || 28;
  /** @param {unknown} value */
  const perMonth = (value) => (num(value) === null ? null : Math.round((Number(value) * 30) / days));
  const clicks = searchPerformance?.sources?.searchConsole ? perMonth(totals?.clicks) : null;
  const ai = perMonth(searchPerformance?.aiReferrals?.sessions);
  if (clicks === null && !ai) return null;
  return { searchClicks: clicks, aiSessions: ai || 0, windowDays: days };
}

/** @param {number} value
 * @param {number} low
 * @param {number} high */
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** @param {number | null | undefined} measuredClicks
 * @param {number | null} modelled */
function calibrationFrom(measuredClicks, modelled) {
  const measured = /** @type {number} @description no figure compares as none */ (measuredClicks);
  const model = /** @type {number} @description no figure compares as none */ (modelled);
  if (!(measured > 0) || !(model > 0)) return null;
  return Number((measured / model).toFixed(2));
}

/** @typedef {{ month: string, traffic: number | null }} TrafficMonth */

/** @param {TrafficMonth[]} history */
function yearChange(history) {
  const rows = history.filter((row) => row.traffic !== null);
  const last = rows.at(-1);
  const yearAgo =
    last && rows.find((row) => row.month === `${Number(last.month.slice(0, 4)) - 1}${last.month.slice(4)}`);
  if (!last || !yearAgo?.traffic) return null;
  const latest = /** @type {number} @description months without traffic were filtered out */ (last.traffic);
  return Math.round(((latest - yearAgo.traffic) / yearAgo.traffic) * 100);
}

/** @typedef {{ monthly: number, low: number, high: number, confidence: string, basis: string, calibration?: number,
 *   model?: number }} OrganicEstimate */

/** @param {number | null} modelled
 * @param {{ isOwn: boolean, measured: Measured | null, ownModelled: number | null }} context
 * @returns {OrganicEstimate | null} */
function organicEstimate(modelled, { isOwn, measured, ownModelled }) {
  if (modelled === null) return null;
  const rough = {
    monthly: Math.round(modelled),
    low: Math.round(modelled / 2),
    high: Math.round(modelled * 2),
    confidence: "low",
    basis: "model"
  };
  if (!measured?.searchClicks) return rough;
  const ratio = calibrationFrom(measured.searchClicks, isOwn ? modelled : ownModelled);
  if (!ratio) return rough;
  if (isOwn) return { ...rough, calibration: ratio };
  const factor = clamp(ratio, CALIBRATION_MIN, CALIBRATION_MAX);
  const adjusted = modelled * factor;
  return {
    monthly: Math.round(adjusted),
    low: Math.round(adjusted / 1.5),
    high: Math.round(adjusted * 1.5),
    confidence: "medium",
    basis: "calibrated",
    calibration: ratio,
    model: Math.round(modelled)
  };
}

/** @typedef {{ organic?: { traffic?: unknown } | null, paid?: { traffic?: unknown } | null,
 *   history?: Array<{ month: string, traffic?: unknown }> | null }} Overview */
/** @typedef {NonNullable<ReturnType<typeof parseTrancoRanks>>} TrancoRank */
/** @typedef {NonNullable<ReturnType<typeof parseRadarRank>>} RadarRank */

/** @param {{ target: string, own?: string, overview?: Overview | null, ownOverview?: Overview | null,
 *   tranco?: TrancoRank | null, radar?: RadarRank | null, compare?: CompareRow[] | null, measured?: Measured | null,
 *   sources?: Record<string, string | undefined> }} input */
export function buildTrafficEstimate({
  target,
  own,
  overview,
  ownOverview,
  tranco,
  radar,
  compare,
  measured,
  sources = {}
}) {
  const isOwn = Boolean(own) && target === own;
  const modelled = num(overview?.organic?.traffic);
  const history = (overview?.history || []).map((row) => ({ month: row.month, traffic: num(row.traffic) }));
  const siteMeasured = measured || null;
  const estimate = organicEstimate(modelled, {
    isOwn,
    measured: siteMeasured,
    ownModelled: num(ownOverview?.organic?.traffic)
  });
  return {
    target,
    isOwn,
    label: "Estimate",
    organic: estimate,
    paid:
      num(overview?.paid?.traffic) === null
        ? null
        : Math.round(/** @type {number} @description num() found a figure */ (overview?.paid?.traffic)),
    history,
    yearChange: yearChange(history),
    ranks: { tranco: tranco || null, radar: radar || null },
    compare: compare?.length
      ? compareRows(
          compare,
          own,
          calibrationFrom(siteMeasured?.searchClicks, isOwn ? modelled : num(ownOverview?.organic?.traffic))
        )
      : [],
    measured: isOwn ? siteMeasured : null,
    sources: Object.keys(TRAFFIC_SOURCES).map((id) => ({
      id,
      label: TRAFFIC_SOURCES[/** @type {keyof typeof TRAFFIC_SOURCES} @description the keys of the same object */ (id)],
      status: sourceStatus(id, {
        sources,
        estimate: estimate || compare?.some((row) => row.organic !== null),
        tranco,
        radar,
        measured: isOwn ? siteMeasured : null
      })
    }))
  };
}

/** @param {string} id
 * @param {{ sources: Record<string, string | undefined>, estimate: unknown, tranco: unknown, radar: unknown,
 *   measured: Measured | null }} found */
function sourceStatus(id, { sources, estimate, tranco, radar, measured }) {
  if (sources[id]) return sources[id];
  const present = {
    dataforseo: estimate,
    tranco,
    radar,
    searchConsole: measured?.searchClicks,
    aiReferrals: measured?.aiSessions
  }[/** @type {keyof typeof TRAFFIC_SOURCES} @description ids come from TRAFFIC_SOURCES */ (id)];
  return present ? "used" : "none";
}

/** @param {unknown} value */
const count = (value) => Number(value).toLocaleString("en-US");

/** @param {{ organic?: OrganicEstimate | null, isOwn?: boolean, yearChange?: number | null,
 *   ranks?: { tranco?: TrancoRank | null, radar?: RadarRank | null }, measured?: Measured | null } | null | undefined} estimate */
export function trafficEstimateLines(estimate) {
  /** @type {string[]} */
  const lines = [];
  const organic = estimate?.organic;
  if (organic) {
    const range = `${count(organic.low)} to ${count(organic.high)}`;
    lines.push(
      organic.basis === "calibrated"
        ? `Estimated Google visits a month: about ${count(organic.monthly)} (${range}), the model's ${count(organic.model)} scaled by how your own measured clicks compare with the same model (x${organic.calibration}).`
        : `Estimated Google visits a month: about ${count(organic.monthly)} (${range}). A model of rankings and search volumes, not measured visits.`
    );
    if (estimate.isOwn && organic.calibration)
      lines.push(
        `Your Search Console clicks are x${organic.calibration} of the model, so read other sites' estimates with that in mind.`
      );
  }
  if (estimate?.yearChange !== null && estimate?.yearChange !== undefined)
    lines.push(
      `Estimated ${estimate.yearChange >= 0 ? "growth" : "drop"} of ${Math.abs(estimate.yearChange)}% over the last year.`
    );
  const { tranco, radar } =
    estimate?.ranks ||
    /** @type {{ tranco?: TrancoRank | null, radar?: RadarRank | null }} @description no ranks */ ({});
  if (tranco)
    lines.push(
      `Tranco top-sites rank #${count(tranco.rank)}${tranco.change ? ` (${tranco.change > 0 ? "up" : "down"} ${count(Math.abs(tranco.change))} since ${tranco.since})` : ""}.`
    );
  if (radar)
    lines.push(
      radar.rank
        ? `Cloudflare Radar rank #${count(radar.rank)}.`
        : `Cloudflare Radar: in the top ${count(radar.bucket)}.`
    );
  const measured = estimate?.measured;
  if (measured?.aiSessions)
    lines.push(`Visits from AI assistants: about ${count(measured.aiSessions)} a month (measured).`);
  if (!lines.length) lines.push("No source had figures for this site yet.");
  return lines;
}
