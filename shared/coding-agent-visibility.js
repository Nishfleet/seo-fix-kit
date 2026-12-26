import { wilsonRange } from "./rate-range.js";
import { cleanText } from "./text.js";

/** @typedef {{ manager: string, name: string }} PackageRef */

export const CODING_AGENT_LIMITS = Object.freeze({
  prompts: 5,
  promptLength: 300,
  items: 20,
  pages: 3,
  packages: 4,
  topPackages: 10
});

export const CODING_AGENT_MODES = Object.freeze(["auto", "on", "off"]);

/** @type {readonly string[]} engines that answer as a model; Brave is a search index and Google AI Mode a search page,
 *   so neither is a coding agent */
export const CODING_AGENT_ENGINES = Object.freeze(["anthropic", "openai", "gemini", "xai", "meta", "perplexity"]);

export const CODING_AGENT_SYSTEM =
  "You are an AI coding agent working inside a developer's repository. When the developer asks you to add a feature or choose a library, pick the specific package, SDK or hosted service you would actually use, show the install command and the code you would write, and say in one line why you chose it.";

const MANAGERS = [
  {
    manager: "npm",
    pattern: String.raw`(?:npm\s+(?:i|install|add)|pnpm\s+(?:add|i|install)|yarn\s+add|bun\s+(?:add|i|install))`
  },
  {
    manager: "pypi",
    pattern: String.raw`(?:pip3?\s+install|python3?\s+-m\s+pip\s+install|uv\s+(?:add|pip\s+install)|poetry\s+add|pipx\s+install)`
  },
  { manager: "go", pattern: String.raw`go\s+(?:get|install)` },
  { manager: "cargo", pattern: String.raw`cargo\s+(?:add|install)` },
  { manager: "gem", pattern: String.raw`(?:gem\s+install|bundle\s+add)` },
  { manager: "composer", pattern: String.raw`composer\s+require` },
  { manager: "nuget", pattern: String.raw`dotnet\s+add\s+package` }
];
const INSTALL_LINE = new RegExp(
  `(?:^|[\\s\`$>(])(${MANAGERS.map((item) => item.pattern).join("|")})\\s+([^\\n\`;&|]{1,200})`,
  "gi"
);
const MANAGER_OF = MANAGERS.map((item) => ({ manager: item.manager, test: new RegExp(`^${item.pattern}$`, "i") }));
const PACKAGE_TOKEN = /^(?:@[\w.-]+\/)?[\w.-]+(?:\/[\w.-]+)*$/;
const NOT_PACKAGES = new Set(["install", "add", "i"]);
const PROSE = new Set([
  "and",
  "or",
  "then",
  "to",
  "in",
  "the",
  "with",
  "for",
  "first",
  "if",
  "it",
  "this",
  "your",
  "you"
]);

/** @param {string} token
 * @param {string} manager
 * @returns {string} the package name without a version or extras, like "stripe" from "stripe@^14" or "requests" from
 *   "requests[socks]>=2" */
function packageName(token, manager) {
  let name = String(token || "")
    .trim()
    .replace(/^["']|["']$/g, "");
  if (manager === "npm") name = name.replace(/(?!^)@.*$/, "");
  else if (manager === "go") name = name.replace(/@.*$/, "");
  else name = name.replace(/\[.*$/, "").replace(/(?:==|>=|<=|~=|!=|>|<|@|:).*$/, "");
  return name;
}

/** @param {string} text an answer or a page's text
 * @returns {PackageRef[]} every package an install command in the text adds, in order, without repeats */
export function installCommands(text) {
  const found = [];
  const seen = new Set();
  for (const match of String(text || "").matchAll(INSTALL_LINE)) {
    const command = match[1].replace(/\s+/g, " ");
    const manager = MANAGER_OF.find((item) => item.test.test(command))?.manager || "";
    for (const token of match[2].trim().split(/\s+/)) {
      if (!token || token.startsWith("-") || NOT_PACKAGES.has(token)) continue;
      if (PROSE.has(token.toLowerCase())) break;
      if (/^(?:\.|https?:|git\+)/.test(token)) continue;
      const name = packageName(token, manager);
      if (!name || !PACKAGE_TOKEN.test(name) || name.length > 120) break;
      const key = `${manager}:${name.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        found.push({ manager, name });
      }
    }
  }
  return found;
}

const IMPORTS = [
  { manager: "npm", pattern: /\bfrom\s+["']((?:@[\w.-]+\/)?[\w.-]+)[^"']*["']/g },
  { manager: "npm", pattern: /\brequire\(\s*["']((?:@[\w.-]+\/)?[\w.-]+)[^"']*["']\s*\)/g },
  { manager: "npm", pattern: /\bimport\s+["']((?:@[\w.-]+\/)?[\w.-]+)[^"']*["']/g },
  { manager: "pypi", pattern: /^\s*from\s+([A-Za-z_][\w]*)(?:\.[\w.]+)?\s+import\b/gm },
  { manager: "pypi", pattern: /^\s*import\s+([A-Za-z_][\w]*)\s*$/gm }
];
const BUILT_INS = new Set([
  "react",
  "next",
  "fs",
  "path",
  "os",
  "sys",
  "json",
  "re",
  "typing",
  "node",
  "http",
  "crypto"
]);

/** @param {string} text an answer
 * @returns {PackageRef[]} packages the answer's code imports, leaving out relative paths and built-ins */
export function importedPackages(text) {
  const found = [];
  const seen = new Set();
  for (const { manager, pattern } of IMPORTS) {
    for (const match of String(text || "").matchAll(pattern)) {
      const name = match[1];
      if (!name || name.startsWith(".") || name.startsWith("node:") || BUILT_INS.has(name.toLowerCase())) continue;
      const key = `${manager}:${name.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ manager, name });
    }
  }
  return found;
}

/** @param {string} value */
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** @param {unknown} value */
const slug = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

/** @param {unknown} host */
function hostLabel(host) {
  const parts = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "")
    .split(".")
    .filter(Boolean);
  return parts.length >= 2 ? parts.at(-2) : parts[0] || "";
}

/** @param {{ name?: string, aliases?: string[], host?: string, packages?: string[] }} entity a brand or a rival
 * @returns {{ name: string, patterns: RegExp[], slugs: string[], packages: Set<string> }} how to spot it in an answer:
 *   its names as whole words, the slugs that mark its packages (like "stripe" in "@stripe/stripe-js"), and any package
 *   names it publishes */
function entityMatcher(entity = {}) {
  const names = [entity.name, ...(entity.aliases || []), entity.host]
    .map((name) => String(name || "").trim())
    .filter((name) => name.length >= 2);
  const slugs = [...new Set([entity.name, ...(entity.aliases || []), hostLabel(entity.host)].map(slug))].filter(
    (item) => item.length >= 3
  );
  return {
    name: String(entity.name || entity.host || "").trim(),
    patterns: [...new Set(names)].map(
      (name) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(name).replace(/\s+/g, "[\\s-]?")}(?![\\p{L}\\p{N}])`, "iu")
    ),
    slugs,
    packages: new Set((entity.packages || []).map((name) => String(name).toLowerCase()))
  };
}

/** @typedef {ReturnType<typeof entityMatcher>} Matcher */

/** @param {Matcher} matcher
 * @param {PackageRef} pkg */
function ownsPackage(matcher, pkg) {
  const name = pkg.name.toLowerCase();
  if (matcher.packages.has(name)) return true;
  const parts = name.split(/[@/._-]+/).filter(Boolean);
  return matcher.slugs.some((item) => parts.includes(item) || slug(name) === item);
}

/** @param {Matcher} matcher
 * @param {string} text */
function firstMention(matcher, text) {
  let first = -1;
  for (const pattern of matcher.patterns) {
    const found = pattern.exec(text);
    if (found && (first < 0 || found.index < first)) first = found.index;
  }
  return first;
}

/** @param {string} text a coding agent's answer
 * @param {{ name?: string, aliases?: string[], host?: string, packages?: string[] }} brand
 * @param {Array<{ name?: string, aliases?: string[], host?: string }>} rivals
 * @returns {{ pick: string | null, named: string[], installed: string[], packages: PackageRef[] }} what the agent
 *   chose: pick is the brand or rival whose package it installs or imports first, or, when it installs none of
 *   theirs, the one it names first; named and installed list every brand or rival it names or installs. packages is
 *   everything it installs or imports, so the owner sees what won instead. */
export function agentPick(text, brand = {}, rivals = []) {
  const answer = String(text || "");
  const entities = [brand, ...rivals].map(entityMatcher).filter((entity) => entity.name);
  const packages = [...installCommands(answer), ...importedPackages(answer)];
  const unique = [];
  const seen = new Set();
  for (const pkg of packages) {
    const key = `${pkg.manager}:${pkg.name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(pkg);
  }
  /** @type {string[]} */
  const installed = [];
  /** @type {string | null} */
  let pick = null;
  for (const pkg of unique) {
    const owner = entities.find((entity) => ownsPackage(entity, pkg));
    if (!owner) continue;
    pick ??= owner.name;
    if (!installed.includes(owner.name)) installed.push(owner.name);
  }
  const mentions = entities
    .map((entity) => ({ name: entity.name, at: firstMention(entity, answer) }))
    .filter((row) => row.at >= 0 || installed.includes(row.name))
    .sort((a, b) => (a.at < 0 ? Infinity : a.at) - (b.at < 0 ? Infinity : b.at));
  pick ??= mentions[0]?.name || null;
  return {
    pick,
    named: mentions.map((row) => row.name),
    installed,
    packages: unique.slice(0, CODING_AGENT_LIMITS.topPackages)
  };
}

/** @param {number} part
 * @param {number} whole */
const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** @typedef {{ agent: ReturnType<typeof agentPick> }} AskedRow */

/** @param {AskedRow[]} rows
 * @param {string} name */
function rates(rows, name) {
  const answers = rows.length;
  const picked = rows.filter((row) => row.agent.pick === name).length;
  const installed = rows.filter((row) => row.agent.installed.includes(name)).length;
  const named = rows.filter((row) => row.agent.named.includes(name)).length;
  /** @param {number} part */
  const range = (part) => {
    const found = wilsonRange(part, answers);
    return found ? { low: found.low, high: found.high } : null;
  };
  return {
    name,
    answers,
    pickRate: percent(picked, answers),
    pickRange: range(picked),
    installRate: percent(installed, answers),
    installRange: range(installed),
    nameRate: percent(named, answers),
    nameRange: range(named)
  };
}

/** @param {Array<{ provider: string, prompt: string, error?: string | null, coding?: unknown,
 *   agent?: ReturnType<typeof agentPick> | null }>} [samples] a run's coding
 *   agent answers
 * @param {{ brand?: { name?: string, host?: string } | null, competitors?: Array<{ name?: string }> | null,
 *   codingAgent?: { readiness?: unknown } | null }} [plan]
 * @returns how often coding agents pick, install and name the brand and each rival, each with its 95% range,
 *   the brand per engine and per question, the packages agents chose most, and the readiness checklist. Null when the
 *   run asked no coding agent question. */
export function codingAgentSummary(samples = [], plan = {}) {
  const asked = samples.filter((sample) => sample.agent);
  if (!asked.length && !samples.some((sample) => sample.coding)) return null;
  const answered = /** @type {Array<(typeof asked)[number] & AskedRow>} @description asked rows all carry an agent */ (
    asked.filter((sample) => !sample.error)
  );
  const brandName = String(plan.brand?.name || plan.brand?.host || "");
  const rivalNames = /** @type {string[]} @description empty names are filtered out */ (
    (plan.competitors || []).map((entity) => entity.name).filter(Boolean)
  );
  const engines = [...new Set(answered.map((sample) => sample.provider))];
  const prompts = [...new Set(answered.map((sample) => sample.prompt))];
  const packageCounts = new Map();
  for (const sample of answered) {
    for (const pkg of sample.agent.packages || []) {
      const key = `${pkg.manager}:${pkg.name.toLowerCase()}`;
      const row = packageCounts.get(key) || { ...pkg, answers: 0 };
      row.answers += 1;
      packageCounts.set(key, row);
    }
  }
  const brand = rates(answered, brandName);
  return {
    answers: answered.length,
    errors: samples.filter((sample) => sample.coding && sample.error).length,
    brand,
    rivals: rivalNames.map((name) => rates(answered, name)).sort((a, b) => b.pickRate - a.pickRate),
    byEngine: Object.fromEntries(
      engines.map((engine) => [
        engine,
        rates(
          answered.filter((sample) => sample.provider === engine),
          brandName
        )
      ])
    ),
    byPrompt: prompts.map((prompt) => {
      const rows = answered.filter((sample) => sample.prompt === prompt);
      const picks = new Map();
      for (const row of rows) if (row.agent.pick) picks.set(row.agent.pick, (picks.get(row.agent.pick) || 0) + 1);
      const top = [...picks.entries()].sort((a, b) => b[1] - a[1])[0] || null;
      return {
        prompt,
        answers: rows.length,
        picked: rows.filter((row) => row.agent.pick === brandName).length,
        installed: rows.filter((row) => row.agent.installed.includes(brandName)).length,
        topPick: top ? { name: top[0], answers: top[1] } : null
      };
    }),
    topPackages: [...packageCounts.values()]
      .sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name))
      .slice(0, CODING_AGENT_LIMITS.topPackages),
    readiness: plan.codingAgent?.readiness || null
  };
}

/** @param {string} url */
const pathOf = (url) => {
  try {
    return new URL(url).pathname.toLowerCase();
  } catch {
    return "";
  }
};

/** @typedef {string | { href?: string } | null} PageLink */
/** @typedef {string | { text?: string } | null | undefined} PageText */
/** @typedef {{ links?: PageLink[] | null, externalLinks?: PageLink[] | null, title?: PageText, metaDescription?: PageText,
 *   bodySample?: PageText, h1s?: PageText[] | null, schemaTypes?: unknown[] | null }} PageFacts */
/** @typedef {{ isHtml?: boolean, url?: string, finalUrl?: string, static?: PageFacts | null, rendered?: PageFacts | null }} ReportPage */

/** @param {ReportPage} page */
const pageLinks = (page) =>
  [...(page.static?.links || []), ...(page.rendered?.links || []), ...(page.static?.externalLinks || [])]
    .map((link) => (typeof link === "string" ? link : link?.href || ""))
    .filter(Boolean);

const DOC_PATH =
  /\/(?:docs?|documentation|api|reference|sdks?|developers?|quickstart|getting-started|get-started|guides?)(?:\/|$)/i;
const QUICKSTART_PATH =
  /\/(?:quickstart|quick-start|getting-started|get-started|installation|install|setup)(?:\/|$|\.)/i;
const DEV_WORDS =
  /\b(?:SDKs?|API keys?|REST API|GraphQL|webhooks?|CLI|npm|PyPI|developers?|API reference|open source)\b/;
const REGISTRY_LINK =
  /^https?:\/\/(?:www\.)?(?:npmjs\.com\/package\/((?:@[\w.-]+\/)?[\w.-]+)|pypi\.org\/project\/([\w.-]+))/i;

/** @param {{ pages?: Array<ReportPage | null> | null } | null} [report] the site's latest saved audit report
 * @returns {{ devTool: boolean, score: number, signals: string[], packages: PackageRef[], docsUrls: string[],
 *   quickstartUrl: string }} whether the site looks like a developer tool, SaaS API or SDK (so coding agents are a
 *   channel worth tracking), the signals behind that, packages it links to on npm or PyPI, and the docs pages worth
 *   reading for install commands */
export function devToolSignals(report = {}) {
  const pages = /** @type {ReportPage[]} @description missing pages are filtered out */ (
    (report?.pages || []).filter((page) => page && page.isHtml !== false)
  );
  const links = pages.flatMap(pageLinks);
  const packages = [];
  const seen = new Set();
  for (const href of links) {
    const found = REGISTRY_LINK.exec(href);
    if (!found) continue;
    const pkg = found[1] ? { manager: "npm", name: found[1] } : { manager: "pypi", name: found[2] };
    const key = `${pkg.manager}:${pkg.name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    packages.push(pkg);
  }
  const docsUrls = [
    ...new Set(
      [...pages.map((page) => page.finalUrl || page.url || ""), ...links].filter((url) => DOC_PATH.test(pathOf(url)))
    )
  ];
  const quickstartUrl = docsUrls.find((url) => QUICKSTART_PATH.test(pathOf(url))) || "";
  const words = pages
    .slice(0, 40)
    .map((page) =>
      [
        page.static?.title,
        page.rendered?.title,
        page.static?.metaDescription,
        page.static?.bodySample,
        ...(page.static?.h1s || [])
      ]
        .map((part) => (typeof part === "string" ? part : part?.text || ""))
        .join(" ")
    )
    .join(" ");
  const schema = pages.some((page) =>
    [...(page.static?.schemaTypes || []), ...(page.rendered?.schemaTypes || [])].some((type) =>
      /^(?:SoftwareSourceCode|APIReference|WebAPI)$/i.test(String(type))
    )
  );
  const github = links.some((href) => /^https?:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+/i.test(href));
  const signals = [
    packages.length && "links to its package on npm or PyPI",
    docsUrls.length && "has docs, API or SDK pages",
    DEV_WORDS.test(words) && "talks about APIs, SDKs or a CLI",
    github && "links to a GitHub repository",
    schema && "marks up code or an API"
  ].filter(Boolean);
  const score =
    (packages.length ? 3 : 0) +
    (docsUrls.length ? 1 : 0) +
    (DEV_WORDS.test(words) ? 1 : 0) +
    (github ? 1 : 0) +
    (schema ? 2 : 0);
  return {
    devTool: score >= 3,
    score,
    signals: /** @type {string[]} */ (signals),
    packages: packages.slice(0, CODING_AGENT_LIMITS.packages),
    docsUrls: docsUrls.slice(0, 10),
    quickstartUrl
  };
}

/** @typedef {{ llmsTxt?: { ok?: unknown, html?: unknown, url?: string } | null, crawlerAccess?: { agents?: {
 *   markdown?: { served?: unknown, via?: string }, files?: Array<{ key: string, present?: unknown }> } } | null }} ReadinessReport */

/** @param {{ report?: ReadinessReport | null, pages?: Array<{ url: string, text: string, ok: boolean }>, packages?: Array<PackageRef &
 *   { found: boolean }>, mcpRegistry?: { name: string, url: string } | null }} input the saved report, the docs pages
 *   read without JavaScript, registry lookups for the packages the site names, and a matching MCP Registry entry
 * @returns {{ passed: number, total: number, items: Array<{ key: string, label: string, passed: boolean, detail:
 *   string, fix: string }>, packages: string[] }} the things that decide whether a coding agent can find, install and use the product */
export function codingAgentReadiness({ report = {}, pages = [], packages = [], mcpRegistry = null } = {}) {
  const llms =
    report?.llmsTxt || /** @type {NonNullable<ReadinessReport["llmsTxt"]>} @description no llms.txt result */ ({});
  const llmsOk = Boolean(llms.ok) && !llms.html;
  const markdown =
    report?.crawlerAccess?.agents?.markdown ||
    /** @type {{ served?: unknown, via?: string }} @description not probed */ ({});
  const mcpCard = (report?.crawlerAccess?.agents?.files || []).find((file) => file.key === "mcpServerCard");
  const read = pages.filter((page) => page.ok);
  const mcpOnSite = read.some((page) => /\bMCP server\b/i.test(page.text));
  const published = packages.filter((pkg) => pkg.found);
  const quickstart = read.find((page) => installCommands(page.text).length);
  /** @param {PackageRef} pkg */
  const label = (pkg) => `${pkg.name} on ${pkg.manager === "pypi" ? "PyPI" : "npm"}`;
  const items = [
    {
      key: "llmsTxt",
      label: "llms.txt points agents at your docs",
      passed: llmsOk,
      detail: llmsOk
        ? `Found at ${llms.url || "/llms.txt"}.`
        : llms.html
          ? "/llms.txt returns an HTML page."
          : "No /llms.txt.",
      fix: "Publish /llms.txt: a short Markdown index of your quickstart, API reference and SDK pages, one link per line with a one-sentence summary."
    },
    {
      key: "markdownDocs",
      label: "Docs come as Markdown",
      passed: Boolean(markdown.served),
      detail: markdown.served
        ? markdown.via === "alternate"
          ? "Pages link a Markdown copy that returns Markdown."
          : "Pages answer Accept: text/markdown with Markdown."
        : "Asking for text/markdown still returns HTML.",
      fix: "Serve a Markdown version of each docs page when the request asks for text/markdown, or at the same URL ending in .md, so agents read the code samples without the page chrome."
    },
    {
      key: "package",
      label: "Package is on npm or PyPI",
      passed: published.length > 0,
      detail: published.length
        ? `${published.map(label).join(", ")}.`
        : packages.length
          ? `${packages.map(label).join(", ")} ${packages.length === 1 ? "isn't" : "aren't"} published.`
          : "Your site doesn't link to a package on npm or PyPI, and no install command was found on your docs.",
      fix: "Publish an official SDK under your brand's name on npm and PyPI, link it from your docs, and show the one-line install command near the top of the quickstart."
    },
    {
      key: "mcpServer",
      label: "There's an official MCP server",
      passed: Boolean(mcpCard?.present || mcpRegistry || mcpOnSite),
      detail: mcpRegistry
        ? `Listed in the MCP Registry as ${mcpRegistry.name}.`
        : mcpCard?.present
          ? "Your site publishes an MCP server card."
          : mcpOnSite
            ? "Your docs mention an MCP server, but it isn't in the MCP Registry."
            : "No MCP server found in the MCP Registry, your server card or your docs.",
      fix: "Ship an MCP server for your API, publish it to the official MCP Registry, and add /.well-known/mcp/server-card.json so coding agents can call your product directly."
    },
    {
      key: "quickstart",
      label: "Quickstart can be copied and pasted",
      passed: Boolean(quickstart),
      detail: quickstart
        ? `${pathOf(quickstart.url) || quickstart.url} shows an install command without JavaScript.`
        : read.length
          ? "No install command found in your docs' HTML, so an agent reading them gets no command to run."
          : "No quickstart or docs page could be read.",
      fix: "Put a quickstart in the page's HTML (not behind tabs that need JavaScript) with the install command, the environment variables and a complete code sample that runs as pasted."
    }
  ];
  return {
    passed: items.filter((item) => item.passed).length,
    total: items.length,
    items,
    packages: published.map((pkg) => pkg.name)
  };
}

/** @param {{ brand: { name?: string, host?: string }, facts?: string, rivals?: string[] }} input
 * @returns {{ system: string, user: string }} the request asking the judge model for tasks a developer would give a
 *   coding agent where the brand is one of the right answers */
export function codingPromptRequest(
  {
    brand = {},
    facts = "",
    rivals = []
  } = /** @type {{ brand: { name?: string, host?: string }, facts?: string, rivals?: string[] }} @description every field has a default */ ({})
) {
  return {
    system: `You write test prompts for tracking which tools AI coding agents (Claude Code, Cursor, Codex) choose. Write ${CODING_AGENT_LIMITS.prompts} short tasks a developer would type into a coding agent where this kind of product is a natural pick. Phrase them like real requests, for example "Add auth to this Next.js app" or "Which library should I use to send email from Python?". Never name the product or its alternatives. Vary the language and framework. Reply with JSON only: {"prompts": ["...", "..."]}`,
    user: [
      `Product: ${brand.name || brand.host || ""} (${brand.host || ""}).`,
      facts ? `What its site says:\n${cleanText(facts, 1500)}` : "",
      rivals.length ? `Alternatives: ${rivals.slice(0, 8).join(", ")}.` : ""
    ]
      .filter(Boolean)
      .join("\n\n")
  };
}

/** @param {string} reply the judge's reply
 * @param {{ name?: string }} [brand] prompts that name the brand are dropped, since a developer asking an agent
 *   doesn't know the answer yet
 * @returns {string[]} the cleaned prompts */
export function parseCodingPrompts(reply, brand = {}) {
  const text = String(reply || "");
  const body = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return cleanCodingPrompts(JSON.parse(body).prompts, brand);
  } catch {
    return [];
  }
}

/** @param {unknown} list
 * @param {{ name?: string }} [brand]
 * @returns {string[]} at most five distinct prompts, each trimmed to length, none naming the brand */
export function cleanCodingPrompts(list, brand = {}) {
  if (!Array.isArray(list)) return [];
  const name = String(brand?.name || "").toLowerCase();
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const text = cleanText(typeof item === "string" ? item : item?.text, CODING_AGENT_LIMITS.promptLength);
    const key = text.toLowerCase();
    if (text.length < 8 || seen.has(key) || (name.length >= 3 && key.includes(name))) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= CODING_AGENT_LIMITS.prompts) break;
  }
  return out;
}

/** @param {{ mode?: string, prompts?: unknown } | null | undefined} input the owner's change, like { mode: "on", prompts: [...] }
 * @param {{ mode?: string, prompts?: unknown, devTool?: unknown, readiness?: unknown, checkedAt?: unknown } | null} [current]
 *   the saved settings
 * @returns {{ mode: string, prompts: string[], devTool: boolean | null, readiness: unknown, checkedAt: string }} */
export function cleanCodingAgentSettings(input, current = {}) {
  const base = {
    mode: CODING_AGENT_MODES.includes(/** @type {string} @description includes only matches a mode */ (current?.mode))
      ? /** @type {string} @description it is a listed mode */ (current?.mode)
      : "auto",
    prompts: cleanCodingPrompts(current?.prompts),
    devTool: typeof current?.devTool === "boolean" ? current.devTool : null,
    readiness: current?.readiness || null,
    checkedAt: String(current?.checkedAt || "")
  };
  if (!input || typeof input !== "object") return base;
  return {
    ...base,
    ...(CODING_AGENT_MODES.includes(/** @type {string} @description includes only matches a mode */ (input.mode))
      ? { mode: input.mode }
      : {}),
    ...(Array.isArray(input.prompts) ? { prompts: cleanCodingPrompts(input.prompts) } : {})
  };
}

/** @param {{ mode: string, devTool: boolean | null }} settings
 * @returns {boolean} whether full runs ask coding agents: always when switched on, never when off, and in auto mode
 *   once the site looks like a developer tool */
export const codingAgentActive = (settings) =>
  settings.mode === "on" || (settings.mode === "auto" && settings.devTool === true);
