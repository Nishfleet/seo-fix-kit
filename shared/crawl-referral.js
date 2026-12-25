export const CRAWL_REFERRAL_WEEKS = 4;
const DAY_MS = 86_400_000;

export const CRAWLER_ENGINES = Object.freeze({
  GPTBot: "ChatGPT",
  "OAI-SearchBot": "ChatGPT",
  "ChatGPT-User": "ChatGPT",
  PerplexityBot: "Perplexity",
  "Perplexity-User": "Perplexity",
  ClaudeBot: "Claude",
  "Claude-SearchBot": "Claude",
  "Claude-User": "Claude",
  "Google-Agent": "Gemini",
  "MistralAI-User": "Mistral",
  "Meta-ExternalAgent": "Meta AI",
  "Meta-WebIndexer": "Meta AI",
  "Meta-ExternalFetcher": "Meta AI",
  "Google-GeminiNotebook": "Gemini",
  "Amzn-SearchBot": "Alexa",
  "Amzn-User": "Alexa"
});

/** @param {number} crawls @param {number} visits */
const ratioOf = (crawls, visits) => (visits > 0 ? Math.round((crawls / visits) * 10) / 10 : null);

/** @param {string} day @param {number} now @param {number} weeks */
function weekIndex(day, now, weeks) {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(time)) return -1;
  const age = Math.floor((now - time) / (7 * DAY_MS));
  return age >= 0 && age < weeks ? weeks - 1 - age : -1;
}

/** @typedef {{ engine: string, crawls: number, visits: number, weeks: { crawls: number, visits: number }[] }} EngineTally */

/** @param {{ crawler: string, day: string, hits?: unknown }[]} [hitRows] @param {{ engine?: string | null, day: string, views?: unknown }[]} [visitRows] @param {{ now?: number, weeks?: number }} [options] */
export function crawlToVisit(hitRows = [], visitRows = [], { now = Date.now(), weeks = CRAWL_REFERRAL_WEEKS } = {}) {
  /** @type {Map<string, EngineTally>} */
  const engines = new Map();
  /** @param {string} engine */
  const entryFor = (engine) => {
    if (!engines.has(engine)) {
      engines.set(engine, {
        engine,
        crawls: 0,
        visits: 0,
        weeks: Array.from({ length: weeks }, () => ({ crawls: 0, visits: 0 }))
      });
    }
    return /** @type {EngineTally} set just above when missing */ (engines.get(engine));
  };
  for (const row of hitRows) {
    const engine = /** @type {Readonly<Record<string, string | undefined>>} */ (CRAWLER_ENGINES)[row.crawler];
    const index = weekIndex(row.day, now, weeks);
    if (!engine || index < 0) continue;
    const hits = Number(row.hits) || 0;
    const entry = entryFor(engine);
    entry.crawls += hits;
    entry.weeks[index].crawls += hits;
  }
  for (const row of visitRows) {
    const index = weekIndex(row.day, now, weeks);
    if (!row.engine || index < 0) continue;
    const views = Number(row.views) || 0;
    const entry = entryFor(row.engine);
    entry.visits += views;
    entry.weeks[index].visits += views;
  }
  const rows = [...engines.values()]
    .filter((entry) => entry.crawls > 0)
    .map((entry) => {
      const trend = entry.weeks.map((week) => ({ ...week, ratio: ratioOf(week.crawls, week.visits) }));
      const known = trend.filter((week) => week.ratio !== null);
      const first = /** @type {number} only compared once known has two rows, all with ratios */ (known[0]?.ratio);
      const last = /** @type {number} only compared once known has two rows, all with ratios */ (known.at(-1)?.ratio);
      const direction =
        known.length < 2 || first === last
          ? "flat"
          : last < first * 0.8
            ? "better"
            : last > first * 1.25
              ? "worse"
              : "flat";
      return {
        engine: entry.engine,
        crawls: entry.crawls,
        visits: entry.visits,
        ratio: ratioOf(entry.crawls, entry.visits),
        trend,
        direction
      };
    })
    .sort((a, b) => b.crawls - a.crawls || a.engine.localeCompare(b.engine));
  return { windowDays: weeks * 7, engines: rows };
}
