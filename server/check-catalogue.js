import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { issueCategory } from "../shared/issue-list.js";
import { issueSlugFor } from "../shared/issue-match.js";
import { createRequire } from "node:module";
import { AXE_COVERED_ELSEWHERE, AXE_TAGS, wcagLevel } from "../shared/axe-rules.js";
import { ACCESSIBILITY_CHECK_LIST } from "../shared/site-audit-rules.js";

const SHARED = new URL("../shared/", import.meta.url);
export const CHECK_CATALOGUE_FILE = fileURLToPath(new URL("check-catalogue.json", SHARED));
export const RULE_IDS_FILE = fileURLToPath(new URL("rule-ids.json", SHARED));

const SKIP_FILES = new Set([
  "large-crawl-issues.js",
  "check-catalogue.js",
  "axe-rules.js",
  "etsy-audit.js",
  "amazon-listings.js",
  "social-leads.js"
]);

export function axeChecks() {
  const axe = createRequire(import.meta.url)("axe-core");
  return axe
    .getRules(AXE_TAGS)
    .filter((rule) => !AXE_COVERED_ELSEWHERE.has(rule.ruleId) && !rule.tags.includes("experimental"))
    .map((rule) => ({
      title: `Accessibility: ${rule.help.replace(/\.$/, "")}`,
      severity: wcagLevel(rule.tags) ? "warning" : "notice",
      area: "accessibility",
      source: "axe-core",
      issue: ""
    }));
}

const FILE_AREAS = {
  "ai-answer-readiness.js": "ai",
  "agent-readiness.js": "ai",
  "agent-tool-quality.js": "ai",
  "agent-jobs.js": "ai",
  "geo-readiness.js": "ai",
  "entity-rules.js": "ai",
  "vertical-rules.js": "industry",
  "store-markup.js": "stores",
  "platform-seo-audit.js": "stores",
  "local-seo-audit.js": "local",
  "local-seo-pack.js": "local",
  "local-depth.js": "local",
  "profile-actions.js": "local",
  "google-listing-rules.js": "local",
  "security-audit.js": "security",
  "js-secrets.js": "security",
  "consent-audit.js": "privacy",
  "personal-data.js": "security",
  "speed-rules.js": "speed",
  "resource-waterfall.js": "speed",
  "sitemap-rules.js": "indexing",
  "user-pages.js": "indexing",
  "coverage-rules.js": "indexing",
  "crawl-intelligence.js": "indexing",
  "rendered-crawl-scale.js": "indexing",
  "log-file-analysis.js": "indexing",
  "parity-rules.js": "indexing",
  "quality-audit.js": "quality",
  "content-refresh.js": "quality",
  "writing-rules.js": "quality",
  "keyword-rank-audit.js": "search",
  "search-opportunities.js": "search",
  "backlink-audit.js": "links",
  "nav-rules.js": "links",
  "paid-ads.js": "ads",
  "openai-ads-audit.js": "ads"
};

const CATEGORY_AREAS = {
  content: "content",
  quality: "quality",
  ai: "ai",
  links: "links",
  indexing: "indexing",
  structured: "structured",
  speed: "speed",
  images: "images",
  security: "security",
  privacy: "privacy",
  mobile: "accessibility",
  other: "content"
};

const SEVERITIES = "(critical|warning|notice)";
const TEXT = (group) => `(["'\`])((?:(?!\\${group}).){3,200}?)\\${group}`;
const PATTERNS = [
  {
    regex: new RegExp(`\\b\\w+\\(\\s*(?:["'\`]issue["'\`],\\s*)?["'\`]${SEVERITIES}["'\`],\\s*${TEXT(2)}`, "gs"),
    severity: 1,
    title: 3
  },
  {
    regex: new RegExp(
      `severity:\\s*["'\`]${SEVERITIES}["'\`],\\s*(?:[a-zA-Z]+:[^\\n]*\\n\\s*){0,3}?title:\\s*${TEXT(2)}`,
      "g"
    ),
    severity: 1,
    title: 3
  },
  {
    regex: new RegExp(
      `title:\\s*${TEXT(1)},\\s*(?:[a-zA-Z]+:[^\\n]*\\n\\s*){0,3}?severity:\\s*["'\`]${SEVERITIES}["'\`]`,
      "g"
    ),
    severity: 3,
    title: 2
  }
];

export function checkTitle(raw = "") {
  return raw
    .replace(/\\(.)/g, "$1")
    .replace(/\s+(?:on|for|at|in)\s+\$\{[^}]*\}$/, "")
    .replace(/:\s*\$\{[^}]*\}$/, "")
    .replace(/\$\{[^}]*\}/g, "…")
    .replace(/\s+/g, " ")
    .trim();
}

const COUNTED_NAME =
  /\$\{(\w+)\.length === 1 \? "([^"]*)" : `[^`]*`\}(?:([^`]*?)\$\{\1\.length === 1 \? "([^"]*)" : "[^"]*"\})?/g;

const FOR_COUNT = /\$\{forCount\([^"`{}]*, "[^"]*", "([^"]*)"\)\}/g;

/** @description A title worded with `forCount` is published in its wording for many. @param {string} source */
const pluralWords = (source) => source.replace(FOR_COUNT, "$1");

/** @description A title that counts what it found is published in its wording for one. @param {string} source */
const singularCounts = (source) => source.replace(COUNTED_NAME, "$2$3$4");

const RANK = { critical: 0, warning: 1, notice: 2 };

export async function scanChecks() {
  const byTitle = new Map();
  const audit = (await readdir(new URL("audit/", SHARED), { recursive: true })).map((name) => `audit/${name}`);
  const files = [...(await readdir(SHARED)), ...audit]
    .filter((name) => name.endsWith(".js") && !name.endsWith(".browser.js") && !SKIP_FILES.has(name))
    .sort();
  for (const file of files) {
    const source = pluralWords(singularCounts(await readFile(new URL(file, SHARED), "utf8")));
    for (const { regex, severity, title } of PATTERNS) {
      for (const match of source.matchAll(regex)) {
        const name = checkTitle(match[title]);
        if (name.length < 4 || name.startsWith("…")) continue;
        const key = name.toLowerCase();
        const existing = byTitle.get(key);
        if (existing && RANK[existing.severity] <= RANK[match[severity]]) continue;
        const area = FILE_AREAS[file] || CATEGORY_AREAS[issueCategory({ title: name })] || "content";
        byTitle.set(key, {
          title: name,
          severity: match[severity],
          area,
          source: file,
          issue: issueSlugFor(name) || ""
        });
      }
    }
  }
  for (const check of axeChecks())
    if (!byTitle.has(check.title.toLowerCase())) byTitle.set(check.title.toLowerCase(), check);
  for (const check of ACCESSIBILITY_CHECK_LIST) {
    const title = `${check.noun[0].toUpperCase()}${check.noun.slice(1)} (WCAG ${check.criterion})`;
    byTitle.set(title.toLowerCase(), {
      title,
      severity: check.serious ? "warning" : "notice",
      area: "accessibility",
      source: "site-audit-rules.js",
      issue: ""
    });
  }
  return [...byTitle.values()].sort(
    (a, b) => a.area.localeCompare(b.area) || RANK[a.severity] - RANK[b.severity] || a.title.localeCompare(b.title)
  );
}

/** @description A rule id from a check's title when it is first registered: lower-case words joined by "-". The id is
 * never derived again, so rewording the check keeps it. @param {string} title @param {Set<string>} taken */
export function mintRuleId(title, taken) {
  const base =
    title
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/…/g, " ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64)
      .replace(/-+$/, "") || "check";
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** @description Brings the rule registry in line with the catalogue. Every check keeps its id; a check that is new
 * gets one, stamped with the next rules version; a check the code no longer raises moves to `retired`, where its id
 * stays reserved. To reword a check without losing its history, pass `renames` (old title to new title): the id
 * moves to the new title and the old one is kept as an alias, which old reports still match. A rule marked
 * `manual` is a check the catalogue scan can't see (its title is built at run time); it is kept as written.
 * @param {{ title: string }[]} checks
 * @param {{ version: number, rules: { id: string, title: string, since: number, aliases?: string[], manual?: boolean }[], retired?: { id: string, title: string }[] }} registry
 * @param {[string, string][]} [renames]
 */
export function syncRuleIds(checks, registry, renames = []) {
  const key = (title) => String(title).toLowerCase();
  const rules = registry.rules.map((rule) => ({ ...rule, aliases: [...(rule.aliases || [])] }));
  const retired = [...(registry.retired || [])];
  for (const [from, to] of renames) {
    const rule = rules.find((item) => key(item.title) === key(from));
    if (!rule) throw new Error(`No registered check is titled "${from}"`);
    if (!rule.aliases.some((alias) => key(alias) === key(from))) rule.aliases.push(rule.title);
    rule.title = to;
  }
  const wanted = new Map(checks.map((check) => [key(check.title), check.title]));
  const stays = (rule) => rule.manual || wanted.has(key(rule.title));
  const kept = rules.filter(stays);
  for (const rule of rules)
    if (!stays(rule) && !retired.some((item) => item.id === rule.id)) retired.push({ id: rule.id, title: rule.title });
  const known = new Set(kept.map((rule) => key(rule.title)));
  const taken = new Set([...rules.map((rule) => rule.id), ...retired.map((rule) => rule.id)]);
  const first = !registry.rules.length;
  const fresh = [...wanted].filter(([title]) => !known.has(title));
  const version = first ? 1 : registry.version + (fresh.length ? 1 : 0);
  const added = fresh.map(([, title]) => ({ id: mintRuleId(title, taken), title, since: version }));
  return {
    version,
    rules: [...kept, ...added]
      .map(({ aliases, ...rule }) => (aliases?.length ? { ...rule, aliases } : rule))
      .sort((a, b) => a.id.localeCompare(b.id)),
    retired: retired.sort((a, b) => a.id.localeCompare(b.id))
  };
}

/** @description `--rename "Old title" "New title"` pairs from the command line. @param {string[]} args */
function renamesFrom(args) {
  const pairs = [];
  for (let at = args.indexOf("--rename"); at !== -1; at = args.indexOf("--rename", at + 3))
    pairs.push(/** @type {[string, string]} */ ([args[at + 1], args[at + 2]]));
  return pairs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const checks = await scanChecks();
  await writeFile(CHECK_CATALOGUE_FILE, `${JSON.stringify(checks, null, 2)}\n`);
  console.log(`Wrote ${checks.length} checks to shared/check-catalogue.json`);
  const registry = await readFile(RULE_IDS_FILE, "utf8")
    .then((text) => JSON.parse(text))
    .catch(() => ({ version: 0, rules: [], retired: [] }));
  const synced = syncRuleIds(checks, registry, renamesFrom(process.argv.slice(2)));
  await writeFile(RULE_IDS_FILE, `${JSON.stringify(synced, null, 2)}\n`);
  console.log(`Wrote ${synced.rules.length} rule ids (rules version ${synced.version}) to shared/rule-ids.json`);
}
