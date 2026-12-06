import { PROVIDER_LABELS } from "./ai-visibility.js";

const SLOTS = 5;
const ENGINE_ORDER = Object.keys(PROVIDER_LABELS);

export function trendSeries(trend, metric, { brand = "You", competitors = [] } = {}) {
  if (metric === "share") {
    const named = competitors.map((row) => row.name).filter(Boolean);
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
  const counts = new Map();
  for (const point of trend)
    for (const engine of Object.keys(point.byEngine || {})) counts.set(engine, (counts.get(engine) || 0) + 1);
  const engines = [...counts.keys()]
    .sort((a, b) => counts.get(b) - counts.get(a) || ENGINE_ORDER.indexOf(a) - ENGINE_ORDER.indexOf(b))
    .slice(0, SLOTS)
    .sort((a, b) => ENGINE_ORDER.indexOf(a) - ENGINE_ORDER.indexOf(b));
  return engines.map((engine) => ({
    key: engine,
    label: PROVIDER_LABELS[engine] || engine,
    own: false,
    values: trend.map((point) => point.byEngine?.[engine]?.[metric] ?? null)
  }));
}
