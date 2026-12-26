import { PROVIDER_LABELS, aiVisibilityRecommendations } from "./ai-visibility.js";
import { trendPoint } from "./ai-visibility-trend.js";
import { currentMarketRuns } from "./ai-visibility-market.js";
import { BRANDING_LABELS, INTENT_LABELS } from "./ai-prompt-tags.js";
import { rateChange, rateRange } from "./rate-range.js";

/** @typedef {{ answers: number, prompts: number, mentionRate?: number | null, citationRate?: number | null, share?: number | null }} AiSegmentCell */
/** @typedef {{ scored: number, positiveRate: number, negativeRate: number }} AiSentimentRow */
/** @typedef {AiSentimentRow & { byEngine?: Record<string, AiSentimentRow | null | undefined> | null }} AiSentiment */
/** @typedef {{ aspect: string, label: string, negativeRate: number, negative: number, mentions: number, rival?: string | null, rivalNegativeRate?: number | null, examples?: string[] }} AiDriver */
/** @typedef {{ drivers?: AiDriver[] | null }} AiAspects */
/** @typedef {import("./ai-visibility-trend.js").TrendSummary & { answers?: number, segments?: { cells?: Record<string, AiSegmentCell | undefined> | null } | null, sentiment?: AiSentiment | null, aspects?: AiAspects | null, lostCount?: number | null, lostCitations?: { withinNoise?: boolean }[] | null, market?: string, [field: string]: unknown }} AiSummary @description the parts of a stored AI visibility run summary this report reads */
/** @typedef {{ status?: string, summary?: AiSummary | null, startedAt?: string, finishedAt?: string }} AiRun */
/** @typedef {{ host: string, brand?: { name?: string } | null }} AiSite */
/** @typedef {"mentionRate" | "citationRate" | "share"} AiMetric */
/** @typedef {ReturnType<typeof clientAiVisibility>} ClientAiVisibility */

const RIVALS = 4;
const STEPS = 3;
const DRIVERS = 3;

/** @param {unknown} value */
const pct = (value) => Math.round(Number(value) || 0);
/** @param {unknown} value */
const maybe = (value) => (value === null || value === undefined ? null : pct(value));

/** @type {[string, string][]} */
const SEGMENTS = [
  ["nonbranded:all", BRANDING_LABELS.nonbranded],
  ["branded:all", BRANDING_LABELS.branded],
  ...Object.entries(INTENT_LABELS).map(([key, label]) => /** @type {[string, string]} */ ([`all:${key}`, label]))
];

/** @param {AiSummary | null | undefined} summary */
export function segmentRows(summary) {
  /** @type {Record<string, AiSegmentCell | undefined>} */
  const cells = summary?.segments?.cells || {};
  return SEGMENTS.flatMap(([key, label]) => {
    const cell = cells[key];
    if (!cell || !(cell.answers > 0)) return [];
    return [
      {
        key,
        label,
        prompts: cell.prompts,
        mentionRate: maybe(cell.mentionRate),
        citationRate: maybe(cell.citationRate),
        share: maybe(cell.share)
      }
    ];
  });
}

/** @param {AiSentiment | null | undefined} sentiment */
function sentimentView(sentiment) {
  if (!sentiment?.scored) return null;
  /** @param {AiSentimentRow} row */
  const share = (row) => ({
    positiveRate: pct(row.positiveRate),
    negativeRate: pct(row.negativeRate),
    neutralRate: Math.max(0, 100 - pct(row.positiveRate) - pct(row.negativeRate)),
    answers: row.scored
  });
  return {
    ...share(sentiment),
    engines: Object.entries(sentiment.byEngine || {})
      .flatMap(([key, row]) =>
        row && row.scored > 0 ? [{ key, label: PROVIDER_LABELS[key] || key, ...share(row) }] : []
      )
      .sort((a, b) => b.negativeRate - a.negativeRate)
  };
}

/** @param {AiAspects | null | undefined} aspects */
function driverView(aspects) {
  return (aspects?.drivers || []).slice(0, DRIVERS).map((row) => ({
    aspect: row.aspect,
    label: row.label,
    negativeRate: pct(row.negativeRate),
    negative: row.negative,
    mentions: row.mentions,
    rival: row.rival || null,
    rivalNegativeRate: row.rival ? pct(row.rivalNegativeRate) : null,
    example: row.examples?.[0] || ""
  }));
}

/** @param {AiSite | null | undefined} site @param {AiRun[]} [runs] newest first */
export function clientAiVisibility(site, runs = []) {
  /** @type {(AiRun & { summary: AiSummary })[]} */
  const done = /** @type {(AiRun & { summary: AiSummary })[]} */ (
    currentMarketRuns(runs.filter((run) => run?.status === "done" && Number(run.summary?.answers) > 0))
  );
  if (!site || !done.length) return null;
  const latest = done[0];
  const point = trendPoint(latest);
  const summary = latest.summary;
  const trend = done
    .slice()
    .reverse()
    .map((run) => ({ run, row: trendPoint(run) }))
    .map(({ run, row }) => ({
      at: row.at,
      mentionRate: pct(row.mentionRate),
      citationRate: pct(row.citationRate),
      share: pct(row.share),
      sentiment: sentimentView(run.summary?.sentiment),
      topNegativeAspect: run.summary?.aspects?.drivers?.[0]?.label || null,
      nonBranded: row.nonBranded
        ? {
            mentionRate: maybe(row.nonBranded.mentionRate),
            citationRate: maybe(row.nonBranded.citationRate),
            share: maybe(row.nonBranded.share)
          }
        : null,
      brandedMentionRate: maybe(row.branded?.mentionRate),
      byEngine: Object.fromEntries(
        Object.entries(row.byEngine).map(([key, engine]) => [
          key,
          { mentionRate: pct(engine.mentionRate), citationRate: pct(engine.citationRate) }
        ])
      )
    }));
  const previous = trend.length > 1 ? trend.at(-2) : null;
  const before = done.length > 1 ? trendPoint(done[1]) : null;
  /** @param {NonNullable<typeof before>} base @param {AiMetric} metric */
  const moved = (base, metric) => {
    /** @param {typeof point} row */
    const whole = (row) => (metric === "share" ? row.mentions : row.answers);
    return rateChange(base[metric], whole(base), point[metric], whole(point)).withinNoise;
  };
  return {
    host: site.host,
    brand: site.brand?.name || site.host,
    at: point.at,
    answers: point.answers,
    mentionRate: pct(point.mentionRate),
    citationRate: pct(point.citationRate),
    share: pct(point.share),
    ranges: {
      mentionRate: rateRange(point.mentionRate, point.answers),
      citationRate: rateRange(point.citationRate, point.answers),
      share: rateRange(point.share, point.mentions)
    },
    change: previous
      ? {
          mentionRate: pct(point.mentionRate) - previous.mentionRate,
          citationRate: pct(point.citationRate) - previous.citationRate,
          share: pct(point.share) - previous.share
        }
      : null,
    withinNoise: before
      ? {
          mentionRate: moved(before, "mentionRate"),
          citationRate: moved(before, "citationRate"),
          share: moved(before, "share")
        }
      : null,
    engines: Object.entries(point.byEngine)
      .map(([key, row]) => ({
        key,
        label: PROVIDER_LABELS[key] || key,
        mentionRate: pct(row.mentionRate),
        citationRate: pct(row.citationRate),
        answers: row.answers ?? null,
        mentionRange: rateRange(row.mentionRate, row.answers),
        citationRange: rateRange(row.citationRate, row.answers)
      }))
      .sort((a, b) => b.mentionRate - a.mentionRate),
    rivals: Object.entries(point.rivals)
      .map(([name, share]) => ({ name, share: pct(share) }))
      .sort((a, b) => b.share - a.share)
      .slice(0, RIVALS),
    segments: segmentRows(summary),
    lostCitations: summary.lostCount ?? (summary.lostCitations || []).filter((row) => !row.withinNoise).length,
    sentiment: sentimentView(summary.sentiment),
    drivers: driverView(summary.aspects),
    nextSteps: aiVisibilityRecommendations(summary, site)
      .slice(0, STEPS)
      .map((item) => ({ title: item.title, detail: item.detail })),
    trend
  };
}

/** @param {ClientAiVisibility} ai */
export function aiVisibilityRows(ai) {
  if (!ai) return [];
  return ai.trend.flatMap((row) => {
    const base = { date: String(row.at || "").slice(0, 10), site: ai.host };
    /** @param {string} key */
    const toneOf = (key) => row.sentiment?.engines.find((engine) => engine.key === key) || null;
    return [
      {
        ...base,
        engine: "All engines",
        mention_rate: row.mentionRate,
        citation_rate: row.citationRate,
        share_of_voice: row.share,
        positive_rate: row.sentiment?.positiveRate ?? null,
        negative_rate: row.sentiment?.negativeRate ?? null,
        top_negative_aspect: row.topNegativeAspect || null,
        ...(row.nonBranded
          ? {
              non_branded_mention_rate: row.nonBranded.mentionRate,
              non_branded_citation_rate: row.nonBranded.citationRate,
              non_branded_share_of_voice: row.nonBranded.share,
              branded_mention_rate: row.brandedMentionRate
            }
          : {})
      },
      ...Object.entries(row.byEngine).map(([key, engine]) => ({
        ...base,
        engine: PROVIDER_LABELS[key] || key,
        mention_rate: engine.mentionRate,
        citation_rate: engine.citationRate,
        share_of_voice: null,
        positive_rate: toneOf(key)?.positiveRate ?? null,
        negative_rate: toneOf(key)?.negativeRate ?? null,
        top_negative_aspect: null
      }))
    ];
  });
}
