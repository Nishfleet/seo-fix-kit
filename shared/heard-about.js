import { mrrAt, planAt } from "./revenue-metrics.js";

export const HEARD_ABOUT_SOURCES = [
  ["google", "Google"],
  ["ai_assistant", "ChatGPT, Claude, Perplexity or another AI assistant"],
  ["friend", "A friend or colleague"],
  ["social", "X, LinkedIn, Reddit or YouTube"],
  ["agency", "An agency"],
  ["other", "Other"]
];

export const HEARD_ABOUT_SKIPPED = "skipped";
export const HEARD_ABOUT_PLACES = ["signup", "checkout"];
export const HEARD_ABOUT_OTHER_MAX = 120;

const KEYS = new Set(HEARD_ABOUT_SOURCES.map(([key]) => key));
const PLANS = ["free", "proof_monitoring", "agency_workspace"];
const TOP_TAGS = 3;

export function linkTag({ utmSource = "", utmCampaign = "" } = {}) {
  const source = String(utmSource || "")
    .trim()
    .toLowerCase();
  const campaign = String(utmCampaign || "")
    .trim()
    .toLowerCase();
  if (source && campaign) return `${source} / ${campaign}`;
  return source || (campaign ? `(no source) / ${campaign}` : "");
}

/** @param {Map<string, number>} counts */
function topTags(counts) {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TOP_TAGS)
    .map(([tag, count]) => ({ tag, count }));
}

/** @param {string} key */
export function heardAboutLabel(key) {
  if (key === HEARD_ABOUT_SKIPPED) return "Skipped";
  return HEARD_ABOUT_SOURCES.find(([value]) => value === key)?.[1] || key;
}

/** @param {{ source?: unknown, other?: unknown, on?: unknown }} [input] */
export function cleanHeardAbout(input = {}) {
  const source = String(input?.source || "").trim();
  if (source !== HEARD_ABOUT_SKIPPED && !KEYS.has(source)) return null;
  const other =
    source === "other"
      ? String(input?.other || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, HEARD_ABOUT_OTHER_MAX)
      : "";
  const on = HEARD_ABOUT_PLACES.includes(
    /** @type {string} @description anything else is not in the list */ (input?.on)
  )
    ? /** @type {string} @description found in the list above */ (input.on)
    : "signup";
  return { source, other, on };
}

/** @param {{
 *   answers?: { source: string, owner: string, other?: string | null, utmSource?: string, utmCampaign?: string }[],
 *   timeline?: import("./revenue-metrics.js").Timeline | null,
 *   now: number
 * }} input */
export function heardAboutByPlan({ answers = [], timeline, now }) {
  const rows = new Map(
    [...HEARD_ABOUT_SOURCES.map(([key]) => key), HEARD_ABOUT_SKIPPED].map((key) => [
      key,
      {
        key,
        label: heardAboutLabel(key),
        total: 0,
        paying: 0,
        plans: /** @type {Record<string, number>} */ (Object.fromEntries(PLANS.map((p) => [p, 0]))),
        others: /** @type {string[]} */ ([]),
        tagged: 0,
        tagCounts: /** @type {Map<string, number>} */ (new Map())
      }
    ])
  );
  for (const answer of answers) {
    const row = rows.get(answer.source);
    if (!row) continue;
    const entry = timeline?.get(answer.owner);
    const plan = planAt(entry, now + 1);
    row.total += 1;
    row.plans[plan] = (row.plans[plan] || 0) + 1;
    if (mrrAt(entry, now + 1) > 0) row.paying += 1;
    if (answer.other && row.others.length < 5) row.others.push(answer.other);
    const tag = linkTag(answer);
    if (tag) {
      row.tagged += 1;
      row.tagCounts.set(tag, (row.tagCounts.get(tag) || 0) + 1);
    }
  }
  const list = [...rows.values()];
  const answered = list.filter((row) => row.key !== HEARD_ABOUT_SKIPPED).reduce((sum, row) => sum + row.total, 0);
  return {
    plans: PLANS,
    answered,
    skipped: /** @type {{ total: number }} @description the skipped row is always in the map */ (
      rows.get(HEARD_ABOUT_SKIPPED)
    ).total,
    rows: list
      .filter((row) => row.key !== HEARD_ABOUT_SKIPPED)
      .map(({ tagCounts, ...row }) => ({
        ...row,
        tags: topTags(tagCounts),
        sharePct: answered ? Math.round((row.total / answered) * 1000) / 10 : null
      }))
      .sort((a, b) => b.total - a.total)
  };
}
