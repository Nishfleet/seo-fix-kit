const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr"
]);
/** @typedef {{ [property: string]: InlineValue }} InlineItem */
/** @typedef {string | InlineItem | (string | InlineItem)[]} InlineValue */
/** @typedef {{ tag: string, props: string[], parent: InlineItem | null, item?: InlineItem, text?: string }} OpenTag */

/** @type {Record<string, string>} */
const URL_VALUE = { a: "href", area: "href", link: "href", img: "src", audio: "src", video: "src", source: "src" };
/** @type {Record<string, string>} */
const URL_VALUE_MORE = { iframe: "src", embed: "src", object: "data", track: "src" };
const MAX_ITEMS = 20;
const MAX_TAGS = 40_000;

const decode = (value = "") =>
  String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");

function attributes(source = "") {
  /** @type {Record<string, string>} */
  const attrs = {};
  for (const match of source.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const name = match[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = decode(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

const shortNames = (value = "") =>
  String(value)
    .split(/\s+/)
    .filter(Boolean)
    .map((item) => item.replace(/^https?:\/\/schema\.org\//i, "").replace(/^schema:/i, ""));

/** @param {InlineItem | null} item
 * @param {string} name
 * @param {string | InlineItem} value */
function addValue(item, name, value) {
  if (!name || item === null) return;
  if (!(name in item)) item[name] = value;
  else if (Array.isArray(item[name])) item[name].push(value);
  else item[name] = [item[name], value];
}

/** @param {string} html
 * @param {"microdata" | "rdfa"} mode */
function parse(html, mode) {
  const typeAttr = mode === "microdata" ? "itemtype" : "typeof";
  const propAttr = mode === "microdata" ? "itemprop" : "property";
  /** @type {InlineItem[]} */
  const roots = [];
  /** @type {OpenTag[]} */
  const stack = [];
  /** @returns {InlineItem | null} */
  const currentItem = () => {
    for (let index = stack.length - 1; index >= 0; index -= 1)
      if (stack[index].item) return /** @type {InlineItem} */ (stack[index].item);
    return null;
  };
  let tags = 0;
  for (const match of String(html).matchAll(
    /<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/gi
  )) {
    if (match[0].startsWith("<!--") || match[1]) continue;
    if (match[5] !== undefined) {
      for (const frame of stack) if (frame.text !== undefined) frame.text += match[5];
      continue;
    }
    tags += 1;
    if (tags > MAX_TAGS) break;
    const tag = match[3].toLowerCase();
    if (match[2]) {
      const at = stack.map((frame) => frame.tag).lastIndexOf(tag);
      if (at < 0) continue;
      for (const frame of stack.splice(at).reverse()) close(frame);
      continue;
    }
    const attrs = attributes(match[4]);
    const props = attrs[propAttr] !== undefined ? shortNames(attrs[propAttr]) : [];
    const scope = mode === "microdata" ? "itemscope" in attrs : attrs.typeof !== undefined;
    const parent = currentItem();
    /** @type {OpenTag} */
    const frame = { tag, props, parent };
    if (scope) {
      frame.item = {};
      const types = shortNames(attrs[typeAttr] || "");
      if (types.length) frame.item["@type"] = types.length === 1 ? types[0] : types;
      if (props.length && parent) for (const prop of props) addValue(parent, prop, frame.item);
      else if (!parent && roots.length < MAX_ITEMS) roots.push(frame.item);
    } else if (props.length && parent) {
      const value =
        attrs.content ??
        (attrs[URL_VALUE[tag]] || attrs[URL_VALUE_MORE[tag]]) ??
        (tag === "time" ? attrs.datetime : undefined) ??
        (tag === "data" || tag === "meter" ? attrs.value : undefined) ??
        (mode === "rdfa" ? (attrs.resource ?? attrs.href ?? attrs.src) : undefined);
      if (value !== undefined) for (const prop of props) addValue(parent, prop, value);
      else frame.text = "";
    }
    if (VOID.has(tag) || /\/\s*$/.test(match[4])) close(frame);
    else stack.push(frame);
  }
  for (const frame of stack.reverse()) close(frame);
  return roots.filter((item) => item["@type"]);

  /** @param {OpenTag} frame */
  function close(frame) {
    if (frame.text === undefined || !frame.parent) return;
    const text = decode(frame.text).replace(/\s+/g, " ").trim();
    for (const prop of frame.props) addValue(frame.parent, prop, text);
  }
}

export function microdataItems(html = "") {
  return /\bitemscope\b/i.test(html) ? parse(html, "microdata") : [];
}

export function rdfaItems(html = "") {
  return /\btypeof\s*=/i.test(html) ? parse(html, "rdfa") : [];
}

export function inlineSchemaJson(html = "") {
  return [
    ...microdataItems(html).map((item) => ({ format: "microdata", text: JSON.stringify(item).slice(0, 50_000) })),
    ...rdfaItems(html).map((item) => ({ format: "RDFa", text: JSON.stringify(item).slice(0, 50_000) }))
  ].slice(0, MAX_ITEMS);
}
