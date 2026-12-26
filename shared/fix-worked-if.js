import { isAltKey } from "./fix-apply/ops.js";

const INDEXING_KEYS = new Set(["robots", "canonical", "redirect", "robotsTxt", "crawlCleanup", "indexNowKey"]);
const SNIPPET_KEYS = new Set(["title", "description", "og:title", "og:description", "og:image", "jsonLd"]);
const CHANGE = 0.1;
const MIN_IMPRESSIONS = 100;
const MIN_CLICKS = 20;
const EARLY_DAYS = 21;

/** @description The one result each kind of fix should move, written before the fix goes live so the 28 days after
 * are judged against a stated test, not read after the fact. Indexing fixes are judged on impressions, title and
 * snippet fixes on click rate, everything else on clicks.
 * @param {string[]} keys the changed fields of one applied fix
 * @returns {{ metric: "impressions" | "ctr" | "clicks", text: string }}
 */
export function workedIfFor(keys = []) {
  if (keys.some((key) => INDEXING_KEYS.has(key)))
    return {
      metric: "impressions",
      text: "Worked if these pages are shown in Google more often in the 28 days after than in the 28 days before."
    };
  if (keys.some((key) => SNIPPET_KEYS.has(key)))
    return {
      metric: "ctr",
      text: "Worked if a bigger share of the people who see these pages in Google click them."
    };
  if (keys.some((key) => isAltKey(key)))
    return { metric: "impressions", text: "Worked if these pages are shown in Google, images included, more often." };
  return { metric: "clicks", text: "Worked if these pages get more clicks from Google." };
}

/** @typedef {{ clicks: number, impressions: number }} Totals */

const rate = (/** @type {Totals} */ totals) => (totals.impressions ? totals.clicks / totals.impressions : 0);

/** @param {{ metric: string }} test @param {{ status: string, daysAfter?: unknown, before?: Totals | null, after?: Totals | null }} row
 * @returns {"met" | "not_met" | "early_met" | "early_not_met" | "too_little_data" | "waiting"} */
export function workedIfResult(test, row) {
  const result = judged(test, row);
  if ((result === "met" || result === "not_met") && Number(row.daysAfter) < EARLY_DAYS) return `early_${result}`;
  return result;
}

/** @param {{ metric: string }} test @param {{ status: string, daysAfter?: unknown, before?: Totals | null, after?: Totals | null }} row */
function judged(test, row) {
  if (row.status !== "measured" || !row.before || !row.after) return "waiting";
  const { before, after } = row;
  if (test.metric === "clicks") {
    if (before.clicks + after.clicks < MIN_CLICKS) return "too_little_data";
    return after.clicks >= before.clicks * (1 + CHANGE) ? "met" : "not_met";
  }
  if (before.impressions + after.impressions < MIN_IMPRESSIONS) return "too_little_data";
  if (test.metric === "impressions") return after.impressions >= before.impressions * (1 + CHANGE) ? "met" : "not_met";
  if (!before.impressions || !after.impressions) return "too_little_data";
  return rate(after) >= rate(before) * (1 + CHANGE) ? "met" : "not_met";
}
