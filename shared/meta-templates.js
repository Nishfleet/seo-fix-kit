import {
  AI_FIX_LIMITS,
  altKey,
  clean,
  pageView,
  pagesNeedingMeta,
  validDescription,
  validTitle
} from "./ai-page-fixes.js";
import { PAGE_TYPE_LABELS, pageTypeOf } from "./content-refresh.js";
import { siteName } from "./playbook-files.js";

/** @typedef {import("./ai-page-fixes.js").AiFixReport} AiFixReport */
/** @typedef {import("./ai-page-fixes.js").ReportPageInput} ReportPageInput */
/** @typedef {{ shop?: unknown, brand?: unknown }} TemplateSettings */
/** @typedef {{ pageType: string, field: string, template: string, replaceExisting: boolean }} MetaTemplate */
/** @typedef {{ pageType?: unknown, field?: unknown, template?: unknown, replaceExisting?: unknown }} MetaTemplateInput */
/** @typedef {ReturnType<typeof pageFacts>} TemplatePageFacts */
/** @typedef {{ pageUrl: string, key: string, value: string, issueIds: string[] }} TemplateOp */

export const TEMPLATE_FIELDS = Object.freeze(["title", "description", "alt"]);
export const TEMPLATE_FIELD_LABELS = Object.freeze({
  title: "Title",
  description: "Meta description",
  alt: "Image alt text"
});
export const TEMPLATE_TOKENS = Object.freeze(["name", "category", "brand", "shop", "excerpt", "n"]);
export const TEMPLATE_LIMITS = Object.freeze({ templates: 40, chars: 300, scan: 400 });
/** @param {string} pageType @param {string} field */
export const templateIssueId = (pageType, field) => `template-${pageType}-${field}`;

const TOKEN = /\{(product|name|title|category|brand|shop|site|excerpt|n)\}/gi;
/** @type {Record<string, string>} */
const ALIASES = { product: "name", title: "name", site: "shop" };
const GAP = "\u0000";
const SEP = "[|\\-–—·:,•»/]";
const TITLE_SPLIT = /\s+[|\-–—·:•»]\s+|\s*[|·•»]\s*/;
const GENERIC_SEGMENTS = new Set([
  "products",
  "product",
  "p",
  "item",
  "dp",
  "shop",
  "store",
  "collections",
  "collection",
  "category",
  "categories",
  "c",
  "blog",
  "news",
  "posts",
  "post",
  "articles",
  "article",
  "tag",
  "tags"
]);

/** @param {string} text */
const titleCase = (text) =>
  text.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before, letter) => `${before}${letter.toUpperCase()}`);
/** @param {string} segment */
const decodedSegment = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** @param {string} [url] */
export function categoryFromUrl(url = "") {
  let segments;
  try {
    segments = new URL(url).pathname.split("/").filter(Boolean);
  } catch {
    return "";
  }
  const parents = segments.slice(0, -1).filter((segment) => !GENERIC_SEGMENTS.has(segment.toLowerCase()));
  const last = parents.at(-1);
  if (!last || /^\d+$/.test(last)) return "";
  return clean(titleCase(decodedSegment(last).replace(/[-_+]+/g, " ")), 60);
}

/** @param {AiFixReport} [report] @returns {string} */
export function guessShopName(report = {}) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  let home = "";
  for (const page of (report.pages || []).slice(0, TEMPLATE_LIMITS.scan)) {
    const view = pageView(page);
    const parts = view.title
      .split(TITLE_SPLIT)
      .map((part) => clean(part, 80))
      .filter(Boolean);
    const last = parts[parts.length - 1];
    if (parts.length > 1) counts.set(last, (counts.get(last) || 0) + 1);
    if (!home && view.url && pageTypeOf(view.url) === "home") home = parts[0] || "";
  }
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (top && top[1] > 1) return top[0];
  return (
    home ||
    siteName(/** @type {import("./playbook-files.js").PlaybookReport} @description the stored report */ (report))
  );
}

/** @param {AiFixReport} report @param {ReportPageInput} page @param {TemplateSettings} [settings] */
export function pageFacts(report, page, settings = {}) {
  const view = pageView(page);
  const shop = clean(settings.shop, 80) || guessShopName(report);
  const fromTitle = clean(view.title.split(TITLE_SPLIT)[0], 120);
  return {
    url: view.url,
    type: pageTypeOf(view.url, view.schemaTypes),
    name: view.h1 || fromTitle,
    category: categoryFromUrl(view.url),
    brand: clean(settings.brand, 80) || shop,
    shop,
    excerpt: clean(view.description || view.lead, 400),
    view
  };
}

/** @param {unknown} template @param {Record<string, unknown>} values */
function fill(template, values) {
  const text = String(template).replace(TOKEN, (_, raw) => {
    const value = clean(values[ALIASES[raw.toLowerCase()] || raw.toLowerCase()] ?? "", 400);
    return value || GAP;
  });
  return clean(
    text
      .replace(new RegExp(`\\s*${SEP}?\\s*${GAP}`, "g"), "")
      .replace(new RegExp(`^\\s*${SEP}+\\s*`), "")
      .replace(new RegExp(`\\s*${SEP}+\\s*$`), ""),
    1000
  );
}

/** @param {string} excerpt @param {number} room */
const fitExcerpt = (excerpt, room) => {
  if (excerpt.length <= room) return excerpt;
  if (room < 20) return "";
  const cut = excerpt.slice(0, room - 1).replace(/\s+\S*$/, "");
  return `${cut.replace(/[,;:.\s]+$/, "")}…`;
};

/** @param {string} text */
const dropLastSegment = (text) => {
  const match = text.match(new RegExp(`^(.*\\S)\\s+${SEP}\\s+[^|\\-–—·:•»]+$`));
  return match ? match[1] : "";
};

/** @param {unknown} template @param {string} field @param {Partial<TemplatePageFacts>} facts @param {{ n?: number | string }} [extra] @returns {string} */
export function renderTemplate(template, field, facts, extra = {}) {
  const values = { ...facts, ...extra };
  // Without the page's own name, every such page would get the same text.
  if (/\{(product|name|title)\}/i.test(String(template)) && !clean(values.name, 400)) return "";
  if (field === "description") {
    const shell = fill(template, { ...values, excerpt: "" }).length;
    let excerpt = fitExcerpt(values.excerpt || "", AI_FIX_LIMITS.descriptionMaxChars - shell - 1);
    let text = fill(template, { ...values, excerpt });
    while (!validDescription(text) && excerpt.includes(" ")) {
      excerpt = fitExcerpt(excerpt.replace(/\u2026$/, ""), excerpt.length - 8);
      text = fill(template, { ...values, excerpt });
    }
    return validDescription(text) || "";
  }
  if (field === "alt") {
    const text = fill(template, { ...values, excerpt: "" });
    return text.length <= AI_FIX_LIMITS.altMaxChars ? text : "";
  }
  let text = fill(template, { ...values, excerpt: "" });
  while (text && !validTitle(text)) {
    const shorter = dropLastSegment(text);
    if (!shorter || shorter.length < AI_FIX_LIMITS.titleMinChars) break;
    text = shorter;
  }
  return validTitle(text) || "";
}

/** @param {unknown} [list] @returns {MetaTemplate[]} */
export function normalizeTemplates(list = []) {
  /** @type {Map<string, MetaTemplate>} */
  const out = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    /** @type {MetaTemplateInput | null | undefined} */
    const item = entry;
    const pageType = String(item?.pageType || "");
    const field = String(item?.field || "");
    const template = clean(item?.template, TEMPLATE_LIMITS.chars);
    if (!Object.hasOwn(PAGE_TYPE_LABELS, pageType) || !TEMPLATE_FIELDS.includes(field) || !template) continue;
    if (!/\{[a-z]+\}/i.test(template)) continue;
    out.set(`${pageType}:${field}`, { pageType, field, template, replaceExisting: Boolean(item?.replaceExisting) });
  }
  return [...out.values()].slice(0, TEMPLATE_LIMITS.templates);
}

/** @param {AiFixReport} [report] */
export function pageTypeCounts(report = {}) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const page of (report.pages || []).slice(0, TEMPLATE_LIMITS.scan)) {
    const view = pageView(page);
    if (!view.ok || !view.url || view.noindex) continue;
    const type = pageTypeOf(view.url, view.schemaTypes);
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  return Object.keys(PAGE_TYPE_LABELS)
    .filter((type) => counts.get(type))
    .map((type) => ({ type, label: PAGE_TYPE_LABELS[type], pages: counts.get(type) }));
}

/** @param {AiFixReport} [report] @param {unknown} [templates] @param {TemplateSettings} [settings] */
export function templateOps(report = {}, templates = [], settings = {}) {
  const list = normalizeTemplates(templates);
  if (!list.length) return { ops: [], samples: [], skipped: [] };
  const named = { ...settings, shop: clean(settings.shop, 80) || guessShopName(report) };
  const weak = new Map(pagesNeedingMeta(report).map((row) => [row.url, row.reasons.join(" ")]));
  /** @type {TemplateOp[]} */
  const ops = [];
  /** @type {{ pageType: string, field: string, pageUrl: string, before: string, after: string }[]} */
  const samples = [];
  /** @type {{ pageUrl: string, field: string, reason: string }[]} */
  const skipped = [];
  for (const page of (report.pages || []).slice(0, TEMPLATE_LIMITS.scan)) {
    const facts = pageFacts(report, page, named);
    const { view } = facts;
    if (!view.ok || !view.url || view.noindex) continue;
    for (const item of list.filter((entry) => entry.pageType === facts.type)) {
      const issueIds = [templateIssueId(item.pageType, item.field)];
      if (item.field === "alt") {
        const missing = view.images.filter((image) => image.hasAlt === false && !image.decorative);
        missing.forEach((image, index) => {
          const value = renderTemplate(item.template, "alt", facts, { n: missing.length > 1 ? index + 1 : "" });
          if (value) ops.push({ pageUrl: view.url, key: altKey(image.src), value, issueIds });
        });
        continue;
      }
      const current = item.field === "title" ? view.title : view.description;
      const needed = item.replaceExisting || !current || new RegExp(item.field).test(weak.get(view.url) || "");
      const value = renderTemplate(item.template, item.field, facts);
      if (!value) {
        skipped.push({ pageUrl: view.url, field: item.field, reason: "too long or too short after filling in" });
        continue;
      }
      if (samples.filter((sample) => sample.pageType === item.pageType && sample.field === item.field).length < 3)
        samples.push({ pageType: item.pageType, field: item.field, pageUrl: view.url, before: current, after: value });
      if (needed && value !== current) ops.push({ pageUrl: view.url, key: item.field, value, issueIds });
    }
  }
  return { ops, samples, skipped: skipped.slice(0, 50) };
}
