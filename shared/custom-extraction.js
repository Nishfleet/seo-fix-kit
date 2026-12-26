export const EXTRACTION_RULE_LIMIT = 10;
export const EXTRACTION_MATCH_LIMIT = 5;
export const EXTRACTION_VALUE_CHARS = 300;
export const EXTRACTION_HTML_CHARS = 1_000_000;
export const EXTRACTION_TIMEOUT_MS = 5_000;

/** @typedef {{ name: string; type: "regex"; pattern: string; flags: string } | { name: string; type: "css"; selector: string; attribute: string }} ExtractionRule */
/** @typedef {{ count: number; values: string[]; error?: string }} ExtractionResult */
/** @typedef {{ matches: number; valueChars: number; htmlChars: number; countCap: number }} ExtractionLimits */
/** @typedef {{ type?: string; name?: string; pattern?: string; flags?: string; selector?: string; attribute?: string }} RuleInput */

const PATTERN_CHARS = 300;
const NAME_CHARS = 60;
const ATTRIBUTE_NAME = /^[A-Za-z_:][-A-Za-z0-9_:.]*$/;
const REGEX_LITERAL = /^\/(.+)\/([a-z]*)$/s;

/** @param {unknown} input @returns {unknown[]} */
function ruleLines(input) {
  if (Array.isArray(input)) return input;
  return String(input ?? "").split(/\r?\n/);
}

/** @param {unknown} line */
function ruleFromLine(line) {
  const raw = String(line ?? "").trim();
  if (!raw || raw.startsWith("#")) return null;
  const bar = raw.startsWith("/") ? -1 : raw.indexOf("|");
  const name = bar > 0 ? raw.slice(0, bar).trim() : "";
  const body = (bar > 0 ? raw.slice(bar + 1) : raw).trim();
  return { name, body };
}

/** @param {RuleInput} item */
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

/** @param {{ name: string; body: string }} source @param {number} position @returns {{ rule: ExtractionRule; error?: undefined } | { error: string; rule?: undefined }} */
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

/** @description Parses extraction rules, one per line or as objects: a CSS selector with an optional @attribute, or a /regex/ with i, m or s flags.
 * @param {unknown} input
 * @returns {{ ok: boolean; error?: string; rules: ExtractionRule[] }}
 */
export function parseExtractionRules(input) {
  const items = ruleLines(input)
    .map((item) => (item && typeof item === "object" ? ruleFromObject(item) : ruleFromLine(item)))
    .filter((item) => item !== null);
  if (items.length > EXTRACTION_RULE_LIMIT) {
    return { ok: false, error: `Add up to ${EXTRACTION_RULE_LIMIT} extraction rules per audit.`, rules: [] };
  }
  const rules = [];
  for (const [index, item] of items.entries()) {
    const parsed = parseRule(item, index + 1);
    if (!parsed.rule) return { ok: false, error: parsed.error, rules: [] };
    rules.push(parsed.rule);
  }
  return { ok: true, rules };
}

/** @description A stable key for a rule list, for spotting when two audits used the same rules.
 * @param {unknown} [rules]
 */
export function extractionRulesKey(rules = []) {
  return JSON.stringify(parseExtractionRules(rules).rules);
}

/** @description How a rule reads back to the user: the /regex/ or the selector with its @attribute.
 * @param {Partial<RuleInput>} [rule]
 */
export function extractionRuleLabel(rule = {}) {
  if (rule.type === "regex") return `/${rule.pattern}/${rule.flags || ""}`;
  return `${rule.selector}${rule.attribute ? ` @${rule.attribute}` : ""}`;
}

/** @description Runs in the page: applies each rule to the live document and returns its match count and first values.
 * @param {{ rules: ExtractionRule[]; limits: ExtractionLimits }} input
 * @returns {ExtractionResult[]}
 */
export function extractInDocument({ rules, limits }) {
  const doc = /** @type {any} */ (globalThis).document;
  /** @param {unknown} value */
  const clean = (value) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, limits.valueChars);
  /** @type {string | null} */
  let html = null;
  return rules.map((rule) => {
    try {
      if (rule.type === "regex") {
        if (html === null) html = (doc.documentElement?.outerHTML || "").slice(0, limits.htmlChars);
        /** @type {string[]} */
        const values = [];
        let count = 0;
        for (const match of (html ?? "").matchAll(new RegExp(rule.pattern, `${rule.flags || ""}g`))) {
          count += 1;
          if (count > limits.countCap) break;
          const value = clean(match[1] ?? match[0]);
          if (value && values.length < limits.matches) values.push(value);
        }
        return { count: Math.min(count, limits.countCap), values };
      }
      /** @type {any[]} */
      const nodes = [...doc.querySelectorAll(rule.selector)];
      /** @type {string[]} */
      const values = [];
      for (const node of nodes) {
        const value = clean(rule.attribute ? node.getAttribute(rule.attribute) : node.textContent);
        if (value) values.push(value);
        if (values.length >= limits.matches) break;
      }
      return { count: nodes.length, values };
    } catch (error) {
      return { count: 0, values: [], error: String(/** @type {any} */ (error)?.message || error).slice(0, 200) };
    }
  });
}

export const EXTRACTION_LIMITS = {
  matches: EXTRACTION_MATCH_LIMIT,
  valueChars: EXTRACTION_VALUE_CHARS,
  htmlChars: EXTRACTION_HTML_CHARS,
  countCap: 10_000
};

/** @description Runs the rules in a rendered page, giving up after the timeout, and returns one result per rule, with an error on each when the page could not be read.
 * @param {{ evaluate: (fn: any, arg?: any) => Promise<any> }} page
 * @param {ExtractionRule[] | null | undefined} rules
 * @param {number} [timeoutMs]
 * @returns {Promise<ExtractionResult[] | null>}
 */
export async function runPageExtraction(page, rules, timeoutMs = EXTRACTION_TIMEOUT_MS) {
  if (!rules?.length) return null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<null>} */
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
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** @description The report section for custom extraction: each rule with how many pages matched, and each page's results.
 * @param {ExtractionRule[]} [rules]
 * @param {{ url?: string; finalUrl?: string; extraction?: Partial<ExtractionResult>[] }[]} [pages]
 */
export function buildCustomExtraction(rules = [], pages = []) {
  if (!rules.length) return null;
  const rows = pages
    .filter((page) => Array.isArray(page.extraction))
    .map((page) => ({
      url: page.finalUrl || page.url,
      results: rules.map((_, index) => {
        const result = page.extraction?.[index] || {};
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

/** @description The extraction section as CSV rows: a header, then one row per page with each rule's values and match count.
 * @param {ReturnType<typeof buildCustomExtraction> | null | undefined} extraction
 */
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
