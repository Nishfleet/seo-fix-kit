import VOCAB from "./schema-vocab.json" with { type: "json" };

const LIST = 4;
const MAX_PROBLEMS = 40;
const SCHEMA_PREFIX = /^(?:schema:|https?:\/\/schema\.org\/)/i;
const SCHEMA_CONTEXT = /^https?:\/\/schema\.org\/?$/i;
const TYPE_NAMES = Object.keys(VOCAB.types);
const PROPERTY_NAMES = Object.keys(VOCAB.properties);
const ancestorCache = new Map();

const asList = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

export function typeAncestors(type) {
  if (ancestorCache.has(type)) return ancestorCache.get(type);
  const seen = new Set();
  const stack = [type];
  while (stack.length) {
    const name = stack.pop();
    if (seen.has(name) || VOCAB.types[name] === undefined) continue;
    seen.add(name);
    stack.push(...VOCAB.types[name].split(",").filter(Boolean));
  }
  ancestorCache.set(type, seen);
  return seen;
}

function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length];
}

export function closestName(name, names) {
  const lower = name.toLowerCase();
  const exact = names.find((candidate) => candidate.toLowerCase() === lower);
  if (exact) return exact;
  const limit = name.length >= 8 ? 2 : 1;
  let found = "";
  let best = limit + 1;
  for (const candidate of names) {
    const score = distance(lower, candidate.toLowerCase(), limit);
    if (score < best) {
      best = score;
      found = candidate;
    }
  }
  return found;
}

const schemaName = (value) => String(value || "").replace(SCHEMA_PREFIX, "");
const foreign = (name) => /[:/#]/.test(name);

function contextIsSchema(context) {
  return asList(context).some((entry) =>
    typeof entry === "string"
      ? SCHEMA_CONTEXT.test(entry.trim())
      : entry && typeof entry === "object" && SCHEMA_CONTEXT.test(String(entry["@vocab"] || "").trim())
  );
}

function valueTypeFits(valueTypes, range) {
  if (!range.length || valueTypes.some((type) => typeAncestors(type).has("Role"))) return true;
  return valueTypes.some((type) => {
    const ancestors = typeAncestors(type);
    return range.some((wanted) => ancestors.has(wanted) || VOCAB.members[type] === wanted);
  });
}

/** @description Schema.org Actions let a property name carry an -input or -output suffix (SearchAction's "query-input" is the common one), so those names are valid when the property before the suffix is.
 * @param {string} key
 * @returns {boolean} */
function actionAnnotation(key) {
  const base = /^(.+)-(?:input|output)$/.exec(key)?.[1];
  return Boolean(base && VOCAB.properties[base]);
}

export function schemaVocabProblems(jsonTexts = []) {
  const problems = [];
  const seen = new Set();
  const add = (problem) => {
    const key = `${problem.kind}|${problem.type}|${problem.name}`;
    if (seen.has(key) || problems.length >= MAX_PROBLEMS) return;
    seen.add(key);
    problems.push(problem);
  };
  const visit = (node, inSchema) => {
    if (Array.isArray(node)) return node.forEach((item) => visit(item, inSchema));
    if (!node || typeof node !== "object") return;
    let schema = inSchema;
    if (node["@context"] !== undefined) {
      schema = contextIsSchema(node["@context"]);
      if (!schema)
        add({
          kind: "context",
          type: "",
          name: JSON.stringify(node["@context"]).slice(0, 80),
          suggestion: "https://schema.org"
        });
    }
    if (!schema) return;
    const rawTypes = asList(node["@type"]).map(String);
    const types = rawTypes.map(schemaName).filter((type) => !foreign(type));
    const known = types.filter((type) => VOCAB.types[type] !== undefined || VOCAB.members[type] !== undefined);
    for (const type of types)
      if (!known.includes(type)) add({ kind: "type", type, name: type, suggestion: closestName(type, TYPE_NAMES) });
    const label = known[0] || types[0] || "";
    const ancestors = new Set(
      known.flatMap((type) => [...typeAncestors(type), ...(VOCAB.members[type] ? [VOCAB.members[type]] : [])])
    );
    const checkDomain = known.length > 0 && known.length === types.length && !ancestors.has("Role");
    for (const [rawKey, value] of Object.entries(node)) {
      if (rawKey.startsWith("@")) {
        if (rawKey === "@graph") visit(value, schema);
        continue;
      }
      const key = schemaName(rawKey);
      if (foreign(key)) continue;
      const property = VOCAB.properties[key];
      if (!property && actionAnnotation(key)) continue;
      if (!property) add({ kind: "property", type: label, name: key, suggestion: closestName(key, PROPERTY_NAMES) });
      else {
        const [domain, range, replacement] = property;
        if (replacement) add({ kind: "superseded", type: label, name: key, suggestion: replacement });
        const domains = domain.split(",").filter(Boolean);
        if (checkDomain && domains.length && !domains.some((type) => ancestors.has(type)))
          add({ kind: "domain", type: label, name: key, suggestion: "" });
        const ranges = range.split(",").filter(Boolean);
        for (const item of asList(value)) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const valueTypes = asList(item["@type"])
            .map(schemaName)
            .filter((type) => VOCAB.types[type] !== undefined);
          if (valueTypes.length && !valueTypeFits(valueTypes, ranges))
            add({
              kind: "range",
              type: label,
              name: key,
              suggestion: ranges.slice(0, 3).join(" or "),
              value: valueTypes[0]
            });
        }
      }
      visit(value, schema);
    }
  };
  for (const text of jsonTexts) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      continue;
    }
    visit(parsed, true);
  }
  return problems;
}

export function describeVocabProblem(problem) {
  const on = problem.type ? ` on ${problem.type}` : "";
  if (problem.kind === "context")
    return `@context ${problem.name} isn't schema.org, so Schema.org readers skip this block`;
  if (problem.kind === "type")
    return `"${problem.name}" isn't a Schema.org type${problem.suggestion ? ` (did you mean ${problem.suggestion}?)` : ""}`;
  if (problem.kind === "property")
    return `"${problem.name}"${on} isn't a Schema.org property${problem.suggestion ? ` (did you mean ${problem.suggestion}?)` : ""}`;
  if (problem.kind === "superseded") return `"${problem.name}"${on} is replaced by ${problem.suggestion}`;
  if (problem.kind === "domain") return `"${problem.name}" isn't a property of ${problem.type}`;
  return `"${problem.name}"${on} expects ${problem.suggestion}, not ${problem.value}`;
}

export function schemaVocabFindings({ pages = [] } = {}) {
  const rows = pages
    .filter((page) => page.isHtml !== false)
    .map((page) => ({
      page,
      problems:
        page.schemaFacts?.vocab || schemaVocabProblems(page.rendered?.schemaJson || page.static?.schemaJson || [])
    }))
    .filter((row) => row.problems.length);
  if (!rows.length) return [];
  const pathOf = (page) => {
    try {
      const url = new URL(page.finalUrl || page.url);
      return `${url.pathname}${url.search}` || "/";
    } catch {
      return String(page.finalUrl || page.url || "");
    }
  };
  const byIssue = new Map();
  for (const row of rows)
    for (const problem of row.problems) {
      const text = describeVocabProblem(problem);
      if (!byIssue.has(text)) byIssue.set(text, []);
      byIssue.get(text).push(pathOf(row.page));
    }
  const issues = [...byIssue.entries()];
  const shown = issues
    .slice(0, LIST)
    .map(
      ([text, paths]) =>
        `${text}, on ${paths.slice(0, 2).join(", ")}${paths.length > 2 ? ` and ${paths.length - 2} more` : ""}`
    )
    .join("; ");
  return [
    {
      type: "issue",
      severity: "notice",
      title: "Structured data uses names Schema.org doesn't recognise",
      why: "Search engines, Bing, Copilot and AI answer engines read structured data against the Schema.org vocabulary. A misspelled or wrongly cased type or property, a property on the wrong type, or a replaced property is skipped, so that part of the markup tells them nothing. validator.schema.org reports the same errors.",
      evidence: `${issues.length} problem${issues.length === 1 ? "" : "s"} on ${rows.length} page${rows.length === 1 ? "" : "s"}: ${shown}${issues.length > LIST ? `; and ${issues.length - LIST} more` : ""}.`,
      fix: "Correct each name to the exact Schema.org spelling and case (Organization, sameAs, priceCurrency), move properties onto a type that has them, and swap replaced properties for their successors. Check the result in validator.schema.org.",
      confidence: "verified",
      effort: "15-45 min",
      source: "https://validator.schema.org/"
    }
  ];
}
