import { promptBranded } from "./ai-prompt-tags.js";

/** @description The playbook's mix for a set of 15 questions: 5 about the category, 4 about the buyer's problem,
 * 3 comparisons and 3 about the brand. */
export const QUESTION_MIX_TARGET = Object.freeze({ category: 5, problem: 4, comparison: 3, brand: 3 });

export const QUESTION_KIND_LABELS = Object.freeze({
  category: "category",
  problem: "problem",
  comparison: "comparison",
  brand: "brand"
});

/** @description Neutral examples for a kind when the site gives nothing to build one from. */
export const NEUTRAL_KIND_EXAMPLES = Object.freeze({
  category: "best [what you sell] for [who buys it]",
  problem: "how do I [solve the problem you fix]",
  comparison: "[your brand] vs [a competitor]",
  brand: "is [your brand] worth it"
});

const TOPIC_LEAD =
  /^(?:(?:what should i look for in|what to look for in)\s+|(?:who|which|what)(?:\s+[\p{L}\p{N}-]+)?\s+(?:makes?|offers?|sells?|has|have|is|are)\s+)?(?:the\s+|a\s+|an\s+)?(?:(?:best|top|cheapest|leading|good|great|recommended|most popular|affordable)\s+)*/iu;

const COMPARISON =
  /(?<![\p{L}\p{N}])(vs\.?|versus|alternatives?|compare|compared|comparison|instead of|switch(?:ing)? from)(?![\p{L}\p{N}])/iu;
const PROBLEM =
  /^(how (do|can|to|should)|why (does|do|is|are|won't|can't|isn't)|what (causes|should i do)|my |i can't|can't |stop |fix |avoid |get rid of )|(?<![\p{L}\p{N}])(problem|issue|error|not working|keeps|slow|stuck|broken|help with)(?![\p{L}\p{N}])/iu;

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {string} text @param {{ name?: string, aliases?: string[], host?: string }} brand
 * @param {string[]} [rivals] competitor names
 * @returns {"brand" | "comparison" | "problem" | "category"} */
export function questionKind(text, brand = {}, rivals = []) {
  const value = String(text || "").trim();
  const namesRival = rivals
    .map((name) => String(name || "").trim())
    .filter((name) => name.length >= 2)
    .some((name) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "iu").test(value));
  const branded = promptBranded(value, brand);
  if (namesRival || COMPARISON.test(value)) return "comparison";
  if (branded) return "brand";
  if (PROBLEM.test(value)) return "problem";
  return "category";
}

const nameText = (value) => {
  const text = String(value || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text === text.toLowerCase() ? text.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase()) : text;
};

/** @description What the site's own category questions are about, such as "trail running shoes" from "best trail
 * running shoes?", skipping any that name the brand or a rival.
 * @param {string[]} texts @param {any} brand @param {string[]} rivals @returns {string} */
function questionTopic(texts, brand, rivals) {
  for (const text of texts) {
    if (questionKind(text, brand, rivals) !== "category") continue;
    const topic = String(text)
      .trim()
      .replace(/[?.!]+$/, "")
      .replace(TOPIC_LEAD, "")
      .trim();
    if (topic.length < 3 || topic.split(/\s+/).length > 8 || QUESTION_WORD.test(topic)) continue;
    if (questionKind(`best ${topic}`, brand, rivals) !== "category") continue;
    return topic;
  }
  return "";
}

/** @description An example question for each kind, built from the site's brand, its competitors and what its own
 * questions are about, with neutral examples where those are missing.
 * @param {string[]} texts @param {{ name?: string, aliases?: string[], host?: string }} [brand]
 * @param {string[]} [rivals] @returns {Record<"category" | "problem" | "comparison" | "brand", string>} */
export function questionExamples(texts = [], brand = {}, rivals = []) {
  const name = String(brand?.name || "").trim();
  const rival = rivals.map(nameText).find((value) => value.length >= 2) || "";
  const topic = questionTopic(texts, brand, rivals);
  return {
    category: topic ? `best ${topic}` : NEUTRAL_KIND_EXAMPLES.category,
    problem: topic ? `how do I choose the right ${topic}` : NEUTRAL_KIND_EXAMPLES.problem,
    comparison:
      name && rival
        ? `${name} vs ${rival}`
        : name
          ? `${name} alternatives`
          : rival
            ? `${rival} alternatives`
            : NEUTRAL_KIND_EXAMPLES.comparison,
    brand: name ? `is ${name} worth it` : NEUTRAL_KIND_EXAMPLES.brand
  };
}

/** @description How a set of questions splits across the four kinds, against the playbook's mix scaled to the set's
 * size, with the kinds that fall short and how many more each needs.
 * @param {string[]} texts @param {any} brand @param {string[]} [rivals] */
export function questionMix(texts = [], brand = {}, rivals = []) {
  const counts = { category: 0, problem: 0, comparison: 0, brand: 0 };
  for (const text of texts) counts[questionKind(text, brand, rivals)] += 1;
  const size = Math.max(texts.length, 15);
  const scale = size / 15;
  const target = Object.fromEntries(
    Object.entries(QUESTION_MIX_TARGET).map(([kind, count]) => [kind, Math.round(count * scale)])
  );
  const examples = questionExamples(texts, brand, rivals);
  const short = Object.keys(counts)
    .filter((kind) => counts[kind] < target[kind])
    .map((kind) => ({ kind, missing: target[kind] - counts[kind], example: examples[kind] }));
  return { counts, target, short };
}

const QUESTION_WORD = /^(how|what|why|which|who|when|where|is|are|can|could|does|do|should|will|would|has|have|any)\b/i;
const SPEAKER =
  /^\s*(?:[-*>•]\s*)?(?:(?:q|question|customer|client|prospect|lead|caller|user|buyer|them)\s*[:\-–]\s*)/i;

/** @description Questions in pasted sales-call notes, support tickets or reviews: sentences that end in a question
 * mark or open with a question word, cleaned of speaker labels and quotes, longest-first duplicates dropped.
 * @param {string} notes @param {number} [limit] @returns {string[]} */
export function questionsFromNotes(notes = "", limit = 20) {
  const found = [];
  const seen = new Set();
  const pieces = String(notes)
    .replace(/\r/g, "")
    .split(/\n+/)
    .flatMap((line) => {
      const asked = line.replace(SPEAKER, "").match(/[^.!?"“”]+\?/g);
      return asked || line.split(/(?<=[.!])\s+/);
    });
  for (const raw of pieces) {
    const text = raw
      .replace(SPEAKER, "")
      .replace(/^["'“‘\s]+|["'”’\s]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < 12 || text.length > 160) continue;
    if (!text.endsWith("?") && !QUESTION_WORD.test(text)) continue;
    if (!text.endsWith("?") && /[.!]$/.test(text) && !/^(how|what|why|which)\b/i.test(text)) continue;
    const question = text.endsWith("?") ? text : `${text.replace(/[.!]+$/, "")}?`;
    const key = question.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(question);
    if (found.length >= limit) break;
  }
  return found;
}
