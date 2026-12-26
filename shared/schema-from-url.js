import { metaFacts } from "./ai-page-fixes.js";
import { canonicalJsonLd, comparableHost } from "./fix-apply/ops.js";
import { microdataItems } from "./inline-markup.js";
import { RICH_RESULT_RULES, describeSchemaProblem, structuredDataProblems } from "./site-audit-rules.js";

export const SCHEMA_FROM_URL_USD = 0.08;
const TEMPLATE_CHARS = 12_000;
const SCRIPT = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;

export const SCHEMA_REMIX_SCHEMA = Object.freeze({
  type: "object",
  properties: { json_ld: { type: "string" }, left_out: { type: "array", items: { type: "string" } } },
  required: ["json_ld", "left_out"],
  additionalProperties: false
});

/** @typedef {Record<string, unknown>} JsonNode */

const SITE_WIDE = new Set(["BreadcrumbList", "SpeakableSpecification", "WebSite", "Organization", "WebPage"]);
/** @type {(value: unknown) => string[]} */
const nestedTypes = (value) =>
  !value || typeof value !== "object"
    ? []
    : Array.isArray(value)
      ? value.flatMap(nestedTypes)
      : [
          [/** @type {JsonNode} @description checked above to be a non-array object */ (value)["@type"]]
            .flat()
            .filter((type) => typeof type === "string"),
          Object.values(value).flatMap(nestedTypes)
        ].flat();

/** @type {(node: unknown) => string[]} */
const typesOf = (node) => {
  if (!node || typeof node !== "object") return [];
  const record = /** @type {JsonNode} @description checked above to be an object */ (node);
  const own = [record["@type"]].flat().filter((type) => typeof type === "string");
  const graph = Array.isArray(record["@graph"]) ? record["@graph"].flatMap(typesOf) : [];
  return [...own, ...graph];
};

/** @param {string} [html] @returns {{ template: JsonNode, types: string[] } | null} */
export function sourceSchema(html = "") {
  /** @type {JsonNode[]} */
  const blocks = [];
  for (const match of String(html).matchAll(SCRIPT)) {
    try {
      const parsed = JSON.parse(match[1].trim());
      for (const node of [parsed].flat()) if (node && typeof node === "object") blocks.push(node);
    } catch {
      continue;
    }
  }
  for (const item of microdataItems(String(html))) blocks.push({ "@context": "https://schema.org", ...item });
  const scored = blocks
    .map((node) => {
      const types = typesOf(node);
      const rich = nestedTypes(node).filter((type) => RICH_RESULT_RULES[type] && !SITE_WIDE.has(type)).length;
      return { node, types, score: rich * 1000 + JSON.stringify(node).length / 1000 };
    })
    .filter((item) => item.types.length)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const main = scored[0];
  return { template: main.node, types: [...new Set(main.types)] };
}

/** @param {unknown} template @param {Parameters<typeof metaFacts>[0]} report @param {string} pageUrl */
export function schemaRemixPrompt(template, report, pageUrl) {
  const facts = metaFacts(report, [pageUrl])[0] || { url: pageUrl };
  return [
    "You adapt schema.org structured data. Below is JSON-LD copied from another page, and the facts of the page it must now describe.",
    "Rewrite the JSON-LD so it describes the target page only. Keep the same types and structure where the target page has matching facts.",
    "Use only facts that appear in the target page facts. Never copy names, prices, ratings, reviews, dates, addresses or URLs from the source.",
    `Every url, @id and image must be on the target page's site (${new URL(pageUrl).origin}). Drop any property you cannot fill truthfully, and list the dropped properties in left_out.`,
    "Return json_ld as a single JSON string with @context https://schema.org.",
    "",
    `Source JSON-LD:\n${JSON.stringify(template).slice(0, TEMPLATE_CHARS)}`,
    "",
    `Target page facts:\n${JSON.stringify(facts)}`
  ].join("\n");
}

/** @param {string} text @param {string} host a lower-case host name without www.
 * @description True when the text names the host or one of its subdomains, in any letter case. */
const mentionsHost = (text, host) =>
  new RegExp(`(^|[^a-z0-9-])${host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9-]|\\.[a-z0-9])`).test(
    text.toLowerCase()
  );

/** @param {{ json_ld?: unknown, left_out?: unknown } | null | undefined} payload @param {{ pageUrl: string, sourceUrl: string }} urls */
export function checkRemixedSchema(payload, { pageUrl, sourceUrl }) {
  const value = canonicalJsonLd(String(payload?.json_ld || ""));
  if (!value) return { ok: false, error: "The rewritten structured data isn't valid JSON." };
  const sourceHost = new URL(sourceUrl).host;
  const sourceSite = comparableHost(sourceUrl);
  if (sourceSite !== comparableHost(pageUrl) && mentionsHost(value, sourceSite))
    return { ok: false, error: `The rewritten structured data still points at ${sourceHost}.` };
  const problems = structuredDataProblems([value]);
  return {
    ok: true,
    value,
    problems: problems.map(describeSchemaProblem).slice(0, 10),
    leftOut: (Array.isArray(payload?.left_out) ? payload.left_out : []).map(String).slice(0, 20)
  };
}
