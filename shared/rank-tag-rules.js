export const TAG_RULE_MATCHES = ["contains", "regex", "url", "position", "volume"];
export const TAG_RULE_LABELS = {
  contains: "Keyword contains",
  regex: "Keyword matches pattern",
  url: "Ranking page path",
  position: "Position between",
  volume: "Monthly searches at least"
};
export const TAG_RULES_MAX = 50;
export const TAG_RULE_REGEX_MAX = 200;

const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[*+}](?:[^()\\]|\\.)*\)\s*[*+{]/;
const QUANTIFIED_ALTERNATION = /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*[*+{]/;
const BACK_REFERENCE = /\\[1-9]|\\k</;

/** @param {unknown} value */
const cleanTag = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

/** @param {string} pattern @returns {{ ok: true, regex: RegExp } | { ok: false, error: string }} */
export function safeRegex(pattern) {
  const text = String(pattern || "");
  if (!text) return { ok: false, error: "Type a pattern." };
  if (text.length > TAG_RULE_REGEX_MAX) {
    return { ok: false, error: `Keep the pattern under ${TAG_RULE_REGEX_MAX} characters.` };
  }
  if (NESTED_QUANTIFIER.test(text) || QUANTIFIED_ALTERNATION.test(text) || BACK_REFERENCE.test(text)) {
    return { ok: false, error: "That pattern repeats a repeated group, which can run very slowly. Simplify it." };
  }
  try {
    return { ok: true, regex: new RegExp(text, "i") };
  } catch {
    return { ok: false, error: "That pattern isn't valid." };
  }
}

/** @param {unknown} value */
export function parsePositionBand(value) {
  const text = String(value ?? "").trim();
  let match = text.match(/^(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})$/);
  if (match) {
    const low = Number(match[1]);
    const high = Number(match[2]);
    return low >= 1 && high <= 100 && low <= high ? { low, high } : null;
  }
  match = text.match(/^(\d{1,3})\s*\+$/);
  if (match && Number(match[1]) >= 1 && Number(match[1]) <= 100) return { low: Number(match[1]), high: 100 };
  match = text.match(/^(\d{1,3})$/);
  if (match && Number(match[1]) >= 1 && Number(match[1]) <= 100)
    return { low: Number(match[1]), high: Number(match[1]) };
  return null;
}

/** @typedef {{ tag?: unknown, match?: unknown, value?: unknown }} TagRule */
/** @typedef {{ keyword: string, url?: string | null, position: number }} TagRow */

/** @param {TagRule | null | undefined} input */
export function cleanTagRule(input) {
  const tag = cleanTag(input?.tag);
  if (!tag) return { ok: false, error: "Name the group the rule adds keywords to." };
  const match = String(input?.match || "").trim();
  if (!TAG_RULE_MATCHES.includes(match)) {
    return { ok: false, error: `Pick a rule type: ${TAG_RULE_MATCHES.join(", ")}.` };
  }
  let value = String(input?.value ?? "").trim();
  if (match === "regex") {
    const checked = safeRegex(value);
    if (!checked.ok) return checked;
  } else if (match === "position") {
    const band = parsePositionBand(value);
    if (!band) return { ok: false, error: "Give positions like 1-3, 4-10 or 11+." };
    value = band.high === 100 && band.low !== 100 ? `${band.low}+` : `${band.low}-${band.high}`;
  } else if (match === "volume") {
    const least = Math.round(Number(value));
    if (!Number.isFinite(least) || least < 0)
      return { ok: false, error: "Give the least monthly searches as a number." };
    value = String(least);
  } else {
    value = value.toLowerCase().slice(0, 200);
    if (!value)
      return {
        ok: false,
        error: match === "url" ? "Type part of a page path, like /blog/." : "Type the words to look for."
      };
  }
  return { ok: true, rule: { tag, match, value } };
}

/** @param {string | null | undefined} url */
function pathOf(url) {
  try {
    return new URL(String(url)).pathname.toLowerCase();
  } catch {
    return "";
  }
}

/** @param {TagRule | null | undefined} rule @returns {((row: TagRow, monthly?: number) => boolean) | null} */
export function tagRuleTest(rule) {
  const value = String(rule?.value ?? "");
  switch (rule?.match) {
    case "contains": {
      const words = value.toLowerCase();
      return words ? (row) => String(row.keyword).toLowerCase().includes(words) : null;
    }
    case "regex": {
      const checked = safeRegex(value);
      return checked.ok ? (row) => checked.regex.test(String(row.keyword).slice(0, 200)) : null;
    }
    case "url": {
      const part = value.toLowerCase();
      if (!part) return null;
      return (row) => {
        const path = pathOf(row.url);
        return Boolean(path) && (part.startsWith("/") ? path.startsWith(part) : path.includes(part));
      };
    }
    case "position": {
      const band = parsePositionBand(value);
      return band ? (row) => row.position >= band.low && row.position <= band.high : null;
    }
    case "volume": {
      const least = Number(value);
      return Number.isFinite(least) ? (row, monthly) => monthly !== undefined && monthly >= least : null;
    }
    default:
      return null;
  }
}

/** @param {TagRow[] | null | undefined} latest @param {(TagRule | null | undefined)[] | null | undefined} rules @param {({ keyword?: unknown, monthly?: unknown } | null | undefined)[] | null} [volumes] */
export function tagRuleRows(latest, rules, volumes = []) {
  /** @type {Map<string, number>} */
  const monthly = new Map();
  for (const row of volumes || []) {
    const value = Number(row?.monthly);
    if (row?.keyword && Number.isFinite(value)) monthly.set(String(row.keyword), value);
  }
  /** @type {{ keyword: string, tag: string, automatic: boolean }[]} */
  const out = [];
  for (const rule of (rules || []).slice(0, TAG_RULES_MAX)) {
    const test = tagRuleTest(rule);
    const tag = cleanTag(rule?.tag);
    if (!test || !tag) continue;
    for (const row of latest || []) {
      if (test(row, monthly.get(row.keyword))) out.push({ keyword: row.keyword, tag, automatic: true });
    }
  }
  return out;
}

/** @param {unknown} text */
export function parseKeywordLines(text) {
  const lines = String(text || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 1 && !lines[0].includes(";")) {
    return lines[0]
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean)
      .map((keyword) => ({ keyword, tags: [] }));
  }
  return lines
    .map((line) => {
      const at = line.indexOf(",");
      if (at < 0) return { keyword: line, tags: [] };
      return {
        keyword: line.slice(0, at).trim(),
        tags: line
          .slice(at + 1)
          .split(/[;,]/)
          .map(cleanTag)
          .filter(Boolean)
      };
    })
    .filter((row) => row.keyword);
}

/** @param {unknown} value */
export function splitTagCell(value) {
  return [
    ...new Set(
      String(value || "")
        .split(/[;,|]/)
        .map(cleanTag)
        .filter(Boolean)
    )
  ];
}
