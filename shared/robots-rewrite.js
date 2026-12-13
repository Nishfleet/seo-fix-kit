const DIRECTIVE = /^\s*([A-Za-z-]+)\s*:\s*([^#]*)/;

function directiveOf(line) {
  const match = String(line).match(DIRECTIVE);
  return match ? { field: match[1].toLowerCase(), value: match[2].trim() } : null;
}

function ruleMatches(rulePath, path) {
  if (!rulePath) return false;
  const anchored = rulePath.endsWith("$");
  const pattern = (anchored ? rulePath.slice(0, -1) : rulePath)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${pattern}${anchored ? "$" : ""}`).test(path);
}

function readGroups(lines) {
  const groups = [];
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

const blocks = (rule, path) => rule.field === "disallow" && ruleMatches(rule.value, path);

function rulesFor(rules, path) {
  const kept = [];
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

export function lineDiff(before = "", after = "") {
  const a = String(before).split("\n");
  const b = String(after).split("\n");
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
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

export function rewriteRobots(body = "", { unblock = [], path = "/", sitemap = "" } = {}) {
  const lines = String(body).replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const groups = readGroups(lines);
  const wildcard = groups.filter((group) => group.agentLines.some((agent) => agent.name === "*"));
  const wildcardRules = wildcard.flatMap((group) => group.ruleLines);
  const drop = new Set();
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
  while (kept.length && !kept.at(-1).trim()) kept.pop();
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
