/** @typedef {{ snippet?: unknown, list?: unknown }} TextBlock */
/** @typedef {{ link?: unknown, title?: unknown, source?: unknown }} ResultRow */
/** @typedef {{ text_blocks?: unknown, references?: unknown }} OverviewBlock */
/** @typedef {{
 *   ai_overview?: OverviewBlock | null, search_metadata?: { ai_overview_state?: unknown } | null,
 *   local_results?: unknown, organic_results?: unknown, answer_box?: unknown, knowledge_graph?: unknown,
 *   shopping_results?: unknown, related_questions?: unknown, video_results?: unknown, inline_videos?: unknown,
 *   top_stories?: unknown, related_searches?: unknown
 * } | null | undefined} LitescrapePayload
 */

/** @param {unknown} value @returns {unknown[]} */
const list = (value) => (Array.isArray(value) ? value : []);

/** @param {unknown} blocks @returns {string} */
function blockText(blocks) {
  const parts = [];
  for (const block of /** @type {(TextBlock | null)[]} @description provider blocks, every field optional */ (
    list(blocks)
  )) {
    if (block?.snippet) parts.push(String(block.snippet));
    if (Array.isArray(block?.list)) parts.push(blockText(block.list));
  }
  return parts.filter(Boolean).join(" ");
}

/** @param {LitescrapePayload} payload */
export function overviewDeferred(payload) {
  if (payload?.ai_overview) return false;
  return /defer|pending|async|load|separate/i.test(String(payload?.search_metadata?.ai_overview_state || ""));
}

/** @param {OverviewBlock | null | undefined} block */
export function litescrapeOverview(block) {
  if (!block || typeof block !== "object") return null;
  return {
    text: blockText(block.text_blocks),
    references: /** @type {(ResultRow | null)[]} @description provider rows, every field optional */ (
      list(block.references)
    ).map((ref) => ({ link: ref?.link, title: ref?.title, source: ref?.source }))
  };
}

/** @param {LitescrapePayload} payload @param {OverviewBlock | null} [overview] */
export function litescrapeAsSerper(payload, overview = payload?.ai_overview) {
  const local = Array.isArray(payload?.local_results)
    ? payload.local_results
    : list(
        /** @type {{ places?: unknown } | null | undefined} @description not a list here */ (payload?.local_results)
          ?.places
      );
  const aiOverview = litescrapeOverview(overview);
  return {
    organic: /** @type {(ResultRow & { position?: unknown } | null)[]} @description provider rows */ (
      list(payload?.organic_results)
    ).map((row) => ({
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
