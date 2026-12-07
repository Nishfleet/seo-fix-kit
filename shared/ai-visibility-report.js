import { PROVIDER_LABELS, aiVisibilityRecommendations } from "./ai-visibility.js";
import { trendPoint } from "./ai-visibility-trend.js";

const RIVALS = 4;
const STEPS = 3;

const pct = (value) => Math.round(Number(value) || 0);

export function clientAiVisibility(site, runs = []) {
  const done = runs.filter((run) => run?.status === "done" && run.summary?.answers > 0);
  if (!site || !done.length) return null;
  const latest = done[0];
  const point = trendPoint(latest);
  const summary = latest.summary;
  const trend = done
    .slice()
    .reverse()
    .map(trendPoint)
    .map((row) => ({
      at: row.at,
      mentionRate: pct(row.mentionRate),
      citationRate: pct(row.citationRate),
      share: pct(row.share),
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
    return [
      {
        ...base,
        engine: "All engines",
        mention_rate: row.mentionRate,
        citation_rate: row.citationRate,
        share_of_voice: row.share
      },
      ...Object.entries(row.byEngine).map(([key, engine]) => ({
        ...base,
        engine: PROVIDER_LABELS[key] || key,
        mention_rate: engine.mentionRate,
        citation_rate: engine.citationRate,
        share_of_voice: null
      }))
    ];
  });
}
