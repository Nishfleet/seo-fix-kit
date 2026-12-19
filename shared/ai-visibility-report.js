import { PROVIDER_LABELS, aiVisibilityRecommendations } from "./ai-visibility.js";
import { trendPoint } from "./ai-visibility-trend.js";
import { currentMarketRuns } from "./ai-visibility-market.js";
import { BRANDING_LABELS, INTENT_LABELS } from "./ai-prompt-tags.js";
import { rateChange, rateRange } from "./rate-range.js";

const RIVALS = 4;
const STEPS = 3;
const DRIVERS = 3;

const pct = (value) => Math.round(Number(value) || 0);
const maybe = (value) => (value === null || value === undefined ? null : pct(value));

const SEGMENTS = [
  ["nonbranded:all", BRANDING_LABELS.nonbranded],
  ["branded:all", BRANDING_LABELS.branded],
  ...Object.entries(INTENT_LABELS).map(([key, label]) => [`all:${key}`, label])
];

export function segmentRows(summary) {
  const cells = summary?.segments?.cells || {};
  return SEGMENTS.filter(([key]) => cells[key]?.answers > 0).map(([key, label]) => ({
    key,
    label,
    prompts: cells[key].prompts,
    mentionRate: maybe(cells[key].mentionRate),
    citationRate: maybe(cells[key].citationRate),
    share: maybe(cells[key].share)
  }));
}

function sentimentView(sentiment) {
  if (!sentiment?.scored) return null;
  const share = (row) => ({
    positiveRate: pct(row.positiveRate),
    negativeRate: pct(row.negativeRate),
    neutralRate: Math.max(0, 100 - pct(row.positiveRate) - pct(row.negativeRate)),
    answers: row.scored
  });
  return {
    ...share(sentiment),
    engines: Object.entries(sentiment.byEngine || {})
      .filter(([, row]) => row?.scored > 0)
      .map(([key, row]) => ({ key, label: PROVIDER_LABELS[key] || key, ...share(row) }))
      .sort((a, b) => b.negativeRate - a.negativeRate)
  };
}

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

export function clientAiVisibility(site, runs = []) {
  const done = currentMarketRuns(runs.filter((run) => run?.status === "done" && run.summary?.answers > 0));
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
  const moved = (metric) => {
    const whole = (row) => (metric === "share" ? row.mentions : row.answers);
    return rateChange(before[metric], whole(before), point[metric], whole(point)).withinNoise;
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
      ? { mentionRate: moved("mentionRate"), citationRate: moved("citationRate"), share: moved("share") }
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

export function aiVisibilityRows(ai) {
  if (!ai) return [];
  return ai.trend.flatMap((row) => {
    const base = { date: String(row.at || "").slice(0, 10), site: ai.host };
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
