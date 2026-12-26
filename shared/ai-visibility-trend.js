import { PROVIDER_LABELS } from "./ai-visibility.js";

const SLOTS = 5;
const ENGINE_ORDER = Object.keys(PROVIDER_LABELS);

/** @typedef {{ mentionRate?: number, citationRate?: number, answers?: number }} EngineRates */
/** @typedef {{ share?: number | null, rivals?: Record<string, number | null> | null,
 *   byEngine?: Record<string, EngineRates> | null }} TrendPoint */
/** @typedef {{ name?: string, isBrand?: unknown, share?: number | null, mentions?: unknown }} ShareRow */

/** @param {TrendPoint[]} trend
 * @param {string} metric "share", "mentionRate" or "citationRate"
 * @param {{ brand?: string, competitors?: Array<{ name?: string }> }} [names] */
export function trendSeries(trend, metric, { brand = "You", competitors = [] } = {}) {
  if (metric === "share") {
    const named = /** @type {string[]} @description empty names are filtered out */ (
      competitors.map((row) => row.name).filter(Boolean)
    );
    const seen = new Set(trend.flatMap((point) => Object.keys(point.rivals || {})));
    const rivals = [...named.filter((name) => seen.has(name)), ...[...seen].filter((name) => !named.includes(name))];
    return [
      { key: "brand", label: brand, own: true, values: trend.map((point) => point.share ?? null) },
      ...rivals.slice(0, SLOTS - 1).map((name) => ({
        key: name,
        label: name,
        own: false,
        values: trend.map((point) => point.rivals?.[name] ?? null)
      }))
    ];
  }
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const point of trend)
    for (const engine of Object.keys(point.byEngine || {})) counts.set(engine, (counts.get(engine) || 0) + 1);
  const engines = [...counts.keys()]
    .sort(
      (a, b) =>
        /** @type {number} @description a counted engine */ (counts.get(b)) -
          /** @type {number} @description a counted engine */ (counts.get(a)) ||
        ENGINE_ORDER.indexOf(a) - ENGINE_ORDER.indexOf(b)
    )
    .slice(0, SLOTS)
    .sort((a, b) => ENGINE_ORDER.indexOf(a) - ENGINE_ORDER.indexOf(b));
  return engines.map((engine) => ({
    key: engine,
    label:
      /** @type {Readonly<Record<string, string>>} @description any engine id can be looked up */ (PROVIDER_LABELS)[
        engine
      ] || engine,
    own: false,
    values: trend.map(
      (point) =>
        point.byEngine?.[engine]?.[
          /** @type {keyof EngineRates} @description the other metrics are engine rates */ (metric)
        ] ?? null
    )
  }));
}

/** @typedef {{ mentionRate?: number | null, citationRate?: number | null, share?: number | null }} SegmentCell */
/** @typedef {{ mentionRate?: number, citationRate?: number, answers?: number, shareOfVoice?: ShareRow[],
 *   sentiment?: { positiveRate?: number | null } | null,
 *   segments?: { cells?: Record<string, SegmentCell | undefined> | null } | null, models?: Record<string, string[]>, byProvider?: Record<string, EngineRates> }} RunSummary */

/** @param {{ finishedAt?: string | null, startedAt?: string, summary?: RunSummary | null }} run */
export function trendPoint(run) {
  const brand = run.summary?.shareOfVoice?.find((row) => row.isBrand);
  return {
    at: run.finishedAt || run.startedAt,
    mentionRate: run.summary?.mentionRate ?? 0,
    citationRate: run.summary?.citationRate ?? 0,
    share: brand?.share ?? 0,
    answers: run.summary?.answers ?? 0,
    mentions: (run.summary?.shareOfVoice || []).reduce((sum, row) => sum + (Number(row?.mentions) || 0), 0),
    positiveRate: run.summary?.sentiment?.positiveRate ?? null,
    nonBranded: run.summary?.segments?.cells?.["nonbranded:all"] || null,
    branded: run.summary?.segments?.cells?.["branded:all"] || null,
    models: run.summary?.models || {},
    byEngine: Object.fromEntries(
      Object.entries(run.summary?.byProvider || {})
        .filter(([, row]) => /** @type {number} @description an unset count compares as none */ (row?.answers) > 0)
        .map(([engine, row]) => [
          engine,
          {
            mentionRate: row.mentionRate ?? 0,
            citationRate: row.citationRate ?? 0,
            answers: /** @type {number} @description only engines with answers are kept */ (row.answers)
          }
        ])
    ),
    rivals: Object.fromEntries(
      (run.summary?.shareOfVoice || [])
        .filter((row) => !row.isBrand && row.name)
        .map((row) => [row.name, row.share ?? 0])
    )
  };
}
