import { cleanText } from "./text.js";

export const FOLLOW_UP_LIMITS = Object.freeze({ perAnswer: 8, length: 200, listed: 50, kept: 200, autoMinAnswers: 2 });

export const FOLLOW_UP_AUTO_TRACK = Object.freeze({ proof_monitoring: 2, agency_workspace: 5, founder: 5 });

export const FOLLOW_UP_SOURCE = "follow_up";

/** @param {unknown} value @returns {any[]} */
const list = (value) => (Array.isArray(value) ? value : []);

/** @param {unknown} text @returns {string} */
export function followUpKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** @param {unknown} values @returns {string[]} */
export function cleanFollowUps(values) {
  const seen = new Set();
  const out = [];
  for (const value of list(values)) {
    const text = cleanText(typeof value === "string" ? value : "", FOLLOW_UP_LIMITS.length);
    const key = followUpKey(text);
    if (!key || key.split(" ").length < 3 || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= FOLLOW_UP_LIMITS.perAnswer) break;
  }
  return out;
}

/** @param {any} payload @returns {string[]} */
export function perplexityFollowUps(payload) {
  return cleanFollowUps(payload?.related_questions);
}

/** @param {any} payload @returns {string[]} */
export function braveFollowUps(payload) {
  return cleanFollowUps(list(payload?.faq?.results).map((row) => row?.question));
}

/** @param {any} payload @returns {string[]} */
export function dataForSeoFollowUps(payload) {
  const items = list(payload?.tasks?.[0]?.result?.[0]?.items);
  return cleanFollowUps(
    items
      .filter((item) => item?.type === "people_also_ask")
      .flatMap((item) => list(item.items))
      .map((row) => row?.title)
  );
}

/** @param {string} plan @returns {number} */
export const autoTrackLimit = (plan) =>
  FOLLOW_UP_AUTO_TRACK[/** @type {keyof typeof FOLLOW_UP_AUTO_TRACK} */ (plan)] || 0;

/** @param {any} row @param {Set<string>} [trackedKeys] */
export function followUpView(row, trackedKeys = new Set()) {
  return {
    text: row.text,
    answers: Number(row.answers) || 0,
    engines: String(row.engines || "")
      .split(",")
      .filter(Boolean),
    prompt: row.first_prompt || "",
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    tracked: Boolean(row.tracked_at) || trackedKeys.has(row.question_key),
    trackedBy: row.tracked_by || null
  };
}

/** @param {unknown} rows
 * @param {{ prompts?: Array<string | { text?: string } | null | undefined>, limit?: number, room?: number }} [options]
 * @returns {any[]}
 */
export function autoTrackPicks(rows, { prompts = [], limit = 0, room = 0 } = {}) {
  const tracked = new Set(prompts.map((prompt) => followUpKey(typeof prompt === "string" ? prompt : prompt?.text)));
  const take = Math.max(0, Math.min(limit, room));
  return list(rows)
    .filter(
      (row) =>
        !row.tracked_at && Number(row.answers) >= FOLLOW_UP_LIMITS.autoMinAnswers && !tracked.has(row.question_key)
    )
    .sort(
      (a, b) => Number(b.answers) - Number(a.answers) || String(b.last_seen_at).localeCompare(String(a.last_seen_at))
    )
    .slice(0, take);
}
