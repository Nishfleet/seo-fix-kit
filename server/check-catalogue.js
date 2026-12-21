import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { issueCategory } from "../shared/issue-list.js";
import { issueSlugFor } from "../shared/issue-match.js";
import { createRequire } from "node:module";
import { AXE_COVERED_ELSEWHERE, AXE_TAGS, wcagLevel } from "../shared/axe-rules.js";
import { ACCESSIBILITY_CHECK_LIST } from "../shared/site-audit-rules.js";

const SHARED = new URL("../shared/", import.meta.url);
export const CHECK_CATALOGUE_FILE = fileURLToPath(new URL("check-catalogue.json", SHARED));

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

const RANK = { critical: 0, warning: 1, notice: 2 };

export async function scanChecks() {
  const byTitle = new Map();
  const files = (await readdir(SHARED)).filter((name) => name.endsWith(".js") && !SKIP_FILES.has(name)).sort();
  for (const file of files) {
    const source = await readFile(new URL(file, SHARED), "utf8");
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const checks = await scanChecks();
  await writeFile(CHECK_CATALOGUE_FILE, `${JSON.stringify(checks, null, 2)}\n`);
  console.log(`Wrote ${checks.length} checks to shared/check-catalogue.json`);
}
