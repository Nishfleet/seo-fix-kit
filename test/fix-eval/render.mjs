import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transformSync } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NODE_MODULES = join(ROOT, "node_modules");
const STUBS = join(dirname(fileURLToPath(import.meta.url)), "stubs");
const require = createRequire(import.meta.url);

const escapeText = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value) => escapeText(value).replace(/"/g, "&quot;");

function writeProject(files) {
  const dir = mkdtempSync(join(tmpdir(), "sfk-fix-eval-"));
  for (const [path, content] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

async function runBundle(files, entry, stubs = {}) {
  const dir = writeProject(files);
  try {
    writeFileSync(join(dir, "__entry.tsx"), entry);
    const result = await build({
      entryPoints: [join(dir, "__entry.tsx")],
      bundle: true,
      write: false,
      format: "cjs",
      platform: "node",
      jsx: "automatic",
      nodePaths: [NODE_MODULES],
      alias: stubs,
      logLevel: "silent",
      define: { "process.env.NODE_ENV": '"production"' }
    });
    const out = join(dir, "__bundle.cjs");
    writeFileSync(out, result.outputFiles[0].text);
    return require(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function tag(name, attrs, close = false) {
  const text = Object.entries(attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => (value === true ? key : `${key}="${escapeAttr(value)}"`))
    .join(" ");
  return `<${name}${text ? ` ${text}` : ""}>${close ? `</${name}>` : ""}`;
}

function injectHead(html, headTags) {
  const markup = headTags.join("");
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (open) => `${open}${markup}`);
  return html.replace(/<html\b[^>]*>/i, (open) => `${open}<head>${markup}</head>`);
}

const doc = (html) => (/^<!doctype/i.test(html) ? html : `<!DOCTYPE html>${html}`);

function resolveUrl(value, base, origin) {
  if (!value) return value;
  try {
    return new URL(String(value), base || origin).href;
  } catch {
    return value;
  }
}

function robotsContent(robots) {
  if (!robots) return "";
  if (typeof robots === "string") return robots;
  return [robots.index === false ? "noindex" : "", robots.follow === false ? "nofollow" : ""]
    .filter(Boolean)
    .join(", ");
}

export function nextMetadataTags(layout = {}, page = {}, origin = "") {
  const base = layout.metadataBase || page.metadataBase || origin;
  const tags = [
    tag("meta", { charset: "utf-8" }),
    tag("meta", { name: "viewport", content: "width=device-width, initial-scale=1" })
  ];
  const layoutTitle = layout.title;
  let title;
  if (typeof page.title === "string") {
    title =
      layoutTitle && typeof layoutTitle === "object" && layoutTitle.template
        ? layoutTitle.template.replace("%s", page.title)
        : page.title;
  } else if (page.title && typeof page.title === "object") title = page.title.absolute || page.title.default;
  else if (typeof layoutTitle === "string") title = layoutTitle;
  else if (layoutTitle && typeof layoutTitle === "object") title = layoutTitle.default;
  const merged = { ...layout, ...page };
  if (title) tags.push(`<title>${escapeText(title)}</title>`);
  if (merged.description) tags.push(tag("meta", { name: "description", content: merged.description }));
  const robots = robotsContent(merged.robots);
  if (robots) tags.push(tag("meta", { name: "robots", content: robots }));
  const canonical = merged.alternates?.canonical;
  if (canonical) tags.push(tag("link", { rel: "canonical", href: resolveUrl(canonical, base, origin) }));
  const icons = merged.icons || {};
  for (const [rel, value] of [
    ["icon", icons.icon],
    ["apple-touch-icon", icons.apple]
  ])
    for (const href of [value || []].flat())
      tags.push(tag("link", { rel, href: typeof href === "string" ? href : href.url }));
  const og = merged.openGraph || {};
  if (og.title) tags.push(tag("meta", { property: "og:title", content: og.title }));
  if (og.description) tags.push(tag("meta", { property: "og:description", content: og.description }));
  if (og.url) tags.push(tag("meta", { property: "og:url", content: resolveUrl(og.url, base, origin) }));
  for (const image of [og.images || []].flat()) {
    const url = typeof image === "string" ? image : image?.url;
    if (url) tags.push(tag("meta", { property: "og:image", content: resolveUrl(url, base, origin) }));
  }
  return tags;
}

function appRouteFile(files, route) {
  const segments = route.replace(/^\/+|\/+$/g, "");
  for (const dir of ["app", "src/app"]) {
    for (const ext of ["tsx", "jsx", "ts", "js"]) {
      const path = `${dir}/${segments ? `${segments}/` : ""}page.${ext}`;
      if (files.has(path))
        return { path, layout: [`${dir}/layout.tsx`, `${dir}/layout.jsx`].find((p) => files.has(p)) };
    }
  }
  return null;
}

async function renderNextApp(files, route, origin) {
  const found = appRouteFile(files, route);
  if (!found) return null;
  const entry = `
    import * as Layout from "./${found.layout}";
    import * as Page from "./${found.path}";
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    export async function render() {
      const meta = async (mod) => (typeof mod.generateMetadata === "function" ? await mod.generateMetadata({ params: Promise.resolve({}) }) : mod.metadata || {});
      const element = await Page.default({ params: Promise.resolve({}) });
      return {
        html: renderToStaticMarkup(createElement(Layout.default, { children: element })),
        layout: await meta(Layout),
        page: await meta(Page)
      };
    }`;
  const mod = await runBundle(files, entry);
  const out = await mod.render();
  return doc(injectHead(out.html, nextMetadataTags(out.layout, out.page, origin)));
}

function pagesRouteFile(files, route) {
  const segments = route.replace(/^\/+|\/+$/g, "") || "index";
  for (const dir of ["pages", "src/pages"]) {
    for (const ext of ["tsx", "jsx", "js"]) {
      for (const path of [`${dir}/${segments}.${ext}`, `${dir}/${segments}/index.${ext}`])
        if (files.has(path)) return path;
    }
  }
  return null;
}

const NEXT_DOCUMENTS = ["pages/_document.tsx", "pages/_document.jsx", "pages/_document.js", "src/pages/_document.tsx"];

async function renderNextPages(files, route) {
  const path = pagesRouteFile(files, route);
  if (!path) return null;
  const document = NEXT_DOCUMENTS.find((name) => files.has(name));
  const entry = `
    import Page from "./${path}";
    ${document ? `import Document from "./${document}";` : ""}
    import { createElement, Fragment } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    export function render() {
      globalThis.__sfkHead = [];
      globalThis.__sfkBody = renderToStaticMarkup(createElement(Page));
      ${
        document
          ? "return renderToStaticMarkup(createElement(Document));"
          : `const head = renderToStaticMarkup(createElement(Fragment, null, ...globalThis.__sfkHead));
      return '<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' + head + '</head><body><div id="__next">' + globalThis.__sfkBody + "</div></body></html>";`
      }
    }`;
  const mod = await runBundle(files, entry, {
    "next/head": join(STUBS, "next-head.jsx"),
    "next/document": join(STUBS, "next-document.jsx")
  });
  return `<!DOCTYPE html>${mod.render()}`;
}

function stripTypes(code) {
  return transformSync(code, { loader: "ts", format: "cjs" }).code;
}

function evalCalls(code, names) {
  const calls = Object.fromEntries(names.map((name) => [name, []]));
  const args = names.map((name) => (value) => {
    calls[name].push(value);
    return value;
  });
  const exportsObject = {};
  new Function("exports", "module", ...names, stripTypes(code))(exportsObject, { exports: exportsObject }, ...args);
  return { calls, exports: exportsObject };
}

function headObjectTags(head = {}, titleTemplate) {
  const tags = [];
  if (head.title) {
    const template = head.titleTemplate || titleTemplate;
    tags.push(`<title>${escapeText(template ? template.replace("%s", head.title) : head.title)}</title>`);
  }
  for (const meta of head.meta || []) tags.push(tag("meta", meta));
  for (const link of head.link || []) tags.push(tag("link", link));
  for (const script of head.script || []) {
    const body = script.innerHTML ?? script.children ?? "";
    const attrs = Object.fromEntries(
      Object.entries(script).filter(([key]) => key !== "innerHTML" && key !== "children")
    );
    tags.push(`${tag("script", attrs)}${typeof body === "string" ? body : JSON.stringify(body)}</script>`);
  }
  return tags;
}

const SEO_META = {
  description: ["name", "description"],
  robots: ["name", "robots"],
  ogTitle: ["property", "og:title"],
  ogDescription: ["property", "og:description"],
  ogImage: ["property", "og:image"],
  ogUrl: ["property", "og:url"],
  twitterCard: ["name", "twitter:card"]
};

function nuxtRouteFile(files, route) {
  const segments = route.replace(/^\/+|\/+$/g, "") || "index";
  for (const path of [`pages/${segments}.vue`, `pages/${segments}/index.vue`, `app/pages/${segments}.vue`])
    if (files.has(path)) return path;
  return null;
}

function vueTemplate(source) {
  const start = source.indexOf("<template>");
  const end = source.lastIndexOf("</template>");
  if (start === -1 || end === -1) return "";
  return source
    .slice(start + "<template>".length, end)
    .replace(/<NuxtLink\b([^>]*)\bto=(["'])([^"']*)\2([^>]*)>/g, '<a$1href="$3"$4>')
    .replace(/<\/NuxtLink>/g, "</a>");
}

function vueScriptSetup(source) {
  return /<script\b[^>]*\bsetup\b[^>]*>([\s\S]*?)<\/script>/.exec(source)?.[1] || "";
}

function renderNuxt(files, route) {
  const path = nuxtRouteFile(files, route);
  if (!path) return null;
  const source = files.get(path);
  const config = files.get("nuxt.config.ts") || files.get("nuxt.config.js") || "export default defineNuxtConfig({})";
  const configResult = evalCalls(config.replace(/export\s+default\s+/, "module.exports = "), ["defineNuxtConfig"]);
  const appHead = configResult.calls.defineNuxtConfig[0]?.app?.head || {};
  const setup = evalCalls(vueScriptSetup(source), ["useSeoMeta", "useHead", "definePageMeta", "useServerSeoMeta"]);
  const head = {
    title: appHead.title,
    titleTemplate: appHead.titleTemplate,
    meta: [...(appHead.meta || [])],
    link: [...(appHead.link || [])],
    script: [...(appHead.script || [])],
    htmlAttrs: { ...(appHead.htmlAttrs || {}) }
  };
  const setMeta = (attr, key, content) => {
    head.meta = head.meta.filter((meta) => meta[attr] !== key);
    if (content !== undefined && content !== null) head.meta.push({ [attr]: key, content });
  };
  for (const call of setup.calls.useHead) {
    if (call.title !== undefined) head.title = call.title;
    if (call.titleTemplate !== undefined) head.titleTemplate = call.titleTemplate;
    for (const meta of call.meta || [])
      setMeta(meta.name ? "name" : "property", meta.name || meta.property, meta.content);
    for (const link of call.link || []) {
      head.link = head.link.filter((item) => !(item.rel === link.rel && link.rel === "canonical"));
      head.link.push(link);
    }
    head.script.push(...(call.script || []));
    Object.assign(head.htmlAttrs, call.htmlAttrs || {});
  }
  for (const call of [...setup.calls.useSeoMeta, ...setup.calls.useServerSeoMeta]) {
    if (call.title !== undefined) head.title = call.title;
    for (const [key, [attr, name]] of Object.entries(SEO_META))
      if (call[key] !== undefined) setMeta(attr, name, call[key]);
  }
  const lang = head.htmlAttrs.lang;
  const headTags = [
    tag("meta", { charset: "utf-8" }),
    tag("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
    ...headObjectTags(head)
  ];
  return `<!DOCTYPE html><html${lang ? ` lang="${escapeAttr(lang)}"` : ""}><head>${headTags.join("")}</head><body><div id="__nuxt">${vueTemplate(source)}</div></body></html>`;
}

function evalString(expression) {
  return new Function(`return (${expression});`)();
}

function svelteMarkup(source) {
  return source
    .replace(/^<script\b[^>]*>[\s\S]*?^<\/script>/gm, "")
    .replace(/\{@html\s+((?:"(?:[^"\\]|\\.)*")|(?:'(?:[^'\\]|\\.)*'))\s*\}/g, (match, literal) => evalString(literal));
}

function renderSvelteKit(files, route) {
  const segments = route.replace(/^\/+|\/+$/g, "");
  const path = `src/routes/${segments ? `${segments}/` : ""}+page.svelte`;
  if (!files.has(path)) return null;
  const source = files.get(path);
  let head = "";
  const body = svelteMarkup(
    source.replace(/<svelte:head>([\s\S]*?)<\/svelte:head>/g, (match, inner) => {
      head += inner;
      return "";
    })
  );
  const shell =
    files.get("src/app.html") ||
    "<!doctype html><html><head>%sveltekit.head%</head><body>%sveltekit.body%</body></html>";
  return shell
    .replaceAll("%sveltekit.assets%", "")
    .replace("%sveltekit.head%", svelteMarkup(head))
    .replace("%sveltekit.body%", `<div>${body}</div>`);
}

function stripFrontmatter(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  return match ? { frontmatter: match[1], body: source.slice(match[0].length) } : { frontmatter: "", body: source };
}

function astroAttributes(text) {
  const props = {};
  for (const match of text.matchAll(
    /([A-Za-z_:][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*((?:"(?:[^"\\]|\\.)*")|(?:'(?:[^'\\]|\\.)*'))\s*\})/g
  ))
    props[match[1]] = match[4] !== undefined ? evalString(match[4]) : (match[2] ?? match[3]);
  return props;
}

function astroExpressions(markup, props) {
  let out = markup.replace(
    /<(\w+)([^>]*?)\sset:html=\{\s*((?:"(?:[^"\\]|\\.)*")|(?:'(?:[^'\\]|\\.)*'))\s*\}([^>]*?)\s*\/>/g,
    (match, name, before, literal, after) => `<${name}${before}${after}>${evalString(literal)}</${name}>`
  );
  out = out.replace(/\{(\w+)\s*&&\s*\(?\s*(<[\s\S]*?\/>)\s*\)?\s*\}/g, (match, name, element) =>
    props[name] ? element : ""
  );
  out = out.replace(/([A-Za-z_:][\w:-]*)=\{(\w+)\}/g, (match, attr, name) =>
    props[name] === undefined || props[name] === null ? "" : `${attr}="${escapeAttr(props[name])}"`
  );
  out = out.replace(/\{(\w+)\}/g, (match, name) => (props[name] === undefined ? "" : escapeText(props[name])));
  out = out.replace(/\{\s*JSON\.stringify\((\w+)\)\s*\}/g, (match, name) =>
    props[name] ? JSON.stringify(props[name]) : ""
  );
  return out;
}

function renderAstro(files, route) {
  const segments = route.replace(/^\/+|\/+$/g, "") || "index";
  const path = [`src/pages/${segments}.astro`, `src/pages/${segments}/index.astro`].find((name) => files.has(name));
  if (!path) return null;
  const { frontmatter, body } = stripFrontmatter(files.get(path));
  const imports = new Map(
    [...frontmatter.matchAll(/import\s+(\w+)\s+from\s+["']([^"']+\.astro)["']/g)].map((match) => [
      match[1],
      join(dirname(path), match[2]).replace(/\\/g, "/")
    ])
  );
  let html = body;
  for (const [name, layoutPath] of imports) {
    const pattern = new RegExp(`<${name}\\b([^>]*)>([\\s\\S]*?)<\\/${name}>`);
    const match = pattern.exec(html);
    if (!match || !files.has(layoutPath)) continue;
    const props = astroAttributes(match[1]);
    const layout = stripFrontmatter(files.get(layoutPath)).body;
    const rendered = astroExpressions(layout, props).replace(/<slot\s*\/>/, match[2]);
    html = html.slice(0, match.index) + rendered + html.slice(match.index + match[0].length);
  }
  const scriptBlock = /<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script\b[^>]*>/gi;
  let previous;
  do {
    previous = html;
    html = html.replace(scriptBlock, "");
  } while (html !== previous);
  return doc(html.trim());
}

function remixRouteFile(files, route) {
  const segments = route.replace(/^\/+|\/+$/g, "");
  const routesConfig = files.get("app/routes.ts");
  if (routesConfig) {
    const index = /\bindex\(\s*["']([^"']+)["']\s*\)/.exec(routesConfig)?.[1];
    if (!segments) return index ? `app/${index}` : null;
    for (const match of routesConfig.matchAll(/\broute\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/g))
      if (match[1].replace(/^\/+|\/+$/g, "") === segments) return `app/${match[2]}`;
    return null;
  }
  const name = segments ? segments.replace(/\//g, ".") : "_index";
  return ["tsx", "jsx"].map((ext) => `app/routes/${name}.${ext}`).find((path) => files.has(path)) || null;
}

async function renderRemix(files, route) {
  const path = remixRouteFile(files, route);
  if (!path || !files.has(path)) return null;
  const root = ["app/root.tsx", "app/root.jsx"].find((name) => files.has(name));
  const entry = `
    import * as Root from "./${root}";
    import * as Route from "./${path}";
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    export function render() {
      globalThis.__sfkMeta = typeof Route.meta === "function" ? Route.meta({ params: {}, data: undefined, location: { pathname: "${route}" } }) : [];
      globalThis.__sfkOutlet = createElement(Route.default);
      const app = Root.Layout ? createElement(Root.Layout, { children: createElement(Root.default) }) : createElement(Root.default);
      return renderToStaticMarkup(app);
    }`;
  const stub = join(STUBS, "remix.jsx");
  const mod = await runBundle(files, entry, { "@remix-run/react": stub, "react-router": stub });
  return doc(mod.render());
}

async function renderViteSpa(files, route, origin, { browser = false } = {}) {
  const shell = files.get("index.html");
  if (!shell || !browser) return shell || null;
  const slug = route.replace(/^\/+|\/+$/g, "");
  const name = slug ? slug[0].toUpperCase() + slug.slice(1) : "Index";
  const page = ["tsx", "jsx"].map((ext) => `src/pages/${name}.${ext}`).find((path) => files.has(path));
  if (!page) return shell;
  const entry = `
    import Page from "./${page}";
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    export function render() {
      return renderToStaticMarkup(createElement(Page));
    }`;
  const mod = await runBundle(files, entry);
  return shell.replace(/<div id="root"><\/div>/, `<div id="root">${mod.render()}</div>`);
}

function renderHtml(files, route) {
  const slug = route.replace(/^\/+/, "");
  const names = !slug ? ["index.html"] : [`${slug.replace(/\/$/, "")}.html`, `${slug.replace(/\/$/, "")}/index.html`];
  for (const root of ["", "public/"])
    for (const name of names) if (files.has(`${root}${name}`)) return files.get(`${root}${name}`);
  return null;
}

export const RENDERERS = {
  html: { render: renderHtml, publicDir: "" },
  "next-app": { render: renderNextApp, publicDir: "public/" },
  "next-pages": { render: renderNextPages, publicDir: "public/" },
  nuxt: { render: renderNuxt, publicDir: "public/" },
  sveltekit: { render: renderSvelteKit, publicDir: "static/" },
  astro: { render: renderAstro, publicDir: "public/" },
  remix: { render: renderRemix, publicDir: "public/" },
  "react-router": { render: renderRemix, publicDir: "public/" },
  "vite-spa": { render: renderViteSpa, publicDir: "public/" }
};
