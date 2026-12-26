export const CANCEL_CATEGORIES = ["value", "price", "risk", "effort"];
export const UNCLASSIFIED = "unclassified";

/** @type {Record<string, string>} */
export const CANCEL_REASON_CATEGORY = {
  price: "price",
  missing: "value",
  unused: "value",
  done: "value",
  switched: "value",
  effort: "effort",
  risk: "risk",
  other: UNCLASSIFIED
};

export const CANCEL_REASONS = Object.keys(CANCEL_REASON_CATEGORY);

/** @type {Array<[string, string]>} */
export const CANCEL_REASON_CHOICES = [
  ["price", "Too expensive for what I got"],
  ["unused", "I didn't use it enough"],
  ["missing", "It was missing something I needed"],
  ["done", "My problems are fixed, I don't need it now"],
  ["effort", "It took too much time or work to set up and apply fixes"],
  ["risk", "I didn't trust the results, or worried about changes to my site"],
  ["other", "Something else"]
];

const KEYWORDS = {
  price: /\b(expensive|pric(e|es|ey|ing)|costs?|costly|afford(able)?|budget|cheaper|money|fees?|too much to pay)\b/g,
  effort:
    /\b(no time|not enough time|(don't|do not|didn't|did not) have (the )?time|busy|time[- ]consuming|complicated|complex|confus(ing|ed)|hard to|difficult|set ?up|technical|too much work|overwhelm(ing|ed)?|learning curve|developers?|manual(ly)?)\b/g,
  risk: /\b(trust|accura(te|cy)|inaccurate|wrong|false (positives?|alarms?)|broke|break(s|ing)?|broken|risk(y|s)?|unsafe|scared|worr(y|ied)|afraid|privacy|gdpr|security|hacked|my data|permissions?|hallucinat\w*)\b/g,
  value:
    /\b(useless|not useful|no value|(don't|do not|didn't|did not) need|not using|unused|never used|rarely used|missing|lacks?|features?|competitors?|switch(ed|ing)?|ahrefs|semrush|moz|screaming frog|alternatives?|no results|(didn't|did not) help|fixed|done)\b/g
};

/** @param {unknown} text
 * @returns {string}
 */
export function classifyCancelComment(text) {
  const clean = String(text || "")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'");
  if (!clean.trim()) return UNCLASSIFIED;
  const scores = Object.entries(KEYWORDS)
    .map(([category, pattern]) => /** @type {[string, number]} */ ([category, [...clean.matchAll(pattern)].length]))
    .filter(([, hits]) => hits > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!scores.length || (scores[1] && scores[1][1] === scores[0][1])) return UNCLASSIFIED;
  return String(scores[0][0]);
}

/** @param {unknown} reason
 * @param {unknown} [comment]
 * @returns {string}
 */
export function cancelCategory(reason, comment = "") {
  const mapped = CANCEL_REASON_CATEGORY[String(reason || "")];
  return mapped && mapped !== UNCLASSIFIED ? mapped : classifyCancelComment(comment);
}

/** @param {Array<{ reason?: string | null, comment?: string | null, category?: string | null, outcome?: string | null }>} rows
 */
export function cancelCategoryBreakdown(rows = []) {
  const keys = [...CANCEL_CATEGORIES, UNCLASSIFIED];
  /** @typedef {{ cancels: number, saved: number, reasons: Map<string, number> }} CategoryGroup */
  const groups = new Map(
    keys.map((key) => [key, /** @type {CategoryGroup} */ ({ cancels: 0, saved: 0, reasons: new Map() })])
  );
  for (const row of rows) {
    const stored = String(row.category || "");
    const key = keys.includes(stored) ? stored : cancelCategory(row.reason, row.comment);
    const group = /** @type {CategoryGroup} */ (groups.get(key) || groups.get(UNCLASSIFIED));
    if (row.outcome === "saved") {
      group.saved += 1;
      continue;
    }
    group.cancels += 1;
    const reason = String(row.reason || "");
    group.reasons.set(reason, (group.reasons.get(reason) || 0) + 1);
  }
  const total = [...groups.values()].reduce((sum, group) => sum + group.cancels, 0);
  return {
    total,
    categories: keys.map((key) => {
      const group = /** @type {CategoryGroup} */ (groups.get(key));
      const asked = group.cancels + group.saved;
      return {
        key,
        cancels: group.cancels,
        sharePct: total ? Math.round((group.cancels / total) * 100) : null,
        saved: group.saved,
        saveRatePct: asked ? Math.round((group.saved / asked) * 100) : null,
        topReasons: [...group.reasons.entries()]
          .map(([reason, count]) => ({ reason, count }))
          .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
          .slice(0, 3)
      };
    })
  };
}
