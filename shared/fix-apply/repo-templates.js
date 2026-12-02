import {
  canonicalJsonLd,
  decodeEntities,
  fieldLabel,
  liveFieldMatches,
  readHeadFields,
  sameFieldValue
} from "./ops.js";

export const MAX_TEMPLATE_FILES = 30;
export const MAX_TEMPLATE_BYTES = 512 * 1024;

const HTML_ROOTS = ["", "public/", "static/", "docs/", "site/"];
const NEXT_APP_DIRS = ["app/", "src/app/"];
const NEXT_PAGE = /^page\.(tsx|jsx|ts|js)$/;
const NOT_STATIC_HTML = [
  "next",
  "astro",
  "gatsby",
  "nuxt",
  "@sveltejs/kit",
  "@remix-run/react",
  "@remix-run/node",
  "react-router",
  "@angular/core",
  "react-scripts",
  "@docusaurus/core",
  "vitepress"
];
const TEMPLATE_SYNTAX = /\{\{|\{%|<%|<\?|\$\{|\{#/;
const HTML_KEYS = new Set(["title", "description", "canonical", "og:title", "og:description", "og:image", "jsonLd"]);
const NEXT_KEYS = new Set(["title", "description", "canonical", "og:title", "og:description", "jsonLd"]);

const ignoredPath = (path) => /(^|\/)(node_modules|\.next|dist|build|out|_site|\.git)\//.test(path);

function dependencies(packageJson) {
  if (!packageJson || typeof packageJson !== "object") return new Set();
  return new Set(
    ["dependencies", "devDependencies"].flatMap((key) =>
      packageJson[key] && typeof packageJson[key] === "object" ? Object.keys(packageJson[key]) : []
    )
  );
}

function routeOf(pageUrl) {
  try {
    const url = new URL(pageUrl);
    if (url.search) return null;
    const path = decodeURIComponent(url.pathname);
    if (path.includes("..") || path.includes("\\") || path.includes("\0")) return null;
    return path;
  } catch {
    return null;
  }
}

function nextRoutes(paths) {
  const routes = new Map();
  for (const path of paths) {
    if (ignoredPath(path)) continue;
    const dir = NEXT_APP_DIRS.find((prefix) => path.startsWith(prefix));
    if (!dir) continue;
    const parts = path.slice(dir.length).split("/");
    if (!NEXT_PAGE.test(parts.pop())) continue;
    if (parts.some((part) => /^[[@_]/.test(part) || part.startsWith("(."))) continue;
    const route = `/${parts.filter((part) => !/^\(.*\)$/.test(part)).join("/")}`;
    routes.set(route, [...(routes.get(route) || []), path]);
  }
  return routes;
}

/** @param {string} pageUrl
 * @param {{ paths: Set<string>, packageJson?: unknown, nextRoutes?: Map<string, string[]> }} repo
 * @returns {{ path: string, kind: "html" | "next" } | { reason: string }}
 */
export function templateFor(pageUrl, repo) {
  const route = routeOf(pageUrl);
  if (route === null) return { reason: "Pages with a query string can't be matched to one template." };
  const deps = dependencies(repo.packageJson);
  const found = [];
  if (deps.has("next")) {
    const trimmed = route.length > 1 ? route.replace(/\/+$/, "") : route;
    for (const path of (repo.nextRoutes || nextRoutes(repo.paths)).get(trimmed) || [])
      found.push({ path, kind: "next" });
  } else if (![...NOT_STATIC_HTML].some((name) => deps.has(name))) {
    const slug = route.replace(/^\/+/, "");
    const names = !slug
      ? ["index.html"]
      : /\.html?$/i.test(slug)
        ? [slug]
        : slug.endsWith("/")
          ? [`${slug}index.html`]
          : [`${slug}.html`, `${slug}/index.html`];
    for (const root of HTML_ROOTS) {
      for (const name of names)
        if (repo.paths.has(`${root}${name}`)) found.push({ path: `${root}${name}`, kind: "html" });
    }
  }
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    return { reason: `More than one file could be this page (${found.map((entry) => entry.path).join(", ")}).` };
  }
  return { reason: "No template for this page was found in the repository." };
}

/** @param {{ pageUrl: string }[]} ops
 * @param {{ paths: Iterable<string>, truncated?: boolean, packageJson?: unknown }} repo
 */
export function templatePathsToRead(ops, repo) {
  if (repo.truncated) return [];
  const paths = new Set(repo.paths);
  const context = { paths, packageJson: repo.packageJson, nextRoutes: nextRoutes(paths) };
  const wanted = new Set();
  for (const op of ops) {
    const found = templateFor(op.pageUrl, context);
    if (found.path) wanted.add(found.path);
  }
  return [...wanted].slice(0, MAX_TEMPLATE_FILES);
}

const escapeText = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value) => escapeText(value).replace(/"/g, "&quot;");

function maskComments(text) {
  return text.replace(/<!--[\s\S]*?(-->|$)/g, (match) => " ".repeat(match.length));
}

function tagAttributes(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    attrs[match[1].toLowerCase()] = {
      value: decodeEntities(match[3] ?? match[4] ?? match[5] ?? ""),
      start: match.index,
      end: match.index + match[0].length,
      name: match[1]
    };
  }
  return attrs;
}

function lineIndent(text, index) {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))[0];
}

function htmlHead(source) {
  const masked = maskComments(source);
  const opens = [...masked.matchAll(/<head(\s[^>]*)?>/gi)];
  const closes = [...masked.matchAll(/<\/head\s*>/gi)];
  if (opens.length !== 1 || closes.length !== 1) return null;
  const start = opens[0].index + opens[0][0].length;
  const end = closes[0].index;
  if (end < start) return null;
  return { start, end, masked };
}

function insertIntoHead(source, head, markup) {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const children = /<[a-zA-Z]/.exec(head.masked.slice(head.start, head.end));
  const closeIndent = lineIndent(source, head.end);
  const indent = children ? lineIndent(source, head.start + children.index) : `${closeIndent}  `;
  const before = source.slice(0, head.end);
  const trimmed = before.replace(/[ \t]*$/, "");
  const lead = trimmed.endsWith("\n") ? "" : newline;
  return `${trimmed}${lead}${indent}${markup}${newline}${closeIndent}${source.slice(head.end)}`;
}

function metaTags(source, head, match) {
  const found = [];
  for (const tag of head.masked.slice(head.start, head.end).matchAll(/<(meta|link)\b[^>]*>/gi)) {
    const start = head.start + tag.index;
    const text = source.slice(start, start + tag[0].length);
    const attrs = tagAttributes(text);
    if (match(tag[1].toLowerCase(), attrs)) found.push({ start, text, attrs });
  }
  return found;
}

function selfClosing(head) {
  return /<(meta|link)\b[^>]*\/>/i.test(head.masked.slice(head.start, head.end));
}

function replaceAttr(tag, attr, value) {
  return `${tag.text.slice(0, attr.start)}${attr.name}="${escapeAttr(value)}"${tag.text.slice(attr.end)}`;
}

const HTML_TAGS = {
  description: { element: "meta", attr: "name", name: "description", valueAttr: "content" },
  "og:title": { element: "meta", attr: "property", name: "og:title", valueAttr: "content" },
  "og:description": { element: "meta", attr: "property", name: "og:description", valueAttr: "content" },
  "og:image": { element: "meta", attr: "property", name: "og:image", valueAttr: "content" },
  canonical: { element: "link", attr: "rel", name: "canonical", valueAttr: "href" }
};

function topLevelType(value) {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) return value.map(topLevelType).filter(Boolean).sort().join(",");
  if (Array.isArray(value["@graph"])) return value["@graph"].map(topLevelType).filter(Boolean).sort().join(",");
  return Array.isArray(value["@type"]) ? value["@type"].join(",") : String(value["@type"] || "");
}

/** @returns {{ source: string } | { reason: string }} */
export function editHtml(source, key, value) {
  if (!HTML_KEYS.has(key)) return { reason: `The ${fieldLabel(key)} can't be edited in a template.` };
  if (/^\uFEFF?---\r?\n/.test(source)) return { reason: "This file has front matter, so its tags come from a layout." };
  const head = htmlHead(source);
  if (!head) return { reason: "The file doesn't have exactly one <head>." };
  if (TEMPLATE_SYNTAX.test(source.slice(head.start, head.end))) {
    return { reason: "The <head> uses template tags, so it may serve more than one page." };
  }
  if (/<div\b[^>]*\bid\s*=\s*["'](root|app|__next|svelte)["'][^>]*>\s*<\/div>/i.test(head.masked)) {
    return { reason: "This file is the app shell for every route, so a per-page change would leak to all pages." };
  }
  const close = selfClosing(head) ? " />" : ">";

  if (key === "title") {
    const titles = [...head.masked.slice(head.start, head.end).matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)];
    if (titles.length > 1) return { reason: "The page has more than one <title>." };
    if (titles.length === 1) {
      const match = titles[0];
      const innerStart = head.start + match.index + match[0].indexOf(">") + 1;
      const innerEnd = innerStart + match[1].length;
      return { source: `${source.slice(0, innerStart)}${escapeText(value)}${source.slice(innerEnd)}` };
    }
    return { source: insertIntoHead(source, head, `<title>${escapeText(value)}</title>`) };
  }

  if (key === "jsonLd") {
    const blocks = readHeadFields(source).jsonLdBlocks || [];
    const want = canonicalJsonLd(value);
    if (blocks.some((block) => canonicalJsonLd(block) === want)) return { source };
    const type = topLevelType(JSON.parse(want));
    if (type && blocks.some((block) => topLevelType(block) === type)) {
      return { reason: `The page already has ${type} structured data; merge the new block by hand.` };
    }
    if (/<script\b[^>]*application\/ld\+json/i.test(maskComments(source)) && !blocks.length) {
      return { reason: "The page has structured data that isn't valid JSON." };
    }
    const json = want.replace(/</g, "\\u003c");
    return { source: insertIntoHead(source, head, `<script type="application/ld+json">${json}</script>`) };
  }

  const spec = HTML_TAGS[key];
  const tags = metaTags(source, head, (element, attrs) => {
    if (element !== spec.element) return false;
    const marker = (attrs[spec.attr]?.value || "").toLowerCase();
    return spec.attr === "rel" ? marker.split(/\s+/).includes(spec.name) : marker === spec.name;
  });
  if (tags.length > 1) return { reason: `The page has more than one ${fieldLabel(key)} tag.` };
  if (tags.length === 1) {
    const tag = tags[0];
    const attr = tag.attrs[spec.valueAttr];
    if (!attr) return { reason: `The ${fieldLabel(key)} tag has no ${spec.valueAttr} attribute.` };
    const edited = replaceAttr(tag, attr, value);
    return { source: `${source.slice(0, tag.start)}${edited}${source.slice(tag.start + tag.text.length)}` };
  }
  const markup = `<${spec.element} ${spec.attr}="${spec.name}" ${spec.valueAttr}="${escapeAttr(value)}"${close}`;
  return { source: insertIntoHead(source, head, markup) };
}

export function maskJs(source, from = 0, to = source.length) {
  const out = source.slice(from, to).split("");
  let index = from;
  const blank = (start, end) => {
    for (let at = start; at < end && at < to; at += 1) if (out[at - from] !== "\n") out[at - from] = " ";
  };
  while (index < to) {
    const char = source[index];
    const next = source[index + 1];
    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      const stop = end === -1 ? to : end;
      blank(index, stop);
      index = stop;
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? to : end + 2;
      blank(index, stop);
      index = stop;
    } else if (char === '"' || char === "'" || char === "`") {
      let at = index + 1;
      while (at < to && source[at] !== char) {
        if (source[at] === "\\") at += 1;
        else if (char !== "`" && source[at] === "\n") break;
        at += 1;
      }
      blank(index + 1, at);
      index = at + 1;
    } else {
      index += 1;
    }
  }
  return out.join("");
}

function maskFrom(source, from) {
  return " ".repeat(from) + maskJs(source, from);
}

function matchClose(masked, open) {
  const pairs = { "{": "}", "(": ")", "[": "]" };
  const stack = [];
  for (let index = open; index < masked.length; index += 1) {
    const char = masked[index];
    if (pairs[char]) stack.push(pairs[char]);
    else if (char === "}" || char === ")" || char === "]") {
      if (stack.pop() !== char) return -1;
      if (!stack.length) return index;
    }
  }
  return -1;
}

function parseStringLiteral(text) {
  const trimmed = text.trim();
  const quote = trimmed[0];
  if ((quote !== '"' && quote !== "'") || trimmed.at(-1) !== quote || trimmed.length < 2) return null;
  const body = trimmed.slice(1, -1);
  let value = "";
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === quote) return null;
    if (char !== "\\") {
      value += char;
      continue;
    }
    const next = body[(index += 1)];
    if (next === "u" && body[index + 1] === "{") {
      const end = body.indexOf("}", index);
      value += String.fromCodePoint(parseInt(body.slice(index + 2, end), 16));
      index = end;
    } else if (next === "u") {
      value += String.fromCharCode(parseInt(body.slice(index + 1, index + 5), 16));
      index += 4;
    } else if (next === "x") {
      value += String.fromCharCode(parseInt(body.slice(index + 1, index + 3), 16));
      index += 2;
    } else value += { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" }[next] ?? next;
  }
  return value;
}

function jsString(value, quote = '"') {
  const escaped = String(value)
    .replace(/\\/g, "\\\\")
    .replace(/[\n\r\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return quote === "'" ? `'${escaped.replace(/'/g, "\\'")}'` : `"${escaped.replace(/"/g, '\\"')}"`;
}

function objectProps(source, masked, open, close) {
  const props = [];
  let depth = 0;
  let start = open + 1;
  const entries = [];
  for (let index = open + 1; index <= close; index += 1) {
    const char = masked[index];
    if ("{([".includes(char)) depth += 1;
    else if ("})]".includes(char) && index !== close) depth -= 1;
    if ((char === "," && depth === 0) || index === close) {
      entries.push([start, index]);
      start = index + 1;
    }
  }
  for (const [from, to] of entries) {
    const text = masked.slice(from, to);
    if (!text.trim()) continue;
    const match = /^\s*(?:([A-Za-z_$][\w$]*)|(["'])[^"'\n]*\2)\s*:/.exec(text);
    if (!match) {
      props.push({ spread: true, from, to });
      continue;
    }
    let name = match[1];
    if (name === undefined) {
      const keyStart = from + match[0].indexOf(match[2]);
      name = source.slice(keyStart + 1, source.indexOf(match[2], keyStart + 1));
    }
    const valueStart = from + match[0].length;
    props.push({
      name,
      from,
      to,
      valueStart,
      valueEnd: to,
      valueText: source.slice(valueStart, to)
    });
  }
  return props;
}

function nextMetadataObject(source, masked) {
  const matches = [...masked.matchAll(/export\s+const\s+metadata\s*(?::\s*[\w.]+\s*)?=\s*\{/g)];
  if (matches.length !== 1) return matches.length ? null : undefined;
  const open = matches[0].index + matches[0][0].length - 1;
  const close = matchClose(masked, open);
  return close === -1 ? null : { open, close };
}

function propertyIndent(source, open, props) {
  const first = props.find((prop) => /\n/.test(source.slice(open, prop.from + 1)) || prop.from > open);
  if (first) {
    const text = source.slice(first.from, first.to);
    const lead = /^\s*/.exec(text)[0];
    if (lead.includes("\n")) return lead.slice(lead.lastIndexOf("\n") + 1);
  }
  return `${lineIndent(source, open)}  `;
}

const NEXT_PATHS = {
  title: ["title"],
  description: ["description"],
  canonical: ["alternates", "canonical"],
  "og:title": ["openGraph", "title"],
  "og:description": ["openGraph", "description"]
};

function setPath(source, open, close, path, value, newline) {
  const masked = maskJs(source);
  const props = objectProps(source, masked, open, close);
  const [name, ...rest] = path;
  const prop = props.find((entry) => !entry.spread && entry.name === name);
  if (!prop) {
    if (props.some((entry) => entry.spread))
      return { reason: "The metadata object spreads other values, so a new field might be overridden." };
    if (name === "openGraph") {
      return { reason: "Adding openGraph to this page would replace the share settings it inherits from its layout." };
    }
    const indent = propertyIndent(source, open, props);
    const literal = rest.length ? `{ ${rest[0]}: ${jsString(value)} }` : jsString(value);
    const inline = props.length && !/\n/.test(source.slice(open, close));
    const insert = inline ? ` ${name}: ${literal},` : `${newline}${indent}${name}: ${literal},`;
    let after = source.slice(open + 1);
    if (!props.length && !after.trimStart().startsWith("}")) return { reason: "The metadata object couldn't be read." };
    if (!props.length) after = `${newline}${lineIndent(source, open)}${after.trimStart()}`;
    return { source: `${source.slice(0, open + 1)}${insert}${after}` };
  }
  if (!rest.length) {
    const current = parseStringLiteral(prop.valueText);
    if (current === null) {
      return { reason: `The ${name} is built in code (not a plain string), so it was left as is.` };
    }
    const lead = /^\s*/.exec(prop.valueText)[0];
    const tail = /\s*$/.exec(prop.valueText)[0];
    const quote = prop.valueText.trim()[0];
    return {
      source: `${source.slice(0, prop.valueStart)}${lead}${jsString(value, quote)}${tail}${source.slice(prop.valueEnd)}`
    };
  }
  const innerOpen = prop.valueStart + /^\s*/.exec(prop.valueText)[0].length;
  if (masked[innerOpen] !== "{") return { reason: `The ${name} setting is built in code, so it was left as is.` };
  const innerClose = matchClose(masked, innerOpen);
  if (innerClose === -1 || innerClose > prop.valueEnd) return { reason: "The metadata object couldn't be read." };
  return setPath(source, innerOpen, innerClose, rest, value, newline);
}

function readPath(source, open, close, path) {
  const masked = maskJs(source);
  const prop = objectProps(source, masked, open, close).find((entry) => !entry.spread && entry.name === path[0]);
  if (!prop) return undefined;
  if (path.length === 1) return parseStringLiteral(prop.valueText);
  const innerOpen = prop.valueStart + /^\s*/.exec(prop.valueText)[0].length;
  if (masked[innerOpen] !== "{") return null;
  const innerClose = matchClose(masked, innerOpen);
  return innerClose === -1 ? null : readPath(source, innerOpen, innerClose, path.slice(1));
}

export function readNextMetadata(source) {
  const masked = maskJs(source);
  const object = nextMetadataObject(source, masked);
  if (!object) return {};
  const fields = {};
  for (const [key, path] of Object.entries(NEXT_PATHS)) {
    const value = readPath(source, object.open, object.close, path);
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

function lastImportEnd(source, masked) {
  let end = 0;
  for (const match of masked.matchAll(/^import\b[^;]*?(?:from\s*["'][^\n]*?["']|["'][^\n]*?["'])[ \t]*;?/gm)) {
    end = match.index + match[0].length;
  }
  return end;
}

function isClientComponent(source) {
  let index = 0;
  while (index < source.length) {
    if (/\s/.test(source[index])) index += 1;
    else if (source.startsWith("//", index)) {
      const end = source.indexOf("\n", index);
      index = end === -1 ? source.length : end + 1;
    } else if (source.startsWith("/*", index)) {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
    } else break;
  }
  return /^["']use client["']/.test(source.slice(index));
}

function addMetadataExport(source, masked, path, value, newline) {
  const [name, ...rest] = path;
  if (name === "openGraph") {
    return { reason: "Adding openGraph to this page would replace the share settings it inherits from its layout." };
  }
  const literal = rest.length ? `{ ${rest[0]}: ${jsString(value)} }` : jsString(value);
  const block = `export const metadata = {${newline}  ${name}: ${literal},${newline}};${newline}`;
  const end = lastImportEnd(source, masked);
  if (!end) return { source: `${block}${newline}${source}` };
  return { source: `${source.slice(0, end)}${newline}${newline}${block.trimEnd()}${source.slice(end)}` };
}

function insertJsonLdJsx(source, value, newline) {
  if (/application\/ld\+json/.test(source)) {
    return { reason: "The page already renders structured data; merge the new block by hand." };
  }
  const exports = [...source.matchAll(/^export\s+default\s+(?:async\s+)?function\b[^(]*\(/gm)];
  if (exports.length !== 1) return { reason: "The page's component couldn't be found." };
  const paramsOpen = exports[0].index + exports[0][0].length - 1;
  const paramsClose = matchClose(maskFrom(source, paramsOpen), paramsOpen);
  if (paramsClose === -1) return { reason: "The page's component couldn't be read." };
  const signature = /^\s*(?::\s*[\w.<>[\]|\s]+?)?\s*\{/.exec(source.slice(paramsClose + 1));
  if (!signature) return { reason: "The page's component couldn't be read." };
  const bodyStart = paramsClose + 1 + signature[0].length;
  const returnAt = /\breturn\b/.exec(source.slice(bodyStart));
  if (!returnAt) return { reason: "The page's component couldn't be read." };
  const before = source.slice(bodyStart, bodyStart + returnAt.index);
  const beforeMasked = maskJs(before);
  if (/[<]|=>|\bfunction\b/.test(beforeMasked)) {
    return { reason: "The page's component is too complex to edit safely." };
  }
  const afterReturn = bodyStart + returnAt.index + "return".length;
  const lead = /^\s*\(?\s*/.exec(source.slice(afterReturn))[0];
  const tagStart = afterReturn + lead.length;
  if (source[tagStart] !== "<") return { reason: "The page's component doesn't return JSX directly." };
  let index = tagStart + 1;
  let tagEnd = -1;
  while (index < source.length) {
    const char = source[index];
    if (char === '"' || char === "'") {
      const close = source.indexOf(char, index + 1);
      if (close === -1) break;
      index = close + 1;
    } else if (char === "{") {
      const close = matchClose(maskFrom(source, index), index);
      if (close === -1) break;
      index = close + 1;
    } else if (char === "/" && source[index + 1] === ">") {
      return { reason: "The page's component returns a single self-closing element." };
    } else if (char === ">") {
      tagEnd = index;
      break;
    } else index += 1;
  }
  if (tagEnd === -1) return { reason: "The page's component couldn't be read." };
  const json = canonicalJsonLd(value).replace(/</g, "\\u003c");
  const indent = `${lineIndent(source, tagStart)}  `;
  const script = `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ${jsString(json)} }} />`;
  return { source: `${source.slice(0, tagEnd + 1)}${newline}${indent}${script}${source.slice(tagEnd + 1)}` };
}

export function readNextJsonLd(source) {
  const blocks = [];
  const pattern = /dangerouslySetInnerHTML=\{\{\s*__html:\s*("(?:[^"\\]|\\.)*")\s*\}\}/g;
  for (const match of source.matchAll(pattern)) {
    const text = parseStringLiteral(match[1]);
    try {
      blocks.push(JSON.parse(text));
    } catch {
      continue;
    }
  }
  return blocks;
}

/** @returns {{ source: string } | { reason: string }} */
export function editNextPage(source, key, value) {
  if (!NEXT_KEYS.has(key)) return { reason: `The ${fieldLabel(key)} can't be set from a Next.js page's metadata.` };
  if (isClientComponent(source))
    return { reason: 'The page is a "use client" component, which can\'t export metadata.' };
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  if (key === "jsonLd") return insertJsonLdJsx(source, value, newline);
  const masked = maskJs(source);
  if (/\bgenerateMetadata\b/.test(masked))
    return { reason: "The page builds its metadata in code (generateMetadata)." };
  const object = nextMetadataObject(source, masked);
  if (object === null) return { reason: "The page's metadata export couldn't be read." };
  if (object === undefined) {
    if (/\bmetadata\b/.test(source)) return { reason: "The page's metadata export couldn't be read." };
    return addMetadataExport(source, masked, NEXT_PATHS[key], value, newline);
  }
  return setPath(source, object.open, object.close, NEXT_PATHS[key], value, newline);
}

function readBack(kind, source, key, value) {
  if (kind === "html") return liveFieldMatches(key, value, readHeadFields(source));
  if (key === "jsonLd") {
    return readNextJsonLd(source).some((block) => canonicalJsonLd(block) === canonicalJsonLd(value));
  }
  return sameFieldValue(key, readNextMetadata(source)[key] ?? null, value);
}

function currentValue(kind, source, key) {
  if (kind === "html") {
    const fields = readHeadFields(source);
    return key === "jsonLd" ? null : (fields[key] ?? null);
  }
  return key === "jsonLd" ? null : (readNextMetadata(source)[key] ?? null);
}

/** @param {{ pageUrl: string, key: string, value: string | null, issueIds?: string[] }[]} ops already validated
 * @param {{ paths: Iterable<string>, truncated?: boolean, packageJson?: unknown, templates?: Map<string, string> | Record<string, string> }} repo
 * @returns {{ edits: { path: string, content: string, changes: { pageUrl: string, key: string, label: string, before: string | null, after: string }[] }[], skipped: { pageUrl: string, key: string, label: string, reason: string }[] }}
 */
export function planTemplateEdits(ops, repo) {
  const skipped = [];
  const skip = (op, reason) => skipped.push({ pageUrl: op.pageUrl, key: op.key, label: fieldLabel(op.key), reason });
  if (repo.truncated) {
    for (const op of ops) skip(op, "The repository is too large to search safely.");
    return { edits: [], skipped };
  }
  const paths = new Set(repo.paths);
  const context = { paths, packageJson: repo.packageJson, nextRoutes: nextRoutes(paths) };
  const templates = repo.templates instanceof Map ? repo.templates : new Map(Object.entries(repo.templates || {}));
  const files = new Map();
  for (const op of ops) {
    if (op.value === null || op.value === undefined) {
      skip(op, "Removing a tag is left for you to do by hand.");
      continue;
    }
    const found = templateFor(op.pageUrl, context);
    if (!found.path) {
      skip(op, found.reason);
      continue;
    }
    const original = templates.get(found.path);
    if (typeof original !== "string") {
      skip(op, "The template file couldn't be read.");
      continue;
    }
    if (original.length > MAX_TEMPLATE_BYTES) {
      skip(op, "The template file is too large to edit safely.");
      continue;
    }
    const file = files.get(found.path) || {
      path: found.path,
      kind: found.kind,
      original,
      content: original,
      changes: []
    };
    if (file.changes.some((change) => change.key === op.key)) {
      skip(op, `Another page also maps to ${found.path}.`);
      continue;
    }
    const before = currentValue(found.kind, file.content, op.key);
    if (op.key !== "jsonLd" && before !== null && sameFieldValue(op.key, before, op.value)) continue;
    const result =
      found.kind === "html" ? editHtml(file.content, op.key, op.value) : editNextPage(file.content, op.key, op.value);
    if (!result.source) {
      skip(op, result.reason);
      continue;
    }
    if (result.source === file.content) continue;
    if (!readBack(found.kind, result.source, op.key, op.value)) {
      skip(op, "The edit didn't read back as the new value, so it was left out.");
      continue;
    }
    file.content = result.source;
    file.changes.push({ pageUrl: op.pageUrl, key: op.key, label: fieldLabel(op.key), before, after: op.value });
    files.set(found.path, file);
  }
  const edits = [...files.values()]
    .filter((file) => file.changes.length && file.content !== file.original)
    .map(({ path, content, changes }) => ({ path, content, changes }));
  return { edits, skipped };
}
