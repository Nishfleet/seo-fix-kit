import { contentTokens } from "./aeo-signals.js";

export const TOPIC_LIMIT = 20;

const rate = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

export function siteTopics(latest = [], tagRows = [], clusters = []) {
  const known = new Set(latest.map((row) => row.keyword));
  const byTag = new Map();
  for (const { keyword, tag } of tagRows) {
    if (!known.has(keyword)) continue;
    if (!byTag.has(tag)) byTag.set(tag, []);
    byTag.get(tag).push(keyword);
  }
  if (byTag.size) return [...byTag.entries()].map(([name, keywords]) => ({ name, source: "group", keywords }));
  return clusters.map((cluster) => ({ name: cluster.name, source: "cluster", keywords: cluster.keywords }));
}

export function matchTopic(prompt, topics) {
  const words = new Set(contentTokens(prompt));
  let best = null;
  for (const [index, topic] of topics.entries()) {
    let score = 0;
    const vocabulary = new Set();
    for (const keyword of topic.keywords) {
      const tokens = contentTokens(keyword);
      tokens.forEach((token) => vocabulary.add(token));
      if (tokens.length && tokens.every((token) => words.has(token))) score += 2;
    }
    for (const token of vocabulary) if (words.has(token)) score += 1;
    if (score >= 2 && (!best || score > best.score)) best = { index, score };
  }
  return best ? best.index : -1;
}

function promptCells(row) {
  return Object.values(row.providers || {}).filter((cell) => cell && !cell.error);
}

export function topicComparison({ latest = [], tagRows = [], clusters = [], prompts = [], domain = "" }) {
  const topics = siteTopics(latest, tagRows, clusters);
  const byKeyword = new Map(latest.map((row) => [row.keyword, row]));
  const asked = topics.map(() => []);
  const unmatched = [];
  for (const row of prompts) {
    const index = matchTopic(row.prompt, topics);
    if (index >= 0) asked[index].push(row);
    else unmatched.push(row.prompt);
  }
  const rows = topics.map((topic, index) => {
    const tracked = topic.keywords.map((keyword) => byKeyword.get(keyword)).filter(Boolean);
    const ranked = tracked.filter((row) => row.position > 0);
    const overviews = tracked.filter((row) => Array.isArray(row.aiSources) && row.aiSources.length);
    const cells = asked[index].flatMap(promptCells);
    const google = {
      keywords: tracked.length,
      top10: ranked.length,
      top10Rate: rate(ranked.length, tracked.length),
      averagePosition: ranked.length
        ? Math.round((ranked.reduce((sum, row) => sum + row.position, 0) / ranked.length) * 10) / 10
        : null,
      overviews: overviews.length,
      overviewCited: overviews.filter((row) => row.aiSources.includes(domain)).length
    };
    const ai = asked[index].length
      ? {
          questions: asked[index].map((row) => row.prompt),
          answers: cells.length,
          mentionRate: rate(cells.filter((cell) => cell.mentioned).length, cells.length),
          citationRate: rate(cells.filter((cell) => cell.cited).length, cells.length)
        }
      : null;
    return { name: topic.name, source: topic.source, google, ai, verdict: verdict(google, ai) };
  });
  return {
    source: topics[0]?.source || "",
    topics: rows
      .sort((a, b) => b.google.keywords - a.google.keywords || a.name.localeCompare(b.name))
      .slice(0, TOPIC_LIMIT),
    unmatched: unmatched.slice(0, 10)
  };
}

function verdict(google, ai) {
  if (!ai) return "no_questions";
  const ranks = google.top10Rate >= 50;
  const named = ai.mentionRate >= 50;
  if (ranks && !named) return "rank_not_ai";
  if (!ranks && named) return "ai_not_rank";
  return ranks ? "both" : "neither";
}
