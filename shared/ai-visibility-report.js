import { PROVIDER_LABELS, aiVisibilityRecommendations } from "./ai-visibility.js";
import { trendPoint } from "./ai-visibility-trend.js";

const RIVALS = 4;
const STEPS = 3;
const DRIVERS = 3;

const pct = (value) => Math.round(Number(value) || 0);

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
  const done = runs.filter((run) => run?.status === "done" && run.summary?.answers > 0);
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
      byEngine: Object.fromEntries(
        Object.entries(row.byEngine).map(([key, engine]) => [
          key,
          { mentionRate: pct(engine.mentionRate), citationRate: pct(engine.citationRate) }
        ])
      )
    }));
  const previous = trend.length > 1 ? trend.at(-2) : null;
  return {
    host: site.host,
    brand: site.brand?.name || site.host,
    at: point.at,
    answers: point.answers,
    mentionRate: pct(point.mentionRate),
    citationRate: pct(point.citationRate),
    share: pct(point.share),
    change: previous
      ? {
          mentionRate: pct(point.mentionRate) - previous.mentionRate,
          citationRate: pct(point.citationRate) - previous.citationRate,
          share: pct(point.share) - previous.share
        }
      : null,
    engines: Object.entries(point.byEngine)
      .map(([key, row]) => ({
        key,
        label: PROVIDER_LABELS[key] || key,
        mentionRate: pct(row.mentionRate),
        citationRate: pct(row.citationRate)
      }))
      .sort((a, b) => b.mentionRate - a.mentionRate),
    rivals: Object.entries(point.rivals)
      .map(([name, share]) => ({ name, share: pct(share) }))
      .sort((a, b) => b.share - a.share)
      .slice(0, RIVALS),
    lostCitations: (summary.lostCitations || []).filter((row) => !row.withinNoise).length,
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
        top_negative_aspect: row.topNegativeAspect || null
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
