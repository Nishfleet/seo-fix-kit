export const CONTENT_POLICY_RULE_LIMIT = 30;
export const CONTENT_POLICY_TEXT_CHARS = 200_000;

const PHRASE_CHARS = 200;
const SHOWN = 4;
const REGEX_LITERAL = /^\/(.+)\/([a-z]*)$/s;
/** @typedef {"ban" | "require" | "brand"} PolicyKind */
/** @typedef {{ kind: "brand", scope: string, phrase: string } | { kind: "ban" | "require", scope: string, phrase: string, pattern: string, flags: string }} PolicyRule */
/** @typedef {{ rule: number, found: string[] }} PolicyHit */

/** @type {Record<string, PolicyKind>} */
const KINDS = { ban: "ban", banned: "ban", forbid: "ban", require: "require", required: "require", brand: "brand" };

/** @param {string} value */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** @param {number} count @param {string} one @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** @param {string | undefined} url */
const pathOf = (url) => {
  try {
    return new URL(String(url)).pathname || "/";
  } catch {
    return String(url || "");
  }
};
/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, SHOWN).join(", ");
  return unique.length > SHOWN ? `${shown} and ${unique.length - SHOWN} more` : shown;
};

/** @param {string} phrase @param {number} position */
function phrasePattern(phrase, position) {
  const literal = phrase.match(REGEX_LITERAL);
  if (literal) {
    const [, pattern, flags] = literal;
    if (/[^ims]/.test(flags)) return { error: `Rule ${position} uses regex flags other than i, m and s.` };
    try {
      new RegExp(pattern, flags);
    } catch {
      return { error: `Rule ${position} is not a valid regex: ${phrase}` };
    }
    return { pattern, flags };
  }
  const words = phrase.split(/\s+/).map(escapeRegex).join("\\s+");
  return { pattern: `(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, flags: "iu" };
}

/** @param {string} brand */
export function brandVariantPattern(brand) {
  const letters = [...brand.replace(/[^\p{L}\p{N}]/gu, "")];
  if (letters.length < 3) return "";
  return `(?<![\\p{L}\\p{N}/@.-])${letters.map(escapeRegex).join("[\\s\\-_.]?")}(?![\\p{L}\\p{N}]|\\.[a-z]{2,})`;
}

/** @param {unknown} [input] */
export function parseContentPolicy(input = "") {
  const lines = String(input ?? "").split(/\r?\n/);
  /** @type {PolicyRule[]} */
  const rules = [];
  for (const [index, line] of lines.entries()) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    const position = index + 1;
    const match = raw.match(/^([a-z]+)(?:\s+(\/\S*))?\s*:\s*(.+)$/i);
    const kind = match ? KINDS[match[1].toLowerCase()] : "";
    if (!match || !kind)
      return {
        ok: false,
        rules: [],
        error: `Line ${position} needs to start with ban:, require: or brand:, like "ban: guaranteed results".`
      };
    const scope = match[2] || "/";
    const phrase = match[3].trim();
    if (phrase.length > PHRASE_CHARS)
      return { ok: false, rules: [], error: `Line ${position} is longer than ${PHRASE_CHARS} characters.` };
    if (kind === "brand") {
      if (!brandVariantPattern(phrase))
        return { ok: false, rules: [], error: `Line ${position} needs a brand name of at least 3 letters.` };
      rules.push({ kind, scope, phrase });
    } else {
      const parsed = phrasePattern(phrase, position);
      if (parsed.error) return { ok: false, rules: [], error: parsed.error };
      rules.push({ kind, scope, phrase, .../** @type {{ pattern: string, flags: string }} */ (parsed) });
    }
    if (rules.length > CONTENT_POLICY_RULE_LIMIT)
      return { ok: false, rules: [], error: `Add up to ${CONTENT_POLICY_RULE_LIMIT} policy rules per site.` };
  }
  return { ok: true, rules };
}

/** @param {PolicyRule[]} [rules] */
export function contentPolicyText(rules = []) {
  return rules
    .map((rule) => `${rule.kind}${rule.scope && rule.scope !== "/" ? ` ${rule.scope}` : ""}: ${rule.phrase}`)
    .join("\n");
}

/** @param {string} text @param {number} index @param {number} length */
const snippet = (text, index, length) =>
  text
    .slice(Math.max(0, index - 40), index + length + 40)
    .replace(/\s+/g, " ")
    .trim();

/** @param {PolicyRule[]} [rules] @param {unknown} [text] @param {string} [url] */
export function matchContentPolicy(rules = [], text = "", url = "") {
  const value = String(text || "").slice(0, CONTENT_POLICY_TEXT_CHARS);
  const path = pathOf(url);
  /** @type {PolicyHit[]} */
  const hits = [];
  rules.forEach((rule, index) => {
    if (!path.startsWith(rule.scope || "/")) return;
    if (rule.kind === "brand") {
      /** @type {Set<string>} */
      const found = new Set();
      for (const match of value.matchAll(new RegExp(brandVariantPattern(rule.phrase), "giu")))
        if (match[0] !== rule.phrase) found.add(match[0]);
      if (found.size) hits.push({ rule: index, found: [...found].slice(0, 5) });
      return;
    }
    const match = new RegExp(rule.pattern, rule.flags).exec(value);
    if (rule.kind === "ban" && match) hits.push({ rule: index, found: [snippet(value, match.index, match[0].length)] });
    if (rule.kind === "require" && !match) hits.push({ rule: index, found: [] });
  });
  return hits;
}

/** @type {Record<PolicyKind, string>} */
const TITLES = {
  ban: "Content policy: banned phrase on pages",
  require: "Content policy: required text missing",
  brand: "Content policy: brand name written wrong"
};

/** @param {PolicyRule[]} [rules] @param {{ url?: string, finalUrl?: string, policyHits?: PolicyHit[] }[]} [pages] */
export function contentPolicyFindings(rules = [], pages = []) {
  /** @type {{ url: string | undefined, found: string[] }[][]} */
  const byRule = rules.map(() => []);
  let checked = 0;
  for (const page of pages) {
    if (!Array.isArray(page.policyHits)) continue;
    checked += 1;
    for (const hit of page.policyHits) byRule[hit.rule]?.push({ url: page.finalUrl || page.url, found: hit.found });
  }
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  rules.forEach((rule, index) => {
    const hits = byRule[index];
    if (!hits.length) return;
    const where = rule.scope && rule.scope !== "/" ? ` under ${rule.scope}` : "";
    const evidence =
      rule.kind === "ban"
        ? `"${rule.phrase}" appears on ${plural(hits.length, "page")}: ${listed(hits.map((hit) => `${pathOf(hit.url)} ("…${hit.found[0]}…")`))}.`
        : rule.kind === "require"
          ? `"${rule.phrase}" is missing from ${plural(hits.length, "page")}${where}: ${listed(hits.map((hit) => pathOf(hit.url)))}.`
          : `Your brand is "${rule.phrase}" but ${plural(hits.length, "page")} write it differently: ${listed(hits.map((hit) => `${pathOf(hit.url)} (${hit.found.map((item) => `"${item}"`).join(", ")})`))}.`;
    findings.push({
      type: "issue",
      severity: rule.kind === "brand" ? "notice" : "warning",
      title: TITLES[rule.kind],
      why:
        rule.kind === "ban"
          ? "Your own content policy bans this wording. It can be a legal, compliance or brand risk wherever it appears."
          : rule.kind === "require"
            ? "Your own content policy requires this text on these pages, for example a legal disclaimer or disclosure."
            : "Writing your brand name the same way everywhere helps search engines and AI answers connect every mention to you.",
      evidence,
      fix:
        rule.kind === "ban"
          ? `Remove or reword "${rule.phrase}" on each page listed.`
          : rule.kind === "require"
            ? `Add "${rule.phrase}" to each page listed, ideally in a shared template so new pages get it too.`
            : `Change each variant to "${rule.phrase}".`,
      acceptance: "A rerun finds no pages breaking this policy rule.",
      confidence: "verified",
      effort: "15-45 min",
      source: "content-policy",
      policyRule: contentPolicyText([rule]),
      affectedPages: hits.slice(0, 25).map((hit) => ({ url: hit.url }))
    });
  });
  return {
    summary: {
      rules: rules.length,
      pagesChecked: checked,
      broken: findings.length,
      results: rules.map((rule, index) => ({ rule: contentPolicyText([rule]), pages: byRule[index].length }))
    },
    findings
  };
}
