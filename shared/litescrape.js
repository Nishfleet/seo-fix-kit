/** @param {unknown} value
 * @returns {any[]} a list from LiteScrape's JSON, or an empty one */
const list = (value) => (Array.isArray(value) ? value : []);

/** @param {unknown} blocks
 * @returns {string} */
function blockText(blocks) {
  /** @type {string[]} */
  const parts = [];
  for (const block of list(blocks)) {
    if (block?.snippet) parts.push(String(block.snippet));
    if (Array.isArray(block?.list)) parts.push(blockText(block.list));
  }
  return parts.filter(Boolean).join(" ");
}

/** @param {any} payload LiteScrape's JSON */
export function overviewDeferred(payload) {
  if (payload?.ai_overview) return false;
  return /defer|pending|async|load|separate/i.test(String(payload?.search_metadata?.ai_overview_state || ""));
}

/** @param {any} block LiteScrape's AI overview */
export function litescrapeOverview(block) {
  if (!block || typeof block !== "object") return null;
  return {
    text: blockText(block.text_blocks),
    references: list(block.references).map((ref) => ({ link: ref?.link, title: ref?.title, source: ref?.source }))
  };
}

/** @param {any} payload LiteScrape's JSON @param {any} [overview] its AI overview */
export function litescrapeAsSerper(payload, overview = payload?.ai_overview) {
  const local = Array.isArray(payload?.local_results) ? payload.local_results : list(payload?.local_results?.places);
  const aiOverview = litescrapeOverview(overview);
  return {
    organic: list(payload?.organic_results).map((row) => ({
      position: Number(row?.position) || 0,
      link: row?.link,
      title: row?.title
    })),
    ...(aiOverview ? { aiOverview } : {}),
    ...(payload?.answer_box ? { answerBox: payload.answer_box } : {}),
    ...(payload?.knowledge_graph ? { knowledgeGraph: payload.knowledge_graph } : {}),
    places: local,
    shopping: list(payload?.shopping_results),
    peopleAlsoAsk: list(payload?.related_questions),
    videos: [...list(payload?.video_results), ...list(payload?.inline_videos)],
    topStories: list(payload?.top_stories),
    relatedSearches: list(payload?.related_searches)
  };
}
