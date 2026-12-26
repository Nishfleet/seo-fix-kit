import { csvCell } from "./table-csv.js";
export const AD_LIMITS = Object.freeze({
  headline: 30,
  description: 90,
  path: 15,
  headlines: 15,
  descriptions: 4,
  groups: 3
});

export const AD_COPY_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    ad_groups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          keywords: { type: "array", items: { type: "string" } },
          headlines: { type: "array", items: { type: "string" } },
          descriptions: { type: "array", items: { type: "string" } },
          path1: { type: "string" },
          path2: { type: "string" }
        },
        required: ["name", "keywords", "headlines", "descriptions", "path1", "path2"],
        additionalProperties: false
      }
    }
  },
  required: ["ad_groups"],
  additionalProperties: false
});

/** @param {unknown} value */
const clean = (value) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** @typedef {{ title?: string, description?: string, h1s?: string[], headings?: { level: string, text: string }[],
 *   leadText?: string, bodyText?: string, ads?: { ctaSample?: string[] } | null }} PageView
 * @typedef {{ url?: string, finalUrl?: string, rendered?: PageView | null, static?: PageView | null }} AdPage
 * @typedef {{ url?: string, pages?: AdPage[],
 *   paidAds?: { keywordPlan?: { bidGaps: { source?: string, keyword: string }[] } | null } | null }} AdReport
 * @typedef {{ name: string, keywords: string[], headlines: string[], descriptions: string[], path1: string,
 *   path2: string }} AdGroup */

/** @param {object} [input]
 * @param {{ landingUrl?: string, keywords?: string[] }} [options] */
export function adCopyFacts(input = {}, { landingUrl = "", keywords = [] } = {}) {
  const report = /** @type {AdReport} @description stored report data */ (input);
  const pages = report.pages || [];
  const wanted = landingUrl ? pages.find((page) => (page.finalUrl || page.url) === landingUrl) : null;
  const page = wanted || pages[0] || /** @type {AdPage} @description a report with no pages */ ({});
  const view = page.rendered || page.static || /** @type {PageView} @description an unread page */ ({});
  const plan = report.paidAds?.keywordPlan || { bidGaps: [], alreadyWinning: [] };
  const chosen = keywords.length
    ? keywords
    : plan.bidGaps.filter((gap) => gap.source === "keyword-planner").map((gap) => gap.keyword);
  return {
    url: landingUrl || page.finalUrl || page.url || report.url || "",
    title: clean(view.title).slice(0, 200),
    description: clean(view.description).slice(0, 400),
    h1: (view.h1s || []).map(clean).slice(0, 2),
    headings: (view.headings || [])
      .filter((heading) => heading.level === "h2")
      .map((heading) => clean(heading.text))
      .slice(0, 10),
    text: clean(view.leadText || view.bodyText || "").slice(0, 2500),
    calls: (view.ads?.ctaSample || []).map(clean),
    keywords: [...new Set(chosen.map((keyword) => clean(keyword).toLowerCase()).filter(Boolean))].slice(0, 30)
  };
}

/** @param {object} facts from adCopyFacts */
export function adCopyPrompt(facts) {
  return [
    "Write Google responsive search ads for the landing page below.",
    `Group the keywords into at most ${AD_LIMITS.groups} tightly themed ad groups. For each, write ${AD_LIMITS.headlines} distinct headlines of at most ${AD_LIMITS.headline} characters and ${AD_LIMITS.descriptions} descriptions of at most ${AD_LIMITS.description} characters, plus two display path parts of at most ${AD_LIMITS.path} characters with no spaces.`,
    "Put the ad group's main keyword in at least three headlines. Mix benefits, proof, offer and a call to action.",
    "Only state facts the page supports: no invented prices, discounts, guarantees, awards, ratings or numbers. No exclamation marks in headlines, no ALL CAPS words, no phone numbers.",
    "Write in the page's language. Each Chinese, Japanese or Korean character counts as two characters toward every limit.",
    "",
    JSON.stringify(facts)
  ].join("\n");
}

const DOUBLE_WIDTH =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;

/** @param {string} text @returns {number} */
export const adWidth = (text) => [...text].reduce((sum, char) => sum + (DOUBLE_WIDTH.test(char) ? 2 : char.length), 0);

/** @param {string} text @param {number} max */
export const clipAd = (text, max) => {
  let out = "";
  for (const char of text) {
    if (adWidth(out + char) > max) break;
    out += char;
  }
  return out;
};

/** @param {number} max */
const fits = (max) => (/** @type {string} */ text) => text.length >= 2 && adWidth(text) <= max;

/** @param {unknown} payload the model's answer
 * @returns {AdGroup[]} */
export function validAdGroups(payload) {
  const answer = /** @type {{ ad_groups?: unknown } | null | undefined} @description checked below */ (payload);
  const groups = /** @type {(Partial<Record<keyof AdGroup, unknown>> | null)[]} @description each field is checked */ (
    Array.isArray(answer?.ad_groups) ? answer.ad_groups : []
  );
  return groups
    .slice(0, AD_LIMITS.groups)
    .map((group) => {
      const unique = (/** @type {unknown} */ items, /** @type {number} */ max, /** @type {number} */ count) => {
        const seen = new Set();
        /** @type {string[]} */
        const out = [];
        for (const item of Array.isArray(items) ? items : []) {
          const text = clean(item);
          const key = text.toLowerCase();
          if (!fits(max)(text) || seen.has(key) || /!/.test(max === AD_LIMITS.headline ? text : "")) continue;
          seen.add(key);
          out.push(text);
          if (out.length === count) break;
        }
        return out;
      };
      const path = (/** @type {unknown} */ value) => clipAd(clean(value).replace(/\s+/g, "-"), AD_LIMITS.path);
      return {
        name: clean(group?.name).slice(0, 80) || "Ad group",
        keywords: unique(group?.keywords, 80, 20),
        headlines: unique(group?.headlines, AD_LIMITS.headline, AD_LIMITS.headlines),
        descriptions: unique(group?.descriptions, AD_LIMITS.description, AD_LIMITS.descriptions),
        path1: path(group?.path1),
        path2: path(group?.path2)
      };
    })
    .filter((group) => group.headlines.length >= 3 && group.descriptions.length >= 2);
}

export const AI_GENERATED_LABEL = "AI-generated - review before publishing";

/** @param {AdGroup[]} [groups]
 * @param {string} [finalUrl] */
export function adGroupsCsv(groups = [], finalUrl = "") {
  const header = [
    "Campaign",
    "Ad group",
    "Ad type",
    "Final URL",
    ...Array.from({ length: AD_LIMITS.headlines }, (_, index) => `Headline ${index + 1}`),
    ...Array.from({ length: AD_LIMITS.descriptions }, (_, index) => `Description ${index + 1}`),
    "Path 1",
    "Path 2",
    "Labels"
  ];
  const rows = groups.map((group) => [
    "",
    group.name,
    "Responsive search ad",
    finalUrl,
    ...Array.from({ length: AD_LIMITS.headlines }, (_, index) => group.headlines[index] || ""),
    ...Array.from({ length: AD_LIMITS.descriptions }, (_, index) => group.descriptions[index] || ""),
    group.path1,
    group.path2,
    AI_GENERATED_LABEL
  ]);
  return `${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}
