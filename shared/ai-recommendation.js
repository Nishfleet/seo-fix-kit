export const STRENGTH_LABELS = Object.freeze(["Not named", "Mentioned", "Recommended", "Top pick"]);

const STRONG =
  /\b(best|top (pick|choice)|number one|#1|we recommend|i recommend|i'd recommend|my pick|stands out|go-to|winner|first choice|best overall)\b/i;
const RECOMMEND =
  /\b(recommend(ed|s)?|great|excellent|solid|popular|top|leading|worth|good (choice|option|fit)|ideal|strong (choice|option))\b/i;
const NEGATIVE =
  /\b(avoid|not recommend|don't recommend|downside|drawbacks?|lacks?|worse|complaints?|overpriced|outdated|poor|limited|issues)\b/i;

/** @param {string} text @param {number} at @returns {string} */
function sentenceAround(text, at) {
  const before = text.slice(0, at);
  const start = Math.max(before.lastIndexOf("\n"), before.search(/[.!?]\s[^.!?]*$/) + 1, 0);
  const rest = text.slice(at);
  const endMatch = rest.search(/[.!?](\s|$)|\n/);
  return text.slice(start, endMatch === -1 ? text.length : at + endMatch + 1);
}

/** @param {string} text @param {number} at @returns {boolean} */
function listItem(text, at) {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  return /^\s*([-*•]|\d+[.)]|#{1,4})\s/.test(text.slice(lineStart, at + 1));
}

/** @param {unknown} text @param {number} at @param {number} [position] @returns {number} */
export function recommendationStrength(text, at, position) {
  if (!(at >= 0)) return 0;
  const body = String(text || "");
  const sentence = sentenceAround(body, at);
  const negative = NEGATIVE.test(sentence);
  if (position === 1 && STRONG.test(sentence) && !negative) return 3;
  if (
    position === 1 &&
    listItem(body, at) &&
    /^\s*(1[.)]|#{1,4})\s/.test(body.slice(body.lastIndexOf("\n", at - 1) + 1))
  )
    return negative ? 2 : 3;
  if (!negative && (STRONG.test(sentence) || RECOMMEND.test(sentence) || listItem(body, at))) return 2;
  return 1;
}

/** @param {number} part @param {number} whole @returns {number} */
const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** @param {any[]} [answered]
 * @param {{ brand?: { name?: string } | null, competitors?: Array<{ name: string }> }} [site]
 */
export function recommendationSummary(answered = [], site = {}) {
  const entities = [
    { name: site.brand?.name || "", isBrand: true, pick: (/** @type {any} */ sample) => Number(sample.strength) || 0 },
    ...(site.competitors || []).map((entity) => ({
      name: entity.name,
      isBrand: false,
      pick: (/** @type {any} */ sample) =>
        Number((sample.competitors || []).find((/** @type {any} */ row) => row.name === entity.name)?.strength) || 0
    }))
  ];
  const scored = answered.filter((sample) => sample.strength !== undefined && sample.strength !== null);
  if (!scored.length) return [];
  return entities
    .map((entity) => {
      const values = scored.map(entity.pick);
      const named = values.filter((value) => value > 0);
      return {
        name: entity.name,
        isBrand: entity.isBrand,
        answers: scored.length,
        topPick: share(values.filter((value) => value === 3).length, scored.length),
        recommended: share(values.filter((value) => value >= 2).length, scored.length),
        strengthWhenNamed: named.length
          ? Math.round((named.reduce((sum, value) => sum + value, 0) / named.length) * 10) / 10
          : 0
      };
    })
    .sort((a, b) => b.topPick - a.topPick || b.recommended - a.recommended || Number(b.isBrand) - Number(a.isBrand));
}
