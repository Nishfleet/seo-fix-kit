import REGISTRY from "./rule-ids.json" with { type: "json" };
import { issuePatternKey, scoreFindingKey } from "./fix-patterns.js";

/** @description Version of the rule set: it goes up by one whenever `node server/check-catalogue.js` mints ids for
 * new checks, and every report is stamped with it, so a delta can tell a new check from a regression. Reports
 * from before rule ids existed count as version 1, the first registry. */
export const RULES_VERSION = REGISTRY.version;

/** @typedef {{ id: string, title: string, since: number, aliases?: string[] }} RuleEntry */

const escape = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lower = (/** @type {unknown} */ text) => String(text || "").toLowerCase();

/** @description What a page-specific title says without its page: "Slow rendered load on /a", "Missing H1: /b". */
const SUFFIXES = [/\s+(?:on|for|at|in)\s+\S.*$/i, /:\s+\S.*$/];
const CACHE_LIMIT = 5000;

/** @description A lookup over one registry: exact titles (and the retired titles each rule keeps as aliases) first,
 * then titles with a "…" placeholder, longest fixed text first so the most specific template wins.
 * @param {{ rules: RuleEntry[] }} registry */
export function ruleIndex(registry) {
  const byId = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const exact = new Map();
  /** @type {{ id: string, fixed: number, pattern: RegExp }[]} */
  const templates = [];
  for (const rule of registry.rules)
    for (const title of [rule.title, ...(rule.aliases || [])]) {
      if (!title.includes("…")) {
        if (!exact.has(lower(title))) exact.set(lower(title), rule.id);
        continue;
      }
      templates.push({
        id: rule.id,
        fixed: title.replace(/…/g, "").length,
        pattern: new RegExp(`^${escape(title).replace(/…/g, ".+?")}$`, "i")
      });
    }
  templates.sort((a, b) => b.fixed - a.fixed);
  const cache = new Map();
  /** @param {string} title */
  const lookup = (title) => {
    const key = issuePatternKey(title);
    const candidates = [key, ...SUFFIXES.map((suffix) => key.replace(suffix, "")).filter((text) => text !== key)];
    for (const text of candidates) if (exact.has(lower(text))) return exact.get(lower(text));
    for (const text of candidates) {
      const template = templates.find((item) => item.pattern.test(text));
      if (template) return template.id;
    }
    return "";
  };
  /** @param {{ ruleId?: unknown, title?: unknown } | string | null | undefined} finding @returns {string} */
  const ruleIdFor = (finding) => {
    const stamped = typeof finding === "object" && finding ? String(finding.ruleId || "") : "";
    if (stamped && byId.has(stamped)) return stamped;
    const title = String((typeof finding === "string" ? finding : finding?.title) || "");
    if (!title) return "";
    if (cache.has(title)) return cache.get(title);
    const id = lookup(title);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(title, id);
    return id;
  };
  return { ruleIdFor, since: (/** @type {string} */ id) => byId.get(id)?.since || 1, ids: [...byId.keys()] };
}

const INDEX = ruleIndex(REGISTRY);

/** @description The registered rule a finding comes from. A finding stamped by the engine keeps its stamp; older
 * findings are matched by title, against current titles and the retired titles each rule keeps, so a reworded
 * check still matches the reports written before the change. "" when no registered check matches.
 * @param {{ ruleId?: unknown, title?: unknown } | string | null | undefined} finding
 * @returns {string} */
export const ruleIdFor = INDEX.ruleIdFor;

/** @description The identity of a problem across reports, ignore rules and score groups: the rule id, or for a
 * finding no registered check matches, its title without the page (what every key used before rule ids).
 * @param {{ ruleId?: unknown, title?: unknown } | string | null | undefined} finding
 * @returns {string} */
export function ruleKey(finding) {
  const id = ruleIdFor(finding);
  if (id) return id;
  const title = typeof finding === "string" ? finding : finding?.title;
  return `title:${lower(issuePatternKey(String(title || "")))}`;
}

/** @description The rule set version a rule first shipped in. @param {string} id @returns {number} */
export const ruleSince = (id) => INDEX.since(id);

/** @description The rule set a report was made with: reports from before rule ids existed are version 1.
 * @param {{ rulesVersion?: unknown } | null | undefined} report @returns {number} */
export const reportRulesVersion = (report) => Number(report?.rulesVersion) || 1;

/** @description Stamps each finding with its rule id, so the id travels with the report and a reworded title
 * can't break its history. Returns the same array. @template {{ ruleId?: string, title?: unknown }} T
 * @param {T[]} findings @returns {T[]} */
export function stampRuleIds(findings = []) {
  for (const finding of findings) {
    if (!finding || typeof finding !== "object") continue;
    const id = ruleIdFor(finding);
    if (id) finding.ruleId = id;
  }
  return findings;
}

export const RULE_IDS = INDEX.ids;

/** @description The score group of a finding or a plan item, resolving its rule from the title when it carries no
 * stamp: what server code uses to match plan items to the findings they fix. Same groups as scoreFindingKey on
 * stamped findings. @param {{ ruleId?: unknown, title?: unknown }} item @returns {string} */
export const scoreKey = (item) => scoreFindingKey({ ruleId: ruleIdFor(item), title: item?.title });
