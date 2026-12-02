export const EXTRACTION_RULE_LIMIT = 10;
export const EXTRACTION_MATCH_LIMIT = 5;
export const EXTRACTION_VALUE_CHARS = 300;
export const EXTRACTION_HTML_CHARS = 1_000_000;
export const EXTRACTION_TIMEOUT_MS = 5_000;

const PATTERN_CHARS = 300;
const NAME_CHARS = 60;
const ATTRIBUTE_NAME = /^[A-Za-z_:][-A-Za-z0-9_:.]*$/;
const REGEX_LITERAL = /^\/(.+)\/([a-z]*)$/s;

function ruleLines(input) {
  if (Array.isArray(input)) return input;
  return String(input ?? "").split(/\r?\n/);
}

function ruleFromLine(line) {
  const raw = String(line ?? "").trim();
  if (!raw || raw.startsWith("#")) return null;
  const bar = raw.startsWith("/") ? -1 : raw.indexOf("|");
  const name = bar > 0 ? raw.slice(0, bar).trim() : "";
  const body = (bar > 0 ? raw.slice(bar + 1) : raw).trim();
  return { name, body };
}

function ruleFromObject(item) {
  const type = String(item.type || "").toLowerCase();
  const name = String(item.name ?? "").trim();
  if (type === "regex") {
    const pattern = String(item.pattern ?? "");
    return { name, body: `/${pattern}/${String(item.flags ?? "")}` };
  }
  const attribute = String(item.attribute ?? "").trim();
  return { name, body: `${String(item.selector ?? "").trim()}${attribute ? ` @${attribute}` : ""}` };
}

function parseRule({ name, body }, position) {
  if (!body)
    return { error: `Rule ${position} is empty. Write a CSS selector like .price or a regex like /G-[A-Z0-9]+/.` };
  if (body.length > PATTERN_CHARS) return { error: `Rule ${position} is longer than ${PATTERN_CHARS} characters.` };
  const label = (name || body).slice(0, NAME_CHARS);
  const literal = body.match(REGEX_LITERAL);
  if (literal) {
    const [, pattern, flags] = literal;
    if (/[^ims]/.test(flags)) return { error: `Rule ${position} uses regex flags other than i, m and s.` };
    try {
      new RegExp(pattern, `${flags}g`);
    } catch {
      return { error: `Rule ${position} is not a valid regex: ${body}` };
    }
    return { rule: { name: label, type: "regex", pattern, flags } };
  }
  const at = body.match(/^(.*\S)\s+@([^\s@]+)$/);
  const selector = at ? at[1].trim() : body;
  const attribute = at ? at[2] : "";
  if (attribute && !ATTRIBUTE_NAME.test(attribute)) {
    return { error: `Rule ${position} has an attribute name that isn't valid: @${attribute}` };
  }
  return { rule: { name: label, type: "css", selector, attribute } };
}

export function parseExtractionRules(input) {
  const items = ruleLines(input)
    .map((item) => (item && typeof item === "object" ? ruleFromObject(item) : ruleFromLine(item)))
    .filter(Boolean);
  if (items.length > EXTRACTION_RULE_LIMIT) {
    return { ok: false, error: `Add up to ${EXTRACTION_RULE_LIMIT} extraction rules per audit.`, rules: [] };
  }
  const rules = [];
  for (const [index, item] of items.entries()) {
    const parsed = parseRule(item, index + 1);
    if (parsed.error) return { ok: false, error: parsed.error, rules: [] };
    rules.push(parsed.rule);
  }
  return { ok: true, rules };
}

export function extractionRulesKey(rules = []) {
  return JSON.stringify(parseExtractionRules(rules).rules);
}

export function extractionRuleLabel(rule = {}) {
  if (rule.type === "regex") return `/${rule.pattern}/${rule.flags || ""}`;
  return `${rule.selector}${rule.attribute ? ` @${rule.attribute}` : ""}`;
}

export function extractInDocument({ rules, limits }) {
  const doc = globalThis.document;
  const clean = (value) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, limits.valueChars);
  let html = null;
  return rules.map((rule) => {
    try {
      if (rule.type === "regex") {
        if (html === null) html = (doc.documentElement?.outerHTML || "").slice(0, limits.htmlChars);
        const values = [];
        let count = 0;
        for (const match of html.matchAll(new RegExp(rule.pattern, `${rule.flags || ""}g`))) {
          count += 1;
          if (count > limits.countCap) break;
          const value = clean(match[1] ?? match[0]);
          if (value && values.length < limits.matches) values.push(value);
        }
        return { count: Math.min(count, limits.countCap), values };
      }
      const nodes = [...doc.querySelectorAll(rule.selector)];
      const values = [];
      for (const node of nodes) {
        const value = clean(rule.attribute ? node.getAttribute(rule.attribute) : node.textContent);
        if (value) values.push(value);
        if (values.length >= limits.matches) break;
      }
      return { count: nodes.length, values };
    } catch (error) {
      return { count: 0, values: [], error: String(error?.message || error).slice(0, 200) };
    }
  });
}

export const EXTRACTION_LIMITS = {
  matches: EXTRACTION_MATCH_LIMIT,
  valueChars: EXTRACTION_VALUE_CHARS,
  htmlChars: EXTRACTION_HTML_CHARS,
  countCap: 10_000
};

export async function runPageExtraction(page, rules, timeoutMs = EXTRACTION_TIMEOUT_MS) {
  if (!rules?.length) return null;
  let timer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const results = await Promise.race([
      page.evaluate(extractInDocument, { rules, limits: EXTRACTION_LIMITS }).catch(() => null),
      timedOut
    ]);
    if (Array.isArray(results) && results.length === rules.length) return results;
    const error = results === null ? "The page took too long to extract from." : "Extraction failed on this page.";
    return rules.map(() => ({ count: 0, values: [], error }));
  } finally {
    clearTimeout(timer);
  }
}

export function buildCustomExtraction(rules = [], pages = []) {
  if (!rules.length) return null;
  const rows = pages
    .filter((page) => Array.isArray(page.extraction))
    .map((page) => ({
      url: page.finalUrl || page.url,
      results: rules.map((_, index) => {
        const result = page.extraction[index] || {};
        return {
          count: Number(result.count || 0),
          values: Array.isArray(result.values) ? result.values.map(String) : [],
          ...(result.error ? { error: String(result.error) } : {})
        };
      })
    }));
  return {
    rules: rules.map((rule, index) => ({
      ...rule,
      label: extractionRuleLabel(rule),
      pagesMatched: rows.filter((row) => row.results[index].count > 0).length,
      error: rows.find((row) => row.results[index].error)?.results[index].error || ""
    })),
    pages: rows
  };
}

export function extractionCsvRows(extraction) {
  if (!extraction?.rules?.length || !extraction.pages?.length) return [];
  return [
    ["URL", ...extraction.rules.flatMap((rule) => [rule.name, `${rule.name} (matches)`])],
    ...extraction.pages.map((row) => [
      row.url,
      ...row.results.flatMap((result) => [
        result.error ? `Error: ${result.error}` : result.values.join(" | "),
        result.count
      ])
    ])
  ];
}
