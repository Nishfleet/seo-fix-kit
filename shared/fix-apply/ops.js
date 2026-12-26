/** @typedef {{ pageUrl: string, key: string, value?: unknown, issueIds?: string[] }} FixOp */
/** @typedef {{ pageUrl?: unknown, key?: unknown, value?: unknown, issueIds?: string[] }} FixOpInput */
/** @typedef {{ pageUrl?: unknown, key?: unknown, before?: unknown }} ExpectedRow */
/** @typedef {{ title?: string, canonical?: string, robots?: string, redirect?: string | null, robotsTxt?: string, contentSignal?: string, indexNowKey?: string, jsonLdBlocks?: unknown[], imageAlts?: Record<string, string | null>, links?: Record<string, string>, [field: string]: unknown }} HeadFields */

export const FIELD_KEYS = [
  "title",
  "description",
  "canonical",
  "og:title",
  "og:description",
  "og:image",
  "jsonLd",
  "robots",
  "redirect",
  "robotsTxt",
  "crawlCleanup",
  "indexNowKey",
  "contentSignal"
];

/** @type {Record<string, number>} */
const FIELD_LIMITS = {
  title: 300,
  description: 1000,
  canonical: 2048,
  "og:title": 300,
  "og:description": 1000,
  "og:image": 2048,
  jsonLd: 16000,
  robots: 40,
  redirect: 2048,
  robotsTxt: 32000,
  crawlCleanup: 60,
  indexNowKey: 128,
  contentSignal: 60
};

export const SITE_KEYS = ["robotsTxt", "crawlCleanup", "indexNowKey", "contentSignal"];
export const CONTENT_SIGNALS = ["search", "ai-input", "ai-train"];

/** @param {unknown} [value] */
export function normalizeContentSignal(value = "") {
  /** @type {Record<string, string>} */
  const found = {};
  for (const part of String(value).toLowerCase().split(/[,;]+/)) {
    const match = /^\s*(search|ai-input|ai-train)\s*=\s*(yes|no)\s*$/.exec(part);
    if (!part.trim()) continue;
    if (!match) return "";
    found[match[1]] = match[2];
  }
  return CONTENT_SIGNALS.filter((name) => found[name])
    .map((name) => `${name}=${found[name]}`)
    .join(", ");
}

/** @param {unknown} [text] */
export function robotsContentSignal(text = "") {
  const match = /^\s*content-signal\s*:\s*(.+?)\s*$/im.exec(String(text));
  return match ? normalizeContentSignal(match[1]) : "";
}
export const INDEX_NOW_KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;
export const CRAWL_CLEANUP_FLAGS = ["attachments", "feeds", "replytocom"];
export const siteSettingsUrl = (pageUrl = "") => new URL("/robots.txt", pageUrl).href;

export const ALT_PREFIX = "alt:";
export const ALT_KEYS = "alt:*";
export const isAltKey = (key = "") => String(key).startsWith(ALT_PREFIX);
export const altSource = (key = "") => (isAltKey(key) ? String(key).slice(ALT_PREFIX.length) : "");
const ALT_LIMIT = 250;
export const LINK_PREFIX = "link:";
export const LINK_KEYS = "link:*";
export const isLinkKey = (key = "") => String(key).startsWith(LINK_PREFIX);
export const linkTarget = (key = "") => (isLinkKey(key) ? String(key).slice(LINK_PREFIX.length) : "");
const LINK_TEXT_LIMIT = 120;
const LINK_SENTENCE_LIMIT = 300;

/** @param {unknown} [value] */
export function parseLinkValue(value = "") {
  const text = String(value ?? "");
  const match = /^([^[\]]*)\[([^[\]]+)\]([^[\]]*)$/.exec(text);
  if (!match || !`${match[1]}${match[3]}`.trim()) return { anchor: text, sentence: null };
  const anchor = match[2].trim();
  return { anchor, sentence: { before: match[1], anchor, after: match[3] } };
}

/** @param {unknown} [href]
 * @param {string} [base] */
export function linkHrefKey(href = "", base = "") {
  try {
    const url = new URL(decodeEntities(String(href).trim()), base || undefined);
    if (!/^https?:$/.test(url.protocol)) return "";
    url.hash = "";
    return normalizePageUrl(url.href);
  } catch {
    return "";
  }
}

/** @param {unknown} [html]
 * @param {string} [pageUrl] */
export function readLinks(html = "", pageUrl = "") {
  /** @type {Record<string, string>} */
  const links = {};
  const source = String(html || "").replace(/<!--[\s\S]*?(-->|$)/g, "");
  for (const match of source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = linkHrefKey(attributes(`<a ${match[1]}>`).href || "", pageUrl);
    if (href && links[href] === undefined) links[href] = cleanValue(decodeEntities(stripTags(match[2])));
  }
  return links;
}

/** @param {unknown} [src]
 * @param {string} [base] */
export function imageSrcKey(src = "", base = "") {
  try {
    const url = new URL(decodeEntities(String(src).trim()), base || undefined);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    return url.href;
  } catch {
    return "";
  }
}

/** @param {unknown} [html]
 * @param {string} [pageUrl] */
export function readImageAlts(html = "", pageUrl = "") {
  /** @type {Record<string, string | null>} */
  const alts = {};
  const source = String(html || "").replace(/<!--[\s\S]*?(-->|$)/g, "");
  for (const tag of source.match(/<img\b[^>]*>/gi) || []) {
    const attrs = attributes(tag);
    const key = imageSrcKey(attrs.src || "", pageUrl);
    if (key && alts[key] === undefined) alts[key] = attrs.alt === undefined ? null : cleanValue(attrs.alt);
  }
  return alts;
}

const URL_FIELDS = new Set(["canonical", "og:image", "redirect"]);
const META_NAME_FIELDS = { description: "description", robots: "robots" };
const META_PROPERTY_FIELDS = { "og:title": "og:title", "og:description": "og:description", "og:image": "og:image" };

/** @type {Record<string, string>} */
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** @param {unknown} [value] */
export function decodeEntities(value = "") {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === "#") {
      const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function attributes(tag = "") {
  /** @type {Record<string, string>} */
  const attrs = {};
  for (const match of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    attrs[match[1].toLowerCase()] = decodeEntities(match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/** @param {unknown} [value]
 * @returns {string} the text without its tags; a lone < or > is kept */
export function stripTags(value = "") {
  const text = String(value);
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "<" && /[a-zA-Z/!]/.test(text[index + 1] || "")) {
      const end = text.indexOf(">", index + 2);
      if (end !== -1) index = end;
    } else out += text[index];
  }
  return out === text ? out : stripTags(out);
}

/** @param {unknown} [value] */
const cleanValue = (value = "") =>
  String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} [value] */
export function normalizeRobotsTxt(value = "") {
  const text = String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .trim();
  return text ? `${text}\n` : "";
}

export function blocksGooglebotRoot(text = "") {
  /** @typedef {{ agents: string[], rules: { field: string, value: string }[] }} RobotsGroup */
  /** @type {RobotsGroup[]} */
  const groups = [];
  /** @type {RobotsGroup | null} */
  let current = null;
  for (const raw of String(text).split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === "user-agent") {
      if (!current || current.rules.length) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
    } else if (current && (field === "allow" || field === "disallow")) current.rules.push({ field, value });
  }
  const named = groups.filter((group) => group.agents.some((agent) => agent === "googlebot"));
  const rules = (named.length ? named : groups.filter((group) => group.agents.includes("*"))).flatMap(
    (group) => group.rules
  );
  /** @param {string} value */
  const root = (value) => value === "/" || value === "/*" || value === "/*$";
  return (
    rules.some((rule) => rule.field === "disallow" && root(rule.value)) &&
    !rules.some((rule) => rule.field === "allow" && root(rule.value))
  );
}

/** @param {unknown} [value] */
export function normalizeCrawlCleanup(value = "") {
  const tokens = String(value ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (tokens.some((token) => !CRAWL_CLEANUP_FLAGS.includes(token))) return "";
  return CRAWL_CLEANUP_FLAGS.filter((flag) => tokens.includes(flag)).join(", ");
}

/** @param {unknown} [value] */
export function normalizeRobots(value = "") {
  const tokens = new Set(
    String(value)
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean)
  );
  if ([...tokens].some((token) => !["index", "noindex", "follow", "nofollow", "all", "none"].includes(token)))
    return "";
  if (tokens.has("none")) return "noindex, nofollow";
  return `${tokens.has("noindex") ? "noindex" : "index"}, ${tokens.has("nofollow") ? "nofollow" : "follow"}`;
}

/** @param {unknown} [html]
 * @param {string} [pageUrl]
 * @returns {HeadFields} */
export function readHeadFields(html = "", pageUrl = "") {
  const source = String(html || "").replace(/<!--[\s\S]*?(-->|$)/g, "");
  const head = source.split(/<\/head\s*>/i)[0];
  /** @type {HeadFields} */
  const fields = {};
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (title) fields.title = cleanValue(decodeEntities(title[1]));
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const attrs = attributes(tag);
    const name = (attrs.name || "").toLowerCase();
    const property = (attrs.property || "").toLowerCase();
    for (const [key, metaName] of Object.entries(META_NAME_FIELDS)) {
      if (name === metaName && fields[key] === undefined) fields[key] = cleanValue(attrs.content || "");
    }
    for (const [key, metaProperty] of Object.entries(META_PROPERTY_FIELDS)) {
      if (property === metaProperty && fields[key] === undefined) fields[key] = cleanValue(attrs.content || "");
    }
  }
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) {
    const attrs = attributes(tag);
    if ((attrs.rel || "").toLowerCase().split(/\s+/).includes("canonical") && fields.canonical === undefined) {
      fields.canonical = cleanValue(attrs.href || "");
    }
  }
  const jsonLd = [];
  for (const match of source.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi
  )) {
    const parsed = parseJsonLd(match[1]);
    if (parsed !== null) jsonLd.push(parsed);
  }
  for (const tag of source.match(/<script\b[^>]*\bdata-sfk-jsonld\s*=[^>]*>/gi) || []) {
    const parsed = parseJsonLd(attributes(tag)["data-sfk-jsonld"] || "");
    if (parsed !== null) jsonLd.push(parsed);
  }
  if (jsonLd.length) fields.jsonLdBlocks = jsonLd;
  if (pageUrl) {
    fields.imageAlts = readImageAlts(source, pageUrl);
    fields.links = readLinks(source, pageUrl);
  }
  return fields;
}

/** @param {unknown} [text]
 * @returns {unknown} */
function parseJsonLd(text = "") {
  try {
    return JSON.parse(String(text).trim());
  } catch {
    return null;
  }
}

/** @param {unknown} [value] a JSON-LD string or parsed value */
export function canonicalJsonLd(value = "") {
  const parsed = typeof value === "string" ? parseJsonLd(value) : value;
  if (parsed === null || typeof parsed !== "object") return "";
  return JSON.stringify(parsed);
}

/** @param {unknown} value
 * @returns {value is Record<string, unknown>} */
const isJsonNode = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** @param {unknown} value
 * @returns {string} */
function sortedJson(value) {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (!isJsonNode(value)) return JSON.stringify(value);
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${sortedJson(value[key])}`).join(",")}}`;
}

/** @param {unknown} value a JSON-LD string or parsed value */
function jsonLdNodeKeys(value) {
  const parsed = typeof value === "string" ? parseJsonLd(value) : value;
  /** @type {string[]} */
  const nodes = [];
  /** @param {unknown} node */
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isJsonNode(node)) return;
    const rest = Object.fromEntries(
      Object.entries(node).filter(([key]) => key !== "@context" && key !== "@index" && key !== "@graph")
    );
    if (Array.isArray(node["@graph"])) node["@graph"].forEach(walk);
    if (!Array.isArray(node["@graph"]) || Object.keys(rest).length) nodes.push(sortedJson(rest));
  };
  walk(parsed);
  return nodes;
}

/** @param {unknown} expected
 * @param {unknown[]} [blocks] */
export function jsonLdLiveMatches(expected, blocks = []) {
  const want = canonicalJsonLd(expected);
  if (blocks.some((block) => canonicalJsonLd(block) === want)) return true;
  const wanted = jsonLdNodeKeys(expected);
  if (!wanted.length) return false;
  const live = new Set(blocks.flatMap(jsonLdNodeKeys));
  return wanted.every((node) => live.has(node));
}

const PLACEHOLDER_VALUE = /^\[[^\]]+\]$/;

/** @param {unknown} [snippet]
 * @returns {Record<string, unknown>} */
export function fieldsFromSnippet(snippet = "") {
  const text = String(snippet || "");
  if (!text.trim()) return {};
  const fields = readHeadFields(`<head>${text}</head>`);
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const key of ["title", "description", "canonical", "og:title", "og:description"]) {
    if (fields[key] && !PLACEHOLDER_VALUE.test(/** @type {string} */ (fields[key]))) out[key] = fields[key];
  }
  const placeholderImage = /no working og:image/i.test(text);
  if (fields["og:image"] && !placeholderImage) out["og:image"] = fields["og:image"];
  if (fields.jsonLdBlocks?.length === 1) out.jsonLd = canonicalJsonLd(fields.jsonLdBlocks[0]);
  return out;
}

/** @param {({ pageUrl?: unknown, snippet?: unknown, issueId?: unknown } | null | undefined)[] | null} [items] */
export function opsFromRepairItems(items = []) {
  /** @type {FixOp[]} */
  const ops = [];
  for (const item of items || []) {
    const pageUrl = String(item?.pageUrl || "").trim();
    if (!pageUrl) continue;
    for (const [key, value] of Object.entries(fieldsFromSnippet(item?.snippet))) {
      ops.push({ pageUrl, key, value, issueIds: [String(item?.issueId || "")].filter(Boolean) });
    }
  }
  return mergeOps(ops);
}

/** @param {{ pageUrl?: unknown, key?: unknown }} op */
export function opKey(op) {
  return `${normalizePageUrl(op.pageUrl)}\u0000${op.key}`;
}

/** @param {ExpectedRow[] | Record<string, unknown> | null | undefined} expected
 * @returns {{ label: string, pageUrl?: unknown, key?: unknown, before: unknown }[]} */
function expectedEntries(expected) {
  if (Array.isArray(expected))
    return expected.map((row) => ({
      label: `${row?.pageUrl ?? ""} ${row?.key ?? ""}`.trim(),
      pageUrl: row?.pageUrl,
      key: row?.key,
      before: row?.before ?? null
    }));
  return Object.entries(expected || {}).map(([name, before]) => {
    const split = name.indexOf("\u0000");
    return split < 0
      ? { label: name, key: name, before }
      : { label: name.replace("\u0000", " "), pageUrl: name.slice(0, split), key: name.slice(split + 1), before };
  });
}

/** @param {ExpectedRow[] | Record<string, unknown> | null | undefined} expected the before values the caller saw, as preview rows or a map keyed by op
 * @param {FixOp[]} [ops] */
export function expectedBeforeByOp(expected, ops = []) {
  /** @type {Map<string, unknown>} */
  const byOp = new Map();
  /** @type {string[]} */
  const unknown = [];
  /** @type {string[]} */
  const ambiguous = [];
  const known = new Set(ops.map(opKey));
  for (const entry of expectedEntries(expected)) {
    if (entry.pageUrl !== undefined) {
      const key = typeof entry.pageUrl === "string" ? opKey({ pageUrl: entry.pageUrl, key: entry.key }) : "";
      if (known.has(key)) byOp.set(key, entry.before);
      else unknown.push(entry.label);
      continue;
    }
    const matches = ops.filter((op) => op.key === entry.key);
    if (matches.length === 1) byOp.set(opKey(matches[0]), entry.before);
    else (matches.length ? ambiguous : unknown).push(entry.label);
  }
  if (!unknown.length && !ambiguous.length) return { ok: true, byOp };
  const error = unknown.length
    ? `expectedBefore names ${unknown.length === 1 ? "a field" : "fields"} that none of the ops change: ${unknown.join(", ")}. Send the pageUrl, key and before value of the preview rows you are applying, and nothing else.`
    : `expectedBefore names ${ambiguous.join(", ")}, which more than one op changes. Send a list of { pageUrl, key, before } rows instead.`;
  return { ok: false, error, unknownKeys: [...unknown, ...ambiguous] };
}

/** @param {FixOp[]} [ops] */
export function mergeOps(ops = []) {
  /** @type {Map<string, FixOp>} */
  const byKey = new Map();
  for (const op of ops) {
    const key = opKey(op);
    const previous = byKey.get(key);
    const issueIds = [...new Set([...(previous?.issueIds || []), ...(op.issueIds || [])])];
    byKey.set(key, { ...op, pageUrl: normalizePageUrl(op.pageUrl), issueIds });
  }
  return [...byKey.values()];
}

/** @param {unknown} [value] */
export function normalizePageUrl(value = "") {
  try {
    const url = new URL(String(value).trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    return url.href;
  } catch {
    return "";
  }
}

/** @param {string} [value] a URL or bare host name */
export function comparableHost(value = "") {
  try {
    return new URL(String(value).includes("://") ? value : `https://${value}`).hostname
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** @param {FixOpInput} [op]
 * @param {string} [siteHost] */
export function validateOp(op = {}, siteHost = "") {
  let key = String(op.key || "");
  if (!FIELD_KEYS.includes(key) && !isAltKey(key) && !isLinkKey(key))
    return { ok: false, error: `Unknown field "${key}".` };
  const pageUrl = normalizePageUrl(op.pageUrl);
  if (!pageUrl || !/^https?:$/.test(new URL(pageUrl).protocol)) return { ok: false, error: "Page URL is not valid." };
  if (siteHost && comparableHost(pageUrl) !== comparableHost(siteHost)) {
    return { ok: false, error: "That page is not on the connected site." };
  }
  if (isAltKey(key)) {
    const src = imageSrcKey(altSource(key), pageUrl);
    if (!/^https?:/.test(src)) return { ok: false, error: "The image address is not valid." };
    key = `${ALT_PREFIX}${src}`;
    if (op.value === null) return { ok: true, op: { ...op, key, pageUrl, value: null } };
    const alt = cleanValue(stripTags(op.value ?? ""));
    if (alt.length > ALT_LIMIT) return { ok: false, error: `The new alt text is longer than ${ALT_LIMIT} characters.` };
    return { ok: true, op: { ...op, key, pageUrl, value: alt } };
  }
  if (isLinkKey(key)) {
    const target = linkHrefKey(linkTarget(key), pageUrl);
    if (!target || comparableHost(target) !== comparableHost(pageUrl))
      return { ok: false, error: "An internal link must point to a page on the same site." };
    if (target === pageUrl) return { ok: false, error: "A page cannot link to itself." };
    key = `${LINK_PREFIX}${target}`;
    if (op.value === null) return { ok: true, op: { ...op, key, pageUrl, value: null } };
    const value = cleanValue(stripTags(op.value ?? ""));
    const { anchor, sentence } = parseLinkValue(value);
    if (!anchor.trim()) return { ok: false, error: "The link text is empty." };
    if (anchor.length > LINK_TEXT_LIMIT)
      return { ok: false, error: `The link text is longer than ${LINK_TEXT_LIMIT} characters.` };
    if (sentence && value.length > LINK_SENTENCE_LIMIT)
      return { ok: false, error: `The sentence is longer than ${LINK_SENTENCE_LIMIT} characters.` };
    return { ok: true, op: { ...op, key, pageUrl, value } };
  }
  if (SITE_KEYS.includes(key) && new URL(pageUrl).pathname !== "/robots.txt")
    return { ok: false, error: "Site settings are set on the site's /robots.txt address." };
  if (op.value === null) return { ok: true, op: { ...op, key, pageUrl, value: null } };
  if (key === "robotsTxt") {
    const text = normalizeRobotsTxt(op.value);
    if (!text) return { ok: false, error: "The new robots.txt is empty." };
    if (text.length > FIELD_LIMITS.robotsTxt)
      return { ok: false, error: `The new robots.txt is longer than ${FIELD_LIMITS.robotsTxt} characters.` };
    if (blocksGooglebotRoot(text))
      return {
        ok: false,
        error: "This robots.txt would stop Google from crawling the whole site, so it was not applied."
      };
    return { ok: true, op: { ...op, key, pageUrl, value: text } };
  }
  if (key === "contentSignal") {
    const value = normalizeContentSignal(op.value);
    if (!value) return { ok: false, error: "Content signals take search, ai-input and ai-train, each =yes or =no." };
    return { ok: true, op: { ...op, key, pageUrl, value } };
  }
  if (key === "indexNowKey") {
    const value = String(op.value ?? "").trim();
    if (!INDEX_NOW_KEY_PATTERN.test(value))
      return { ok: false, error: "An IndexNow key is 8 to 128 letters, numbers or dashes." };
    return { ok: true, op: { ...op, key, pageUrl, value } };
  }
  if (key === "crawlCleanup") {
    const flags = normalizeCrawlCleanup(op.value);
    if (!flags) return { ok: false, error: "Crawl cleanup takes attachments, feeds and replytocom." };
    return { ok: true, op: { ...op, key, pageUrl, value: flags } };
  }
  let value = key === "jsonLd" ? String(op.value ?? "").trim() : cleanValue(stripTags(op.value ?? ""));
  if (!value) return { ok: false, error: `The new ${fieldLabel(key)} is empty.` };
  if (value.length > FIELD_LIMITS[key]) {
    return { ok: false, error: `The new ${fieldLabel(key)} is longer than ${FIELD_LIMITS[key]} characters.` };
  }
  if (URL_FIELDS.has(key)) {
    let parsed;
    try {
      parsed = new URL(value, pageUrl);
    } catch {
      return { ok: false, error: `The new ${fieldLabel(key)} is not a URL.` };
    }
    if (!/^https?:$/.test(parsed.protocol)) return { ok: false, error: `The new ${fieldLabel(key)} must be http(s).` };
    if (key === "canonical" && comparableHost(parsed.href) !== comparableHost(pageUrl)) {
      return { ok: false, error: "A canonical URL must stay on the same site." };
    }
    value = parsed.href;
  }
  if (key === "jsonLd") {
    value = canonicalJsonLd(value);
    if (!value) return { ok: false, error: "The structured data is not valid JSON." };
  }
  if (key === "robots") {
    value = normalizeRobots(value);
    if (!value) return { ok: false, error: "Robots must be made of index or noindex, and follow or nofollow." };
  }
  if (key === "redirect") {
    if (comparableHost(value) !== comparableHost(pageUrl))
      return { ok: false, error: "A redirect must point to a page on the same site." };
    if (normalizePageUrl(value) === pageUrl) return { ok: false, error: "A page cannot redirect to itself." };
  }
  return { ok: true, op: { ...op, key, pageUrl, value } };
}

export function fieldLabel(key = "") {
  if (isAltKey(key)) return "image alt text";
  if (isLinkKey(key)) {
    try {
      return `link to ${new URL(linkTarget(key)).pathname}`;
    } catch {
      return "internal link";
    }
  }
  return (
    /** @type {Record<string, string>} */ ({
      title: "title",
      description: "meta description",
      canonical: "canonical URL",
      "og:title": "social share title",
      "og:description": "social share description",
      "og:image": "social share image",
      jsonLd: "structured data",
      robots: "robots (index and follow)",
      redirect: "redirect",
      robotsTxt: "robots.txt",
      crawlCleanup: "WordPress crawl cleanup",
      indexNowKey: "IndexNow key file",
      contentSignal: "content signals (AI use)"
    })[key] || key
  );
}

/** @param {string} key
 * @param {unknown} a
 * @param {unknown} b */
export function sameFieldValue(key, a, b) {
  const left = a ?? null;
  const right = b ?? null;
  if (left === null || right === null) return left === right;
  if (isLinkKey(key)) return true;
  if (key === "jsonLd") return canonicalJsonLd(left) === canonicalJsonLd(right);
  if (key === "robotsTxt") return normalizeRobotsTxt(left) === normalizeRobotsTxt(right);
  if (key === "crawlCleanup") return normalizeCrawlCleanup(left) === normalizeCrawlCleanup(right);
  if (key === "contentSignal") return normalizeContentSignal(left) === normalizeContentSignal(right);
  return cleanValue(left) === cleanValue(right);
}

/** @param {string} key
 * @param {unknown} expected the value the fix wrote, or null when it removed the field
 * @param {HeadFields} [liveFields] what the live page shows now */
export function liveFieldMatches(key, expected, liveFields = {}) {
  if (isAltKey(key)) {
    const live = liveFields.imageAlts?.[altSource(key)];
    if (live === undefined) return false;
    return expected === null ? live === null : cleanValue(live ?? "") === cleanValue(expected);
  }
  if (isLinkKey(key)) {
    const live = liveFields.links?.[linkTarget(key)];
    return expected === null ? live === undefined : live !== undefined;
  }
  if (key === "jsonLd") return jsonLdLiveMatches(expected, liveFields.jsonLdBlocks || []);
  if (key === "redirect") {
    if (liveFields.redirect === undefined) return false;
    return expected === null
      ? !liveFields.redirect
      : normalizePageUrl(liveFields.redirect) === normalizePageUrl(expected);
  }
  if (key === "robotsTxt") {
    if (liveFields.robotsTxt === undefined) return false;
    return expected === null || normalizeRobotsTxt(liveFields.robotsTxt) === normalizeRobotsTxt(expected);
  }
  if (key === "crawlCleanup") return true;
  if (key === "contentSignal") {
    if (liveFields.contentSignal === undefined) return false;
    return expected === null
      ? !liveFields.contentSignal
      : liveFields.contentSignal === normalizeContentSignal(expected);
  }
  if (key === "indexNowKey") {
    if (liveFields.indexNowKey === undefined) return false;
    return expected === null || liveFields.indexNowKey === expected;
  }
  if (key === "robots") {
    const live = normalizeRobots(liveFields.robots || "index, follow");
    return (
      live === (expected === null ? "index, follow" : normalizeRobots(expected)) ||
      (expected === null && !liveFields.robots)
    );
  }
  if (expected === null) return liveFields[key] === undefined || liveFields[key] === "";
  if (key === "canonical" || key === "og:image") {
    return normalizePageUrl(liveFields[key] || "") === normalizePageUrl(expected);
  }
  if (key === "title" && liveFields.title) {
    const want = cleanValue(expected);
    const live = cleanValue(liveFields.title);
    return live === want || (live.startsWith(want) && /^\s*[-|–—:·•]/.test(live.slice(want.length)));
  }
  return sameFieldValue(key, expected, liveFields[key] ?? null);
}

/** @param {string} message
 * @returns {Error & { code: string }} the error an adapter's write throws, before writing anything, when the platform's version check says the page changed since it was read */
export const versionConflict = (message) => Object.assign(new Error(message), { code: "CMS_VERSION_CONFLICT" });

/** @param {unknown} error */
export const isVersionConflict = (error) =>
  /** @type {{ code?: unknown } | null | undefined} */ (error)?.code === "CMS_VERSION_CONFLICT";
