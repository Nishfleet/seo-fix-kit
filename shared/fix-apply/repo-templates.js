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
    if (/(^|\/)(node_modules|\.next|dist|build|out|_site|\.git)\//.test(path)) continue;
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

const SKIP_DIRS = /(^|\/)(node_modules|\.next|\.nuxt|\.output|\.svelte-kit|\.astro|dist|build|out|_site|\.git)\//;
const DYNAMIC_SEGMENT = /[[$]/;

function routeKey(parts) {
  return `/${parts.filter(Boolean).join("/")}`;
}

function routesFrom(paths, roots, pattern, segmentsOf) {
  const routes = new Map();
  for (const path of paths) {
    if (SKIP_DIRS.test(path)) continue;
    const root = roots.find((prefix) => path.startsWith(prefix));
    if (!root) continue;
    const match = pattern.exec(path.slice(root.length));
    if (!match) continue;
    const parts = segmentsOf(match);
    if (parts === null || parts.some((part) => DYNAMIC_SEGMENT.test(part))) continue;
    const route = routeKey(parts);
    routes.set(route, [...(routes.get(route) || []), path]);
  }
  return routes;
}

const pagesRouterRoutes = (paths) =>
  routesFrom(paths, ["pages/", "src/pages/"], /^(.*)\.(tsx|jsx|ts|js)$/, (match) => {
    const parts = match[1].split("/");
    if (parts[0] === "api" || parts.some((part) => part.startsWith("_"))) return null;
    if (parts.at(-1) === "index") parts.pop();
    return parts;
  });

const nuxtRoutes = (paths) =>
  routesFrom(paths, ["pages/", "app/pages/"], /^(.*)\.vue$/, (match) => {
    const parts = match[1].split("/");
    if (parts.at(-1) === "index") parts.pop();
    return parts;
  });

const svelteRoutes = (paths) =>
  routesFrom(paths, ["src/routes/"], /^(?:(.*)\/)?\+page\.svelte$/, (match) =>
    (match[1] || "").split("/").filter((part) => part && !/^\(.*\)$/.test(part))
  );

const astroRoutes = (paths) =>
  routesFrom(paths, ["src/pages/"], /^(.*)\.astro$/, (match) => {
    const parts = match[1].split("/");
    if (parts.some((part) => part.startsWith("_"))) return null;
    if (parts.at(-1) === "index") parts.pop();
    return parts;
  });

function remixRoutes(paths, routesConfig) {
  if (typeof routesConfig === "string" && !/\bflatRoutes\s*\(/.test(routesConfig)) {
    const routes = new Map();
    const add = (route, file) => {
      const path = `app/${file.replace(/^\.\//, "")}`;
      if (paths.has(path)) routes.set(route, [...(routes.get(route) || []), path]);
    };
    for (const match of routesConfig.matchAll(/\bindex\(\s*["']([^"']+)["']/g)) add("/", match[1]);
    for (const match of routesConfig.matchAll(/\broute\(\s*["']([^"']*)["']\s*,\s*["']([^"']+)["']/g)) {
      const parts = match[1].split("/").filter(Boolean);
      if (!parts.some((part) => /^[:*]/.test(part))) add(routeKey(parts), match[2]);
    }
    return routes;
  }
  return routesFrom(paths, ["app/routes/"], /^([^/]+?)(?:\/route)?\.(tsx|jsx|ts|js)$/, (match) => {
    const parts = match[1].split(".").filter((part) => part !== "_index");
    if (parts.some((part) => part.startsWith("_") || part.endsWith("_"))) return null;
    return parts;
  });
}

function repoFramework(deps, paths) {
  if (deps.has("next")) return "next";
  if (deps.has("nuxt")) return "nuxt";
  if (deps.has("@sveltejs/kit")) return "sveltekit";
  if (deps.has("astro")) return "astro";
  if (deps.has("@remix-run/react")) return "remix";
  if (
    (deps.has("react-router") || deps.has("@react-router/dev")) &&
    [...paths].some((path) => /^app\/root\.(tsx|jsx|ts|js)$/.test(path))
  )
    return "remix";
  if (![...NOT_STATIC_HTML].some((name) => deps.has(name))) return deps.has("vite") ? "spa" : "html";
  return "";
}

function routeContext(repo) {
  const paths = repo.paths instanceof Set ? repo.paths : new Set(repo.paths);
  const deps = dependencies(repo.packageJson);
  const framework = repoFramework(deps, paths);
  return {
    paths,
    packageJson: repo.packageJson,
    framework,
    nextRoutes: repo.nextRoutes || nextRoutes(paths),
    pagesRoutes: framework === "next" ? pagesRouterRoutes(paths) : new Map(),
    nuxtRoutes: framework === "nuxt" ? nuxtRoutes(paths) : new Map(),
    svelteRoutes: framework === "sveltekit" ? svelteRoutes(paths) : new Map(),
    astroRoutes: framework === "astro" ? astroRoutes(paths) : new Map(),
    remixRoutes: framework === "remix" ? remixRoutes(paths, repo.routesConfig) : new Map()
  };
}

const ROUTE_KINDS = {
  nuxt: ["nuxtRoutes", "nuxt"],
  sveltekit: ["svelteRoutes", "svelte"],
  astro: ["astroRoutes", "astro"],
  remix: ["remixRoutes", "remix"]
};

export function templateFor(pageUrl, repo) {
  const route = routeOf(pageUrl);
  if (route === null) return { reason: "Pages with a query string can't be matched to one template." };
  const context = repo.framework === undefined ? routeContext(repo) : repo;
  const trimmed = route.length > 1 ? route.replace(/\/+$/, "") : route;
  const found = [];
  if (context.framework === "next") {
    for (const path of context.nextRoutes.get(trimmed) || []) found.push({ path, kind: "next" });
    if (!found.length)
      for (const path of context.pagesRoutes.get(trimmed) || []) found.push({ path, kind: "next-pages" });
  } else if (ROUTE_KINDS[context.framework]) {
    const [table, kind] = ROUTE_KINDS[context.framework];
    for (const path of context[table].get(trimmed) || []) found.push({ path, kind });
  } else if (context.framework === "html" || context.framework === "spa") {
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
        if (context.paths.has(`${root}${name}`))
          found.push({
            path: `${root}${name}`,
            kind: "html",
            ...(context.framework === "spa" && !slug ? { shell: true } : {})
          });
    }
    if (!found.length && context.framework === "spa" && context.paths.has("index.html")) {
      return {
        reason:
          "This app builds every route from index.html in the browser, so this page has no template of its own. Give each route its own tags by prerendering or server rendering it."
      };
    }
  }
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    return { reason: `More than one file could be this page (${found.map((entry) => entry.path).join(", ")}).` };
  }
  return { reason: "No template for this page was found in the repository." };
}

const LAYOUT_DIR = /^src\/(layouts|components)\/[^/]+\.astro$/;

export function siteHeadPath(context, read = () => undefined) {
  const first = (candidates) => candidates.find((path) => context.paths.has(path)) || "";
  const inDirs = (dirs, names) => dirs.flatMap((dir) => names.map((name) => `${dir}${name}`));
  if (context.framework === "next") {
    const layout = first(inDirs(NEXT_APP_DIRS, ["layout.tsx", "layout.jsx", "layout.js"]));
    if (layout) return { path: layout, kind: "jsx-head" };
    const document = first(inDirs(["pages/", "src/pages/"], ["_document.tsx", "_document.jsx", "_document.js"]));
    if (document) return { path: document, kind: "next-document" };
  }
  if (context.framework === "remix") {
    const root = first(["app/root.tsx", "app/root.jsx", "app/root.js"]);
    if (root) return { path: root, kind: "jsx-head" };
  }
  if (context.framework === "nuxt") {
    const app = first(["app.vue", "app/app.vue"]);
    if (app) return { path: app, kind: "nuxt" };
  }
  if (context.framework === "sveltekit" && context.paths.has("src/app.html")) {
    return { path: "src/app.html", kind: "html-shell" };
  }
  if (context.framework === "spa" && context.paths.has("index.html")) return { path: "index.html", kind: "html-shell" };
  const home = templateFor("https://site.invalid/", context);
  if (!home.path) return null;
  if (home.kind === "astro") {
    const source = read(home.path);
    const layout = typeof source === "string" && astroOwnHead(source) === null ? astroLayout(source, home.path) : null;
    if (layout && context.paths.has(layout.path)) return { path: layout.path, kind: "astro" };
  }
  return { path: home.path, kind: home.kind === "html" ? "html-shell" : home.kind };
}

export function templatePathsToRead(ops, repo) {
  if (repo.truncated) return [];
  const context = routeContext(repo);
  const wanted = new Set();
  for (const op of ops) {
    const found = templateFor(op.pageUrl, context);
    if (found.path) wanted.add(found.path);
  }
  const head = siteHeadPath(context);
  if (head) wanted.add(head.path);
  if (context.framework === "astro") for (const path of context.paths) if (LAYOUT_DIR.test(path)) wanted.add(path);
  if (context.framework === "remix" && ["app/routes.ts", "app/routes.js"].some((path) => context.paths.has(path))) {
    for (const path of [...context.paths].sort())
      if (/^app\/routes(\.(ts|js)|\/[^/]+\.(tsx|jsx|ts|js))$/.test(path)) wanted.add(path);
  }
  if (context.framework === "sveltekit" && context.paths.has("src/routes/+layout.svelte"))
    wanted.add("src/routes/+layout.svelte");
  if (context.framework === "remix") {
    for (const path of ["app/root.tsx", "app/root.jsx", "app/root.js"]) if (context.paths.has(path)) wanted.add(path);
  }
  return [...wanted].slice(0, MAX_TEMPLATE_FILES);
}

const escapeText = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value) => escapeText(value).replace(/"/g, "&quot;");

const maskComments = (text) => text.replace(/<!--[\s\S]*?(-->|$)/g, (match) => " ".repeat(match.length));

function tagAttributes(tag) {
  const attrs = {};
  const pattern =
    /([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|\{\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')\s*\}|([^\s"'>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    const literal = match[5] === undefined ? null : parseStringLiteral(match[5]);
    attrs[match[1].toLowerCase()] = {
      value: literal ?? decodeEntities(match[3] ?? match[4] ?? match[6] ?? match[5] ?? ""),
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

const HTML_TAGS = {
  description: { element: "meta", attr: "name", name: "description", valueAttr: "content" },
  "og:title": { element: "meta", attr: "property", name: "og:title", valueAttr: "content" },
  "og:description": { element: "meta", attr: "property", name: "og:description", valueAttr: "content" },
  "og:image": { element: "meta", attr: "property", name: "og:image", valueAttr: "content" },
  canonical: { element: "link", attr: "rel", name: "canonical", valueAttr: "href" },
  describedby: { element: "link", attr: "rel", name: "describedby", valueAttr: "href", extra: 'type="text/plain"' }
};

function topLevelType(value) {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) return value.map(topLevelType).filter(Boolean).sort().join(",");
  if (Array.isArray(value["@graph"])) return value["@graph"].map(topLevelType).filter(Boolean).sort().join(",");
  return Array.isArray(value["@type"]) ? value["@type"].join(",") : String(value["@type"] || "");
}

const HTML_DIALECT = {
  text: escapeText,
  attrValue: (value) => `"${escapeAttr(value)}"`,
  jsonLdBlocks: (source) => readHeadFields(source).jsonLdBlocks || [],
  jsonLdMarkup: (json) => `<script type="application/ld+json">${json}</script>`,
  code: () => false
};

const braceSafe = (escape) => (value) => escape(value).replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");

const SVELTE_DIALECT = {
  text: braceSafe(escapeText),
  attrValue: (value) => `"${braceSafe(escapeAttr)(value)}"`,
  jsonLdBlocks: (source) => readHeadFields(svelteLiterals(source)).jsonLdBlocks || [],
  jsonLdMarkup: (json) =>
    `{@html ${jsString(`<script type="application/ld+json">${json}</script>`).replace(/<\/script/g, "<\\/script")}}`,
  code: (text) => text.includes("{")
};

const ASTRO_DIALECT = {
  text: braceSafe(escapeText),
  attrValue: (value) => `"${escapeAttr(value)}"`,
  jsonLdBlocks: (source) => readHeadFields(astroLiterals(source)).jsonLdBlocks || [],
  jsonLdMarkup: (json) => `<script type="application/ld+json" set:html={${jsString(json)}} />`,
  code: (text) => text.includes("{")
};

const jsxAttrValue = (value) => (/["&{}<>\\\r\n]/.test(value) ? `{${jsString(value)}}` : `"${value}"`);

const JSX_DIALECT = {
  text: (value) => (/[{}<>&]/.test(value) ? `{${jsString(value)}}` : value),
  attrValue: jsxAttrValue,
  jsonLdBlocks: (source) => readNextJsonLd(source),
  jsonLdMarkup: (json) =>
    `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ${jsString(json)} }} />`,
  code: (text) => jsxToHtml(text).includes("{"),
  close: " />"
};

const STRING_LITERAL = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'`;

function svelteLiterals(source) {
  return source.replace(new RegExp(String.raw`\{@html\s+(${STRING_LITERAL})\s*\}`, "g"), (match, literal) => {
    const value = parseStringLiteral(literal);
    return value === null ? match : value;
  });
}

function astroLiterals(source) {
  return source.replace(
    new RegExp(String.raw`<script\b([^>]*?)\sset:html=\{\s*(${STRING_LITERAL})\s*\}([^>]*?)\s*\/>`, "g"),
    (match, before, literal, after) => {
      const value = parseStringLiteral(literal);
      return value === null ? match : `<script${before}${after}>${value}</script>`;
    }
  );
}

function tagMarkup(key, value, dialect, close) {
  if (key === "title") return `<title>${dialect.text(value)}</title>`;
  if (key === "jsonLd") return dialect.jsonLdMarkup(canonicalJsonLd(value).replace(/</g, "\\u003c"));
  const spec = HTML_TAGS[key];
  const extra = spec.extra ? ` ${spec.extra}` : "";
  return `<${spec.element} ${spec.attr}="${spec.name}" ${spec.valueAttr}=${dialect.attrValue(value)}${extra}${close}`;
}

function editHeadRange(source, head, key, value, dialect = HTML_DIALECT) {
  const close =
    dialect.close || (/<(meta|link)\b[^>]*\/>/i.test(head.masked.slice(head.start, head.end)) ? " />" : ">");
  if (key === "title") {
    const titles = [...head.masked.slice(head.start, head.end).matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)];
    if (titles.length > 1) return { reason: "The page has more than one <title>." };
    if (titles.length === 1) {
      const match = titles[0];
      if (dialect.code(match[0])) return { reason: "The title is built in code, so it was left as is." };
      const innerStart = head.start + match.index + match[0].indexOf(">") + 1;
      const innerEnd = innerStart + match[1].length;
      return { source: `${source.slice(0, innerStart)}${dialect.text(value)}${source.slice(innerEnd)}` };
    }
    return { source: insertIntoHead(source, head, tagMarkup(key, value, dialect, close)) };
  }

  if (key === "jsonLd") {
    const blocks = dialect.jsonLdBlocks(source);
    const want = canonicalJsonLd(value);
    if (blocks.some((block) => canonicalJsonLd(block) === want)) return { source };
    const type = topLevelType(JSON.parse(want));
    if (type && blocks.some((block) => topLevelType(block) === type)) {
      return { reason: `The page already has ${type} structured data; merge the new block by hand.` };
    }
    if (/<script\b[^>]*application\/ld\+json|ld\+json/i.test(maskComments(source)) && !blocks.length) {
      return { reason: "The page has structured data that isn't valid JSON or is built in code." };
    }
    return { source: insertIntoHead(source, head, tagMarkup(key, value, dialect, close)) };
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
    if (dialect.code(tag.text)) return { reason: `The ${fieldLabel(key)} is built in code, so it was left as is.` };
    const attr = tag.attrs[spec.valueAttr];
    if (!attr) return { reason: `The ${fieldLabel(key)} tag has no ${spec.valueAttr} attribute.` };
    const edited = `${tag.text.slice(0, attr.start)}${attr.name}=${dialect.attrValue(value)}${tag.text.slice(attr.end)}`;
    return { source: `${source.slice(0, tag.start)}${edited}${source.slice(tag.start + tag.text.length)}` };
  }
  return { source: insertIntoHead(source, head, tagMarkup(key, value, dialect, close)) };
}

const SHELL = /<div\b[^>]*\bid\s*=\s*["'](root|app|__next|svelte)["'][^>]*>\s*<\/div>/i;
const SHELL_KEYS = new Set(["title", "description", "og:title", "og:description", "og:image", "jsonLd", "describedby"]);

export function editHtml(source, key, value, { shell = false } = {}) {
  if (!HTML_KEYS.has(key) && key !== "describedby")
    return { reason: `The ${fieldLabel(key)} can't be edited in a template.` };
  if (/^\uFEFF?---\r?\n/.test(source)) return { reason: "This file has front matter, so its tags come from a layout." };
  const head = htmlHead(source);
  if (!head) return { reason: "The file doesn't have exactly one <head>." };
  if (TEMPLATE_SYNTAX.test(source.slice(head.start, head.end))) {
    return { reason: "The <head> uses template tags, so it may serve more than one page." };
  }
  if (SHELL.test(head.masked)) {
    if (!shell)
      return { reason: "This file is the app shell for every route, so a per-page change would leak to all pages." };
    if (!SHELL_KEYS.has(key))
      return {
        reason: `index.html is the shell every route starts from, so a ${fieldLabel(key)} set there would be the same on every route. Set it per route with prerendering or server rendering.`
      };
  }
  return editHeadRange(source, head, key, value);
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

const maskFrom = (source, from) => " ".repeat(from) + maskJs(source, from);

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
    props.push({ name, from, to, valueStart, valueEnd: to, valueText: source.slice(valueStart, to) });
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
    if (current === null) return { reason: `The ${name} is built in code (not a plain string), so it was left as is.` };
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

function jsxToHtml(text) {
  return text
    .replace(new RegExp(String.raw`([A-Za-z][\w:-]*)=\{\s*(${STRING_LITERAL})\s*\}`, "g"), (match, name, literal) => {
      const value = parseStringLiteral(literal);
      return value === null ? match : `${name}="${escapeAttr(value)}"`;
    })
    .replace(new RegExp(String.raw`\{\s*(${STRING_LITERAL})\s*\}`, "g"), (match, literal) => {
      const value = parseStringLiteral(literal);
      return value === null ? match : escapeText(value);
    });
}

const blankRange = (text) => text.replace(/[^\n]/g, " ");
const maskJsxComments = (text) => text.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, blankRange);

function elementRange(masked, name) {
  const opens = [...masked.matchAll(new RegExp(String.raw`<${name}(\s[^>]*)?>`, "g"))].filter(
    (match) => !match[0].endsWith("/>")
  );
  const closes = [...masked.matchAll(new RegExp(String.raw`</${name}\s*>`, "g"))];
  if (opens.length !== 1 || closes.length !== 1) return null;
  const start = opens[0].index + opens[0][0].length;
  const end = closes[0].index;
  return end < start ? null : { start, end, masked, openStart: opens[0].index };
}

function openTagEnd(source, tagStart) {
  let index = tagStart + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === '"' || char === "'") {
      const close = source.indexOf(char, index + 1);
      if (close === -1) return -1;
      index = close + 1;
    } else if (char === "{") {
      const close = matchClose(maskFrom(source, index), index);
      if (close === -1) return -1;
      index = close + 1;
    } else if (char === ">") return index;
    else index += 1;
  }
  return -1;
}

function returnedRoot(source) {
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
  if (/[<]|=>|\bfunction\b/.test(maskJs(source.slice(bodyStart, bodyStart + returnAt.index)))) {
    return { reason: "The page's component is too complex to edit safely." };
  }
  const afterReturn = bodyStart + returnAt.index + "return".length;
  const tagStart = afterReturn + /^\s*\(?\s*/.exec(source.slice(afterReturn))[0].length;
  if (source[tagStart] !== "<") return { reason: "The page's component doesn't return JSX directly." };
  const tagEnd = openTagEnd(source, tagStart);
  if (tagEnd === -1) return { reason: "The page's component couldn't be read." };
  if (source[tagEnd - 1] === "/") return { reason: "The page's component returns a single self-closing element." };
  return { tagStart, tagEnd };
}

function insertJsonLdJsx(source, value, newline) {
  if (/application\/ld\+json/.test(source)) {
    return { reason: "The page already renders structured data; merge the new block by hand." };
  }
  const root = returnedRoot(source);
  if (root.reason) return root;
  const indent = `${lineIndent(source, root.tagStart)}  `;
  const script = tagMarkup("jsonLd", value, JSX_DIALECT, " />");
  return { source: `${source.slice(0, root.tagEnd + 1)}${newline}${indent}${script}${source.slice(root.tagEnd + 1)}` };
}

const PAGES_KEYS = new Set([...HTML_KEYS, "describedby"]);

function nextHeadName(source) {
  return /^import\s+([A-Za-z_$][\w$]*)\s+from\s+["']next\/head["']/m.exec(source)?.[1] || "";
}

function nextPagesHead(source) {
  const name = nextHeadName(source);
  return name ? elementRange(maskJsxComments(source), name) : null;
}

export function editNextPagesPage(source, key, value) {
  if (!PAGES_KEYS.has(key)) return { reason: `The ${fieldLabel(key)} can't be set from a Next.js page.` };
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const name = nextHeadName(source);
  const head = name ? elementRange(maskJsxComments(source), name) : null;
  if (head) return editHeadRange(source, head, key, value, JSX_DIALECT);
  if (name && new RegExp(String.raw`<${name}\b`).test(source)) {
    return { reason: "The page has more than one <Head>, so it isn't clear which one to edit." };
  }
  if (key === "jsonLd") return insertJsonLdJsx(source, value, newline);
  const root = returnedRoot(source);
  if (root.reason) return root;
  const indent = `${lineIndent(source, root.tagStart)}  `;
  const tag = tagMarkup(key, value, JSX_DIALECT, " />");
  const block = `${newline}${indent}<Head>${newline}${indent}  ${tag}${newline}${indent}</Head>`;
  if (/\bHead\b/.test(maskJs(source))) return { reason: "The page already uses the name Head for something else." };
  const withHead = `${source.slice(0, root.tagEnd + 1)}${block}${source.slice(root.tagEnd + 1)}`;
  const masked = maskJs(withHead);
  const end = lastImportEnd(withHead, masked);
  const statement = `import Head from "next/head";`;
  if (!end) return { source: `${statement}${newline}${newline}${withHead}` };
  return { source: `${withHead.slice(0, end)}${newline}${statement}${withHead.slice(end)}` };
}

export function editJsxHead(source, key, value, name = "head") {
  if (key !== "describedby") return { reason: `The ${fieldLabel(key)} is set per page, not in the site layout.` };
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const masked = maskJsxComments(source);
  const head = elementRange(masked, name);
  if (head) return editHeadRange(source, head, key, value, JSX_DIALECT);
  const tag = tagMarkup(key, value, JSX_DIALECT, " />");
  if (name === "Head") {
    const selfClosing = [...masked.matchAll(/<Head\s*\/>/g)];
    if (selfClosing.length !== 1) return { reason: "The document's <Head> couldn't be found." };
    const at = selfClosing[0].index;
    const indent = lineIndent(source, at);
    const block = `<Head>${newline}${indent}  ${tag}${newline}${indent}</Head>`;
    return { source: `${source.slice(0, at)}${block}${source.slice(at + selfClosing[0][0].length)}` };
  }
  const html = [...masked.matchAll(/<html\b/g)];
  if (html.length !== 1) return { reason: "The layout's <html> element couldn't be found." };
  const end = openTagEnd(source, html[0].index);
  if (end === -1 || source[end - 1] === "/") return { reason: "The layout's <html> element couldn't be read." };
  const indent = `${lineIndent(source, html[0].index)}  `;
  const block = `${newline}${indent}<head>${newline}${indent}  ${tag}${newline}${indent}</head>`;
  return { source: `${source.slice(0, end + 1)}${block}${source.slice(end + 1)}` };
}

function arrayItems(masked, open, close) {
  const items = [];
  let depth = 0;
  let start = open + 1;
  for (let index = open + 1; index <= close; index += 1) {
    const char = masked[index];
    if ("{([".includes(char)) depth += 1;
    else if ("})]".includes(char) && index !== close) depth -= 1;
    if ((char === "," && depth === 0) || index === close) {
      const text = masked.slice(start, index);
      if (text.trim()) {
        const lead = /^\s*/.exec(text)[0].length;
        items.push({ from: start + lead, to: start + text.trimEnd().length });
      }
      start = index + 1;
    }
  }
  return items;
}

function insertArrayItem(source, open, close, text, newline) {
  const masked = maskJs(source);
  const items = arrayItems(masked, open, close);
  const multiline = /\n/.test(source.slice(open, close));
  if (!items.length) {
    if (!multiline) return `${source.slice(0, open + 1)}${text}${source.slice(close)}`;
    const base = lineIndent(source, close);
    return `${source.slice(0, open + 1)}${newline}${base}  ${text}${newline}${base}${source.slice(close)}`;
  }
  const last = items.at(-1);
  if (!multiline) return `${source.slice(0, last.to)}, ${text}${source.slice(last.to)}`;
  const indent = lineIndent(source, last.from);
  const trailing = masked.slice(last.to, close).indexOf(",");
  if (trailing !== -1) {
    const at = last.to + trailing + 1;
    return `${source.slice(0, at)}${newline}${indent}${text},${source.slice(at)}`;
  }
  return `${source.slice(0, last.to)},${newline}${indent}${text}${source.slice(last.to)}`;
}

function insertProp(source, open, close, name, literal, newline) {
  const masked = maskJs(source);
  const props = objectProps(source, masked, open, close);
  const indent = propertyIndent(source, open, props);
  const inline = props.length && !/\n/.test(source.slice(open, close));
  const insert = inline ? ` ${name}: ${literal},` : `${newline}${indent}${name}: ${literal},`;
  let after = source.slice(open + 1);
  if (!props.length && !after.trimStart().startsWith("}")) return null;
  if (!props.length) after = `${newline}${lineIndent(source, open)}${after.trimStart()}`;
  return `${source.slice(0, open + 1)}${insert}${after}`;
}

function callObjects(source, masked, names) {
  const found = [];
  for (const name of names) {
    for (const match of masked.matchAll(new RegExp(String.raw`\b${name}\s*\(`, "g"))) {
      const at = match.index + match[0].length;
      const lead = /^\s*/.exec(masked.slice(at))[0].length;
      if (masked[at + lead] !== "{") {
        found.push({ name, code: true });
        continue;
      }
      const close = matchClose(masked, at + lead);
      found.push(close === -1 ? { name, code: true } : { name, open: at + lead, close });
    }
  }
  return found;
}

function objectItems(source, masked, open, close) {
  return arrayItems(masked, open, close).map((item) => {
    if (masked[item.from] !== "{") return { ...item, props: null };
    const end = matchClose(masked, item.from);
    if (end !== item.to - 1) return { ...item, props: null };
    const props = objectProps(source, masked, item.from, end);
    const values = {};
    for (const prop of props) if (!prop.spread) values[prop.name] = parseStringLiteral(prop.valueText);
    return { ...item, open: item.from, close: end, props, values };
  });
}

function arrayProp(source, masked, object, name) {
  const prop = objectProps(source, masked, object.open, object.close).find(
    (entry) => !entry.spread && entry.name === name
  );
  if (!prop) return undefined;
  const open = prop.valueStart + /^\s*/.exec(prop.valueText)[0].length;
  if (masked[open] !== "[") return null;
  const close = matchClose(masked, open);
  return close === -1 ? null : { open, close };
}

const literalObject = (entries) =>
  `{ ${entries.map(([name, value]) => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : jsString(name)}: ${value}`).join(", ")} }`;

const NUXT_SEO = {
  title: "title",
  description: "description",
  "og:title": "ogTitle",
  "og:description": "ogDescription",
  "og:image": "ogImage"
};
const NUXT_LINKS = { canonical: "canonical", describedby: "describedby" };

function vueSetup(source) {
  const masked = maskComments(source);
  const scripts = [...masked.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)];
  const setup = scripts.filter((match) => /\bsetup\b/.test(match[1]));
  if (setup.length > 1) return { reason: "The file has more than one <script setup> block." };
  if (setup.length === 1) {
    const start = setup[0].index + setup[0][0].indexOf(">") + 1;
    return { start, end: start + setup[0][2].length };
  }
  if (scripts.length) {
    return { reason: "The page uses a plain <script> block (Options API), so useSeoMeta can't be added safely." };
  }
  return { start: -1, end: -1 };
}

function readNuxtScript(code) {
  const masked = maskJs(code);
  const fields = {};
  const jsonLd = [];
  const calls = callObjects(code, masked, ["useSeoMeta", "useServerSeoMeta", "useHead", "useServerHead"]);
  for (const call of calls) {
    if (call.code) continue;
    if (call.name.endsWith("SeoMeta")) {
      for (const [key, prop] of Object.entries(NUXT_SEO)) {
        const value = readPath(code, call.open, call.close, [prop]);
        if (typeof value === "string" && fields[key] === undefined) fields[key] = value;
      }
      continue;
    }
    const title = readPath(code, call.open, call.close, ["title"]);
    if (typeof title === "string" && fields.title === undefined) fields.title = title;
    const links = arrayProp(code, masked, call, "link");
    for (const item of links ? objectItems(code, masked, links.open, links.close) : []) {
      const rel = item.values?.rel;
      if (rel && NUXT_LINKS[rel] && typeof item.values.href === "string") fields[rel] ??= item.values.href;
    }
    const scripts = arrayProp(code, masked, call, "script");
    for (const item of scripts ? objectItems(code, masked, scripts.open, scripts.close) : []) {
      if (item.values?.type !== "application/ld+json") continue;
      try {
        jsonLd.push(JSON.parse(item.values.innerHTML ?? item.values.textContent ?? ""));
      } catch {
        continue;
      }
    }
  }
  return { fields, jsonLd };
}

function appendStatement(code, statement, newline) {
  const body = code.replace(/\s*$/, "");
  return `${body}${body.trim() ? `${newline}${newline}` : newline}${statement}${newline}`;
}

function editNuxtScript(code, key, value, newline) {
  const masked = maskJs(code);
  const calls = callObjects(code, masked, ["useSeoMeta", "useServerSeoMeta", "useHead", "useServerHead"]);
  const seo = calls.filter((call) => call.name.endsWith("SeoMeta"));
  const heads = calls.filter((call) => call.name.endsWith("Head"));
  if (seo.length > 1 || heads.length > 1) return { reason: "The page calls useSeoMeta or useHead more than once." };
  if ([...seo, ...heads].some((call) => call.code)) return { reason: "The page builds its head tags in code." };
  const [meta] = seo;
  const [head] = heads;
  if (NUXT_SEO[key]) {
    if (key === "title" && head && readPath(code, head.open, head.close, ["title"]) !== undefined) {
      return setPath(code, head.open, head.close, ["title"], value, newline);
    }
    if (meta) return setPath(code, meta.open, meta.close, [NUXT_SEO[key]], value, newline);
    return {
      source: appendStatement(
        code,
        `useSeoMeta({${newline}  ${NUXT_SEO[key]}: ${jsString(value)},${newline}});`,
        newline
      )
    };
  }
  const isLink = Boolean(NUXT_LINKS[key]);
  const listName = isLink ? "link" : "script";
  const entry = isLink
    ? literalObject([
        ["rel", jsString(key)],
        ["href", jsString(value)],
        ...(key === "describedby" ? [["type", jsString("text/plain")]] : [])
      ])
    : literalObject([
        ["type", jsString("application/ld+json")],
        ["innerHTML", jsString(canonicalJsonLd(value).replace(/</g, "\\u003c"))]
      ]);
  if (!head) {
    return { source: appendStatement(code, `useHead({${newline}  ${listName}: [${entry}],${newline}});`, newline) };
  }
  const list = arrayProp(code, masked, head, listName);
  if (list === null) return { reason: `The useHead ${listName} list is built in code.` };
  if (list === undefined) {
    const result = insertProp(code, head.open, head.close, listName, `[${entry}]`, newline);
    return result === null ? { reason: "The useHead call couldn't be read." } : { source: result };
  }
  const items = objectItems(code, masked, list.open, list.close);
  if (isLink) {
    const matches = items.filter((item) => item.values?.rel === key);
    if (matches.length > 1) return { reason: `The page sets more than one ${fieldLabel(key)} link.` };
    if (matches.length === 1) return setPath(code, matches[0].open, matches[0].close, ["href"], value, newline);
  } else {
    const blocks = items.filter((item) => item.values?.type === "application/ld+json");
    const want = canonicalJsonLd(value);
    const parsed = blocks.map((item) => canonicalJsonLd(item.values.innerHTML ?? item.values.textContent ?? ""));
    if (parsed.includes(want)) return { source: code };
    const type = topLevelType(JSON.parse(want));
    if (parsed.some((block) => !block || topLevelType(JSON.parse(block)) === type)) {
      return { reason: `The page already has ${type || "this"} structured data; merge the new block by hand.` };
    }
  }
  if (items.some((item) => item.props === null && !/^\.\.\./.test(code.slice(item.from, item.to)))) {
    return { reason: `The useHead ${listName} list is built in code.` };
  }
  return { source: insertArrayItem(code, list.open, list.close, entry, newline) };
}

export function editVueFile(source, key, value) {
  if (!NUXT_SEO[key] && !NUXT_LINKS[key] && key !== "jsonLd") {
    return { reason: `The ${fieldLabel(key)} can't be set from a Nuxt page.` };
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const setup = vueSetup(source);
  if (setup.reason) return setup;
  if (setup.start === -1) {
    const result = editNuxtScript("", key, value, newline);
    if (!result.source) return result;
    return { source: `<script setup>${newline}${result.source.trimStart()}</script>${newline}${newline}${source}` };
  }
  const code = source.slice(setup.start, setup.end);
  const result = editNuxtScript(code, key, value, newline);
  if (!result.source) return result;
  return { source: `${source.slice(0, setup.start)}${result.source}${source.slice(setup.end)}` };
}

function readVueFile(source) {
  const setup = vueSetup(source);
  if (setup.reason || setup.start === -1) return { fields: {}, jsonLd: [] };
  return readNuxtScript(source.slice(setup.start, setup.end));
}

function svelteHead(source) {
  return elementRange(maskComments(source), "svelte:head");
}

export function editSveltePage(source, key, value, ctx = {}) {
  if (!PAGES_KEYS.has(key)) return { reason: `The ${fieldLabel(key)} can't be set from a Svelte page.` };
  const head = svelteHead(source);
  if (head) return editHeadRange(source, head, key, value, SVELTE_DIALECT);
  if (/<svelte:head\b/.test(source)) return { reason: "The page's <svelte:head> couldn't be read." };
  const layout = ctx.read?.("src/routes/+layout.svelte");
  if (typeof layout === "string" && key !== "jsonLd") {
    const fields = readSvelteFields(layout).fields;
    if (fields[key] !== undefined) {
      return {
        reason: `src/routes/+layout.svelte sets the ${fieldLabel(key)} for every page; a second one here would put two in the HTML.`
      };
    }
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const masked = maskComments(source);
  let at = 0;
  let pos = /^\s*/.exec(masked)[0].length;
  for (;;) {
    const script = /^<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/i.exec(masked.slice(pos));
    if (!script) break;
    at = pos + script[0].length;
    pos = at + /^\s*/.exec(masked.slice(at))[0].length;
  }
  const tag = tagMarkup(key, value, SVELTE_DIALECT, " />");
  const block = `<svelte:head>${newline}  ${tag}${newline}</svelte:head>`;
  if (!at) return { source: `${block}${newline}${newline}${source}` };
  return { source: `${source.slice(0, at)}${newline}${newline}${block}${source.slice(at)}` };
}

function readSvelteFields(source) {
  const head = svelteHead(source);
  if (!head) return { fields: {}, jsonLd: [] };
  const text = svelteLiterals(source.slice(head.start, head.end));
  const fields = readHeadFields(text);
  return { fields, jsonLd: fields.jsonLdBlocks || [], text };
}

function astroParts(source) {
  const fm = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---/.exec(source);
  const end = fm ? fm[0].length : 0;
  return {
    frontmatter: source.slice(0, end),
    masked: blankRange(source.slice(0, end)) + maskComments(source.slice(end))
  };
}

function astroOwnHead(source) {
  const { masked } = astroParts(source);
  const opens = [...masked.matchAll(/<head(\s[^>]*)?>/gi)];
  const closes = [...masked.matchAll(/<\/head\s*>/gi)];
  if (opens.length !== 1 || closes.length !== 1) return opens.length ? undefined : null;
  return { start: opens[0].index + opens[0][0].length, end: closes[0].index, masked };
}

function resolveImport(from, spec) {
  if (/^[@~]\//.test(spec)) return `src/${spec.slice(2)}`;
  if (spec.startsWith("src/")) return spec;
  if (!spec.startsWith(".")) return "";
  const parts = from.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function astroLayout(source, path) {
  const { frontmatter, masked } = astroParts(source);
  const imports = new Map();
  for (const match of frontmatter.matchAll(/import\s+([A-Z][\w$]*)\s+from\s+["']([^"']+\.astro)["']/g)) {
    imports.set(match[1], resolveImport(path, match[2]));
  }
  const first = /<([A-Z][\w$]*)\b/.exec(masked.slice(frontmatter.length));
  if (!first || !imports.has(first[1])) return null;
  const tagStart = frontmatter.length + first.index;
  const tagEnd = openTagEnd(source, tagStart);
  if (tagEnd === -1) return null;
  return { name: first[1], path: imports.get(first[1]), tagStart, tagEnd };
}

const IDENT = /^\{\s*([A-Za-z_$][\w$]*)\s*\}$/;

function layoutProps(layout) {
  const head = astroOwnHead(layout);
  if (!head) return {};
  const props = {};
  const title = /<title\b[^>]*>\s*\{\s*([A-Za-z_$][\w$]*)\s*\}\s*<\/title\s*>/.exec(
    head.masked.slice(head.start, head.end)
  );
  if (title) props.title = title[1];
  for (const [key, spec] of Object.entries(HTML_TAGS)) {
    const tags = metaTags(layout, head, (element, attrs) => {
      if (element !== spec.element) return false;
      const marker = (attrs[spec.attr]?.value || "").toLowerCase();
      return spec.attr === "rel" ? marker.split(/\s+/).includes(spec.name) : marker === spec.name;
    });
    const raw = tags.length === 1 ? IDENT.exec(tags[0].attrs[spec.valueAttr]?.value || "") : null;
    if (raw) props[key] = raw[1];
  }
  const fm = astroParts(layout).frontmatter;
  const destructured = /const\s*\{([^}]*)\}\s*=\s*Astro\.props/.exec(fm)?.[1] || "";
  const names = new Set(
    destructured
      .split(",")
      .map((part) => part.trim().split(/\s*=/)[0])
      .filter(Boolean)
  );
  for (const [key, name] of Object.entries(props)) {
    if (!names.has(name) && !new RegExp(String.raw`Astro\.props\.${name}\b`).test(fm)) delete props[key];
  }
  return props;
}

function openTagAttrs(source, tag) {
  const text = source.slice(tag.tagStart, tag.tagEnd + 1);
  const attrs = {};
  const pattern = /\s([A-Za-z_$][\w$:-]*)(?:\s*=\s*("[^"]*"|'[^']*'|\{))?/g;
  pattern.lastIndex = tag.name.length + 1;
  let match;
  while ((match = pattern.exec(text))) {
    const start = match.index + 1;
    let end = match.index + match[0].length;
    let value = match[2] ? decodeEntities(match[2].slice(1, -1)) : "";
    if (match[2] === "{") {
      const close = matchClose(maskFrom(text, end - 1), end - 1);
      if (close === -1) break;
      value = parseStringLiteral(text.slice(end, close));
      end = close + 1;
    }
    attrs[match[1]] = { start: tag.tagStart + start, end: tag.tagStart + end, value };
    pattern.lastIndex = end;
  }
  return attrs;
}

export function editAstroPage(source, key, value, ctx = {}) {
  if (!PAGES_KEYS.has(key)) return { reason: `The ${fieldLabel(key)} can't be set from an Astro page.` };
  const own = astroOwnHead(source);
  if (own === undefined) return { reason: "The page doesn't have exactly one <head>." };
  if (own) return editHeadRange(source, own, key, value, ASTRO_DIALECT);
  const tag = astroLayout(source, ctx.path || "src/pages/index.astro");
  if (!tag) return { reason: "The page's layout component couldn't be found." };
  const layout = ctx.read?.(tag.path);
  if (typeof layout !== "string") return { reason: `The layout ${tag.path} couldn't be read.` };
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  if (key === "jsonLd") {
    const blocks = [...ASTRO_DIALECT.jsonLdBlocks(source), ...ASTRO_DIALECT.jsonLdBlocks(layout)];
    const want = canonicalJsonLd(value);
    if (blocks.some((block) => canonicalJsonLd(block) === want)) return { source };
    const type = topLevelType(JSON.parse(want));
    if (type && blocks.some((block) => topLevelType(block) === type)) {
      return { reason: `The page or its layout already has ${type} structured data; merge the new block by hand.` };
    }
    const indent = `${lineIndent(source, tag.tagStart)}  `;
    const script = tagMarkup("jsonLd", value, ASTRO_DIALECT, " />");
    return { source: `${source.slice(0, tag.tagEnd + 1)}${newline}${indent}${script}${source.slice(tag.tagEnd + 1)}` };
  }
  const prop = layoutProps(layout)[key];
  if (!prop) {
    return {
      reason: `The layout ${tag.path} doesn't take the ${fieldLabel(key)} as a prop, so this page can't set it. Add a prop for it to the layout's <head>.`
    };
  }
  const attrs = openTagAttrs(source, tag);
  const literal = jsxAttrValue(value);
  const current = attrs[prop];
  if (current) {
    if (current.value === null) return { reason: `The ${fieldLabel(key)} is built in code, so it was left as is.` };
    return { source: `${source.slice(0, current.start)}${prop}=${literal}${source.slice(current.end)}` };
  }
  const tagText = source.slice(tag.tagStart, tag.tagEnd + 1);
  const closeLength = tagText.endsWith("/>") ? 2 : 1;
  const insertAt = tag.tagStart + tagText.slice(0, -closeLength).trimEnd().length;
  if (/\n/.test(tagText)) {
    const lastAttr = Object.values(attrs).at(-1);
    const indent = lastAttr ? lineIndent(source, lastAttr.start) : `${lineIndent(source, tag.tagStart)}  `;
    return { source: `${source.slice(0, insertAt)}${newline}${indent}${prop}=${literal}${source.slice(insertAt)}` };
  }
  return { source: `${source.slice(0, insertAt)} ${prop}=${literal}${source.slice(insertAt)}` };
}

function readAstroFields(source, ctx = {}) {
  const own = astroOwnHead(source);
  if (own) {
    const fields = readHeadFields(astroLiterals(source.slice(own.start, own.end)));
    return { fields, jsonLd: fields.jsonLdBlocks || [] };
  }
  const jsonLd = ASTRO_DIALECT.jsonLdBlocks(source);
  const tag = astroLayout(source, ctx.path || "src/pages/index.astro");
  const layout = tag ? ctx.read?.(tag.path) : null;
  if (typeof layout !== "string") return { fields: {}, jsonLd };
  const attrs = openTagAttrs(source, tag);
  const fields = {};
  for (const [key, prop] of Object.entries(layoutProps(layout))) {
    if (typeof attrs[prop]?.value === "string") fields[key] = attrs[prop].value;
  }
  return { fields, jsonLd };
}

function remixMetaArray(source, masked) {
  const exports = [
    ...masked.matchAll(/^export\s+(?:const|let)\s+meta\b[^=]*=\s*/gm),
    ...masked.matchAll(/^export\s+(?:async\s+)?function\s+meta\s*\(/gm)
  ];
  if (!exports.length) return undefined;
  if (exports.length > 1) return null;
  let at = exports[0].index + exports[0][0].length;
  let body;
  if (/function/.test(exports[0][0])) {
    const paramsClose = matchClose(masked, at - 1);
    if (paramsClose === -1) return null;
    const brace = masked.indexOf("{", paramsClose);
    body = brace;
  } else {
    const arrow = /^(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>\s*/.exec(masked.slice(at));
    if (!arrow) {
      const paramsOpen = masked.indexOf("(", at);
      if (paramsOpen === -1) return null;
      const paramsClose = matchClose(masked, paramsOpen);
      const rest = /^\s*(?::[^=]+)?=>\s*/.exec(masked.slice(paramsClose + 1));
      if (paramsClose === -1 || !rest) return null;
      at = paramsClose + 1 + rest[0].length;
    } else at += arrow[0].length;
    const lead = /^\(?\s*/.exec(masked.slice(at))[0].length;
    if (masked[at + lead] === "[") {
      const close = matchClose(masked, at + lead);
      return close === -1 ? null : { open: at + lead, close };
    }
    if (masked[at] !== "{") return null;
    body = at;
  }
  const bodyClose = matchClose(masked, body);
  if (bodyClose === -1) return null;
  const returns = [...masked.slice(body, bodyClose).matchAll(/\breturn\b\s*\(?\s*/g)];
  if (returns.length !== 1) return null;
  const open = body + returns[0].index + returns[0][0].length;
  if (masked[open] !== "[") return null;
  const close = matchClose(masked, open);
  return close === -1 ? null : { open, close };
}

const REMIX_MATCH = {
  title: (values) => values.title !== undefined,
  description: (values) => values.name === "description",
  "og:title": (values) => values.property === "og:title",
  "og:description": (values) => values.property === "og:description",
  "og:image": (values) => values.property === "og:image",
  canonical: (values) => values.tagName === "link" && values.rel === "canonical"
};
const REMIX_VALUE = { title: "title", canonical: "href" };

function remixEntry(key, value) {
  if (key === "title") return literalObject([["title", jsString(value)]]);
  if (key === "description")
    return literalObject([
      ["name", jsString("description")],
      ["content", jsString(value)]
    ]);
  if (key === "canonical") {
    return literalObject([
      ["tagName", jsString("link")],
      ["rel", jsString("canonical")],
      ["href", jsString(value)]
    ]);
  }
  if (key === "jsonLd") return literalObject([["script:ld+json", canonicalJsonLd(value).replace(/</g, "\\u003c")]]);
  return literalObject([
    ["property", jsString(key)],
    ["content", jsString(value)]
  ]);
}

function remixJsonLd(items) {
  return items.flatMap((item) => {
    const prop = item.props?.find((entry) => !entry.spread && entry.name === "script:ld+json");
    if (!prop) return [];
    try {
      return [JSON.parse(prop.valueText)];
    } catch {
      return [null];
    }
  });
}

const exportsMeta = (source) =>
  /^export\s+(?:(?:const|let)\s+meta\b|(?:async\s+)?function\s+meta\s*\()/m.test(maskJs(source || ""));

export function editRemixRoute(source, key, value, ctx = {}) {
  if (!REMIX_MATCH[key] && key !== "jsonLd")
    return { reason: `The ${fieldLabel(key)} can't be set from a route's meta.` };
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const masked = maskJs(source);
  const array = remixMetaArray(source, masked);
  if (array === null) return { reason: "The route's meta export is built in code, so it was left as is." };
  if (array === undefined) {
    const root = ["app/root.tsx", "app/root.jsx", "app/root.js"]
      .map((path) => ctx.read?.(path))
      .find((text) => typeof text === "string");
    if (exportsMeta(root)) {
      return {
        reason:
          "The root route exports meta, and a route's meta replaces its parent's, so a new meta export here would drop the site-wide tags. Add this tag to the route by hand and merge the parent's meta."
      };
    }
    const block = `export const meta = () => [${newline}  ${remixEntry(key, value)},${newline}];${newline}`;
    const end = lastImportEnd(source, masked);
    if (!end) return { source: `${block}${newline}${source}` };
    return { source: `${source.slice(0, end)}${newline}${newline}${block.trimEnd()}${source.slice(end)}` };
  }
  const items = objectItems(source, masked, array.open, array.close);
  if (key === "jsonLd") {
    const blocks = remixJsonLd(items);
    const want = canonicalJsonLd(value);
    if (blocks.some((block) => block && canonicalJsonLd(block) === want)) return { source };
    const type = topLevelType(JSON.parse(want));
    if (blocks.some((block) => !block || topLevelType(block) === type)) {
      return { reason: `The route already has ${type || "this"} structured data; merge the new block by hand.` };
    }
  } else {
    const matches = items.filter((item) => item.values && REMIX_MATCH[key](item.values));
    if (matches.length > 1) return { reason: `The route sets more than one ${fieldLabel(key)}.` };
    if (matches.length === 1) {
      return setPath(source, matches[0].open, matches[0].close, [REMIX_VALUE[key] || "content"], value, newline);
    }
  }
  return { source: insertArrayItem(source, array.open, array.close, remixEntry(key, value), newline) };
}

function readRemixFields(source) {
  const masked = maskJs(source);
  const array = remixMetaArray(source, masked);
  if (!array) return { fields: {}, jsonLd: [] };
  const items = objectItems(source, masked, array.open, array.close);
  const fields = {};
  for (const [key, match] of Object.entries(REMIX_MATCH)) {
    const item = items.find((entry) => entry.values && match(entry.values));
    const found = item?.values[REMIX_VALUE[key] || "content"];
    if (typeof found === "string") fields[key] = found;
  }
  return { fields, jsonLd: remixJsonLd(items).filter(Boolean) };
}

function readTemplate(found, source, ctx) {
  if (found.kind === "html" || found.kind === "html-shell") {
    const fields = readHeadFields(source);
    return { fields, jsonLd: fields.jsonLdBlocks || [] };
  }
  if (found.kind === "next") return { fields: readNextMetadata(source), jsonLd: readNextJsonLd(source) };
  if (found.kind === "next-pages") {
    const head = nextPagesHead(source);
    const fields = head ? readHeadFields(jsxToHtml(source.slice(head.start, head.end))) : {};
    return { fields, jsonLd: readNextJsonLd(source) };
  }
  if (found.kind === "nuxt") return readVueFile(source);
  if (found.kind === "svelte") return readSvelteFields(source);
  if (found.kind === "astro") return readAstroFields(source, ctx);
  if (found.kind === "remix") return readRemixFields(source);
  return { fields: {}, jsonLd: [] };
}

function hasDescribedBy(found, source, value) {
  if (found.kind === "nuxt") return readVueFile(source).fields.describedby === value;
  return [...jsxToHtml(source).matchAll(/<link\b[^>]*>/gi)].some((match) => {
    const attrs = tagAttributes(match[0]);
    return /(^|\s)describedby(\s|$)/i.test(attrs.rel?.value || "") && attrs.href?.value === value;
  });
}

function readBack(found, source, key, value, ctx) {
  if (key === "describedby") return hasDescribedBy(found, source, value);
  if (found.kind === "html") return liveFieldMatches(key, value, readHeadFields(source));
  const { fields, jsonLd } = readTemplate(found, source, ctx);
  if (key === "jsonLd") return jsonLd.some((block) => canonicalJsonLd(block) === canonicalJsonLd(value));
  return sameFieldValue(key, fields[key] ?? null, value);
}

function currentValue(found, source, key, ctx) {
  if (key === "jsonLd" || key === "describedby") return null;
  return readTemplate(found, source, ctx).fields[key] ?? null;
}

function editTemplate(found, source, key, value, ctx) {
  if (found.kind === "html") return editHtml(source, key, value, { shell: found.shell });
  if (found.kind === "html-shell") return editHtml(source, key, value, { shell: true });
  if (found.kind === "next") return editNextPage(source, key, value);
  if (found.kind === "next-pages") return editNextPagesPage(source, key, value);
  if (found.kind === "nuxt") return editVueFile(source, key, value);
  if (found.kind === "svelte") return editSveltePage(source, key, value, ctx);
  if (found.kind === "astro") return editAstroPage(source, key, value, ctx);
  if (found.kind === "remix") return editRemixRoute(source, key, value, ctx);
  if (found.kind === "jsx-head") return editJsxHead(source, key, value);
  if (found.kind === "next-document") return editJsxHead(source, key, value, "Head");
  return { reason: "This kind of template can't be edited automatically." };
}

const SITE_LINK_LABEL = "llms.txt link";

function siteLinkReason(value) {
  return `Add <link rel="describedby" href="${value}" type="text/plain"> to the <head> of your pages so agents can find the new llms.txt.`;
}

export function planTemplateEdits(ops, repo) {
  const skipped = [];
  const skip = (op, reason, label = fieldLabel(op.key)) =>
    skipped.push({ pageUrl: op.pageUrl, key: op.key, label, reason });
  const siteLinks = repo.siteLinks || [];
  if (repo.truncated) {
    for (const op of ops) skip(op, "The repository is too large to search safely.");
    for (const op of siteLinks) skip(op, siteLinkReason(op.value), SITE_LINK_LABEL);
    return { edits: [], skipped };
  }
  const templates = repo.templates instanceof Map ? repo.templates : new Map(Object.entries(repo.templates || {}));
  const context = routeContext({
    ...repo,
    routesConfig: templates.get("app/routes.ts") ?? templates.get("app/routes.js")
  });
  const files = new Map();
  const read = (path) => files.get(path)?.content ?? templates.get(path);
  const apply = (op, found, label) => {
    const original = templates.get(found.path);
    if (typeof original !== "string") return "The template file couldn't be read.";
    if (original.length > MAX_TEMPLATE_BYTES) return "The template file is too large to edit safely.";
    const file = files.get(found.path) || {
      path: found.path,
      kind: found.kind,
      original,
      content: original,
      changes: []
    };
    if (file.changes.some((change) => change.key === op.key)) return `Another page also maps to ${found.path}.`;
    const ctx = { path: found.path, read };
    const before = currentValue(found, file.content, op.key, ctx);
    if (op.key !== "jsonLd" && before !== null && sameFieldValue(op.key, before, op.value)) return "";
    const result = editTemplate(found, file.content, op.key, op.value, ctx);
    if (!result.source) return result.reason;
    if (result.source === file.content) return "";
    if (!readBack(found, result.source, op.key, op.value, ctx)) {
      return "The edit didn't read back as the new value, so it was left out.";
    }
    file.content = result.source;
    file.changes.push({ pageUrl: op.pageUrl, key: op.key, label, before, after: op.value });
    files.set(found.path, file);
    return "";
  };
  for (const op of ops) {
    if (op.value === null || op.value === undefined) {
      skip(op, "Removing a tag is left for you to do by hand.");
      continue;
    }
    const found = templateFor(op.pageUrl, context);
    const reason = found.path ? apply(op, found, fieldLabel(op.key)) : found.reason;
    if (reason) skip(op, reason);
  }
  for (const op of siteLinks) {
    const found = siteHeadPath(context, read);
    const reason = found ? apply(op, found, SITE_LINK_LABEL) : "No shared <head> was found in the repository.";
    if (reason) skip(op, `${siteLinkReason(op.value)} ${reason}`, SITE_LINK_LABEL);
  }
  const edits = [...files.values()]
    .filter((file) => file.changes.length && file.content !== file.original)
    .map(({ path, content, changes }) => ({ path, content, changes }));
  return { edits, skipped };
}
