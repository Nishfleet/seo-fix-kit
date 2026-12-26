import { robotsRuleMatches } from "./robots-match.js";

const DIRECTIVE = /^\s*([A-Za-z-]+)\s*:\s*([^#]*)/;

/** @typedef {{ field: string, value: string }} Directive */
/** @typedef {Directive & { index: number }} RuleLine */
/** @typedef {{ agentLines: Array<{ index: number, name: string }>, ruleLines: RuleLine[] }} AgentGroup */

/** @param {unknown} line @returns {Directive | null} */
function directiveOf(line) {
  const match = String(line).match(DIRECTIVE);
  return match ? { field: match[1].toLowerCase(), value: match[2].trim() } : null;
}

/** @param {string[]} lines @returns {AgentGroup[]} */
function readGroups(lines) {
  /** @type {AgentGroup[]} */
  const groups = [];
  /** @type {AgentGroup | null} */
  let current = null;
  let lastWasAgent = false;
  lines.forEach((line, index) => {
    const directive = directiveOf(line);
    if (!directive) return;
    if (directive.field === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agentLines: [], ruleLines: [] };
        groups.push(current);
      }
      current.agentLines.push({ index, name: directive.value.toLowerCase() });
      lastWasAgent = true;
      return;
    }
    lastWasAgent = false;
    if (current && directive.field !== "sitemap") current.ruleLines.push({ index, ...directive });
  });
  return groups;
}

/** @param {Directive} rule @param {string} path */
const blocks = (rule, path) => rule.field === "disallow" && robotsRuleMatches(rule.value, path);

/** @param {Directive[]} rules @param {string} path @returns {string[]} */
function rulesFor(rules, path) {
  /** @type {string[]} */
  const kept = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const rule of rules) {
    if (!["allow", "disallow"].includes(rule.field) || blocks(rule, path) || !rule.value) continue;
    const text = `${rule.field === "allow" ? "Allow" : "Disallow"}: ${rule.value}`;
    if (seen.has(text)) continue;
    seen.add(text);
    kept.push(text);
  }
  return kept.length ? kept : ["Allow: /"];
}

/** @param {unknown} [before] @param {unknown} [after] */
export function lineDiff(before = "", after = "") {
  const a = String(before).split("\n");
  const b = String(after).split("\n");
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  /** @type {string[]} */
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i += 1;
      j += 1;
    } else if (j < b.length && (i >= a.length || table[i][j + 1] >= table[i + 1][j])) {
      out.push(`+ ${b[j]}`);
      j += 1;
    } else {
      out.push(`- ${a[i]}`);
      i += 1;
    }
  }
  return out.join("\n");
}

/** @param {unknown} [body] @param {{ unblock?: string[], path?: string, sitemap?: string }} [options] */
export function rewriteRobots(body = "", { unblock = [], path = "/", sitemap = "" } = {}) {
  const lines = String(body).replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const groups = readGroups(lines);
  const wildcard = groups.filter((group) => group.agentLines.some((agent) => agent.name === "*"));
  const wildcardRules = wildcard.flatMap((group) => group.ruleLines);
  /** @type {Set<number>} */
  const drop = new Set();
  /** @type {Map<string, string[]>} */
  const added = new Map();
  const targets = [...new Set(unblock.filter(Boolean))];
  for (const agent of targets) {
    const token = agent.toLowerCase();
    const owned = groups.filter((group) => group.agentLines.some((line) => line.name === token));
    const ownRules = owned.flatMap((group) => group.ruleLines);
    for (const group of owned) {
      for (const line of group.agentLines) if (line.name === token) drop.add(line.index);
      if (group.agentLines.every((line) => drop.has(line.index)))
        for (const rule of group.ruleLines) drop.add(rule.index);
    }
    const rules = rulesFor([...ownRules, ...wildcardRules], path).join("\n");
    added.set(rules, [...(added.get(rules) || []), agent]);
  }
  const kept = lines.filter((line, index) => !drop.has(index));
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  const extra = [...added].map(
    ([rules, agents]) =>
      `# ${agents.join(", ")} can now read your public pages. Rules for private areas are kept.\n${agents
        .map((agent) => `User-agent: ${agent}`)
        .join("\n")}\n${rules}`
  );
  const hasSitemap = lines.some((line) => directiveOf(line)?.field === "sitemap");
  const tail = !hasSitemap && sitemap ? [`Sitemap: ${sitemap}`] : [];
  const sections = [kept.join("\n").replace(/\n{3,}/g, "\n\n"), ...extra, ...tail].filter(Boolean);
  return `${sections.join("\n\n")}\n`;
}
