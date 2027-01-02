import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, transformWithEsbuild } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { notFoundHtml } from "./worker/routes/pages.js";
import { prerender } from "./server/prerender.mjs";

// The worker-rendered public pages (worker/routes/pages.js) and the static
// 404 page load one stylesheet, /tokens.css. It is built from the same design
// files the React app imports, so the two surfaces cannot drift apart.
const SITE_STYLESHEET_PARTS = ["src/design/tokens.css", "src/design/base.css", "src/design/site.css"];
const NEW_LOOK_SITE_STYLESHEET = "src/design/new-look-site.css";

function readSiteStylesheet() {
  return SITE_STYLESHEET_PARTS.map((file) => fs.readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
}

function siteStylesheet() {
  return {
    name: "seofixkit-site-stylesheet",
    applyToEnvironment: isClient,
    configureServer(server) {
      server.middlewares.use("/tokens.css", (_request, response) => {
        response.setHeader("content-type", "text/css; charset=utf-8");
        response.end(readSiteStylesheet());
      });
      server.middlewares.use("/new-look-site.css", (_request, response) => {
        response.setHeader("content-type", "text/css; charset=utf-8");
        response.end(fs.readFileSync(new URL(NEW_LOOK_SITE_STYLESHEET, import.meta.url), "utf8"));
      });
    },
    async generateBundle() {
      const { code } = await transformWithEsbuild(readSiteStylesheet(), "tokens.css", { loader: "css", minify: true });
      this.emitFile({ type: "asset", fileName: "tokens.css", source: code });
      const newLook = await transformWithEsbuild(
        fs.readFileSync(new URL(NEW_LOOK_SITE_STYLESHEET, import.meta.url), "utf8"),
        "new-look-site.css",
        { loader: "css", minify: true }
      );
      this.emitFile({ type: "asset", fileName: "new-look-site.css", source: newLook.code });
      // Cloudflare serves 404.html for unknown paths; render it from the
      // Worker's own template so it carries the live header and footer.
      this.emitFile({ type: "asset", fileName: "404.html", source: notFoundHtml() });
    }
  };
}

// The Cloudflare plugin builds the Worker and the static assets as two Vite
// environments; the site plugins below belong only in the assets build.
function isClient(environment) {
  return environment.name === "client";
}

// Worker-rendered pages load their scripts under fixed names, so the Worker
// can link them without reading a build manifest: /tools.js for the free tools,
// /check.js for the free page check, /api-reference.js for the API reference, /quoted-fields.js for the chat form and /address.js for the address
// check in a page's closing form.
const WORKER_PAGE_SCRIPTS = {
  "tools.js": "shared/free-tools/client.js",
  "check.js": "shared/public-check/client.js",
  "address.js": "shared/public-check/address-global.js",
  "quoted-fields.js": "shared/quoted-fields.js",
  "api-reference.js": "shared/api-reference/client.js"
};

function workerPageScripts() {
  return {
    name: "seofixkit-worker-page-scripts",
    apply: "build",
    applyToEnvironment: isClient,
    buildStart() {
      for (const [fileName, source] of Object.entries(WORKER_PAGE_SCRIPTS)) {
        this.emitFile({ type: "chunk", id: fileURLToPath(new URL(source, import.meta.url)), fileName });
      }
    }
  };
}

const PRELOAD_HELPER = "\0vite/preload-helper.js";
const PLAIN_IMPORT = "\0seofixkit-plain-import";

function plainToolImports() {
  return {
    name: "seofixkit-plain-tool-imports",
    apply: "build",
    enforce: "pre",
    applyToEnvironment: isClient,
    resolveId(id, importer) {
      if (id === PRELOAD_HELPER && importer?.includes("/shared/free-tools/")) return PLAIN_IMPORT;
    },
    load(id) {
      if (id === PLAIN_IMPORT) return "export const __vitePreload = (load) => load();";
    }
  };
}

// Only the live checkers need ./live.js, and only the redirect generator needs
// ./redirects.js, so the script fetches each on those pages alone, through
// ./live-lazy.js.
// The browser's free-tools script never reads a tool's page copy (the Worker
// renders it), so the assets build leaves that copy out of the catalog. Typed
// examples, labels and select choices are left out too: the Example button reads
// them back from the form.
const TOOL_PAGE_COPY = ["title", "description", "lead", "short", "related", "name", "category"];
const FIELD_PAGE_COPY = ["faq", "howTo", "help", "placeholder", "label", "rows", "wide", "lines"];
const FIELD_BUILDERS = ["text", "url", "area", "select"];

function slimToolCatalog() {
  return {
    name: "seofixkit-slim-tool-catalog",
    apply: "build",
    applyToEnvironment: isClient,
    transform(code, id) {
      if (!id.endsWith("shared/free-tools/catalog.js")) return null;
      const cuts = [];
      const visit = (node) => {
        if (!node || typeof node.type !== "string") return;
        if (node.type === "CallExpression" && FIELD_BUILDERS.includes(node.callee.name)) {
          const [name, label, typed, chosen] = node.arguments;
          const isSelect = node.callee.name === "select";
          const extra = node.arguments[isSelect ? 4 : 3];
          const keepsExtra =
            extra &&
            (extra.type !== "ObjectExpression" ||
              extra.properties.some((property) => !FIELD_PAGE_COPY.includes(property.key?.name)));
          const dropsTyped = isSelect || typed?.type === "Literal" || typed?.name === "SAMPLE_TEXT";
          if (dropsTyped && !keepsExtra) {
            cuts.push({ start: name.end, end: node.end - 1, text: "" });
            return;
          }
          cuts.push({ start: name.end, end: (isSelect ? (chosen ?? typed) : label).end, text: "" });
          if (!isSelect && dropsTyped) cuts.push(typed);
        }
        if (node.type === "VariableDeclarator" && FIELD_BUILDERS.includes(node.id.name)) {
          const [name, label, , value] = node.init.params;
          const { properties } = node.init.body;
          const at = (key) => properties.findIndex((property) => property.key?.name === key);
          const isSelect = node.id.name === "select";
          cuts.push({ start: name.end, end: (isSelect ? value : label).end, text: "" });
          cuts.push({ start: properties[at("label")].start, end: properties[at("label") + 1].start, text: "" });
          if (isSelect)
            cuts.push({ start: properties[at("options")].start, end: properties[at("value") + 1].start, text: "" });
        }
        if (node.type === "ObjectExpression") {
          const isTool = node.properties.some((property) => ["slug", "live"].includes(property.key?.name));
          node.properties.forEach((property, index) => {
            const { key, value, start } = property;
            const name = key?.name;
            const copy = FIELD_PAGE_COPY.includes(name) && ["ArrayExpression", "Literal"].includes(value.type);
            if (copy || (isTool && TOOL_PAGE_COPY.includes(name)))
              cuts.push({ start, end: node.properties[index + 1]?.start ?? property.end, text: "" });
          });
        }
        for (const value of Object.values(node)) {
          if (Array.isArray(value)) value.forEach(visit);
          else if (value && typeof value === "object") visit(value);
        }
      };
      visit(this.parse(code));
      let out = code;
      for (const node of cuts.sort((a, b) => b.start - a.start))
        out = out.slice(0, node.start) + (node.text ?? '""') + out.slice(node.end);
      out = out.replace(/"\.\/(live|redirects)\.js"/g, '"./live-lazy.js"');
      return { code: out, map: null };
    }
  };
}

// Fill the homepage's empty #root once the assets are written, so `vite build`
// and `cf build` ship the same prerendered page.
function prerenderHomepage() {
  return {
    name: "seofixkit-prerender-homepage",
    apply: "build",
    applyToEnvironment: isClient,
    async writeBundle({ dir }, bundle) {
      const html = await prerender({
        dist: pathToFileURL(`${dir}/`),
        workspaceStyles: workspaceFiles(bundle).styles,
        homeStyles: workspaceFiles(bundle, NEW_HOME_ENTRY).styles
      });
      this.info(`prerendered / (${html.length} bytes of HTML)`);
    }
  };
}

// On signed-in pages (/beta and below) the page itself starts the account summary
// and the workspace code, instead of waiting for the first script to ask for them.
// It sits right after the charset, so no stylesheet holds it back.
// src/lib/account-warmup.js picks up the started request. Names come from the
// built chunks, so they stay right after every build.
const WORKSPACE_ENTRY = "/src/pages/beta/BetaApp.jsx";

function workspaceFiles(bundle, entry = WORKSPACE_ENTRY) {
  const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
  const start = chunks.find((chunk) => chunk.facadeModuleId?.endsWith(entry));
  if (!start) return { scripts: [], styles: [] };
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const seen = new Set();
  const visit = (chunk) => {
    if (!chunk || seen.has(chunk.fileName) || chunk.isEntry) return;
    seen.add(chunk.fileName);
    for (const name of chunk.imports) visit(byName.get(name));
  };
  visit(start);
  const picked = [...seen].map((name) => byName.get(name));
  return {
    scripts: picked.map((chunk) => `/${chunk.fileName}`),
    styles: [...new Set(picked.flatMap((chunk) => [...(chunk.viteMetadata?.importedCss || [])]))].map(
      (name) => `/${name}`
    )
  };
}

const scriptJson = (value) =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`
  );

export function workspaceEarlyStartScript({ scripts, styles }) {
  return `<script nonce="__SFK_NONCE__">(function(){var p=location.pathname;if(!(p==="/beta"||p.indexOf("/beta/")===0)||p.indexOf("/beta/admin")===0||/[?&]access=/.test(location.search))return;function ask(){return fetch("/api/account/summary",{credentials:"same-origin",headers:{accept:"application/json"}})}var d=document.documentElement;try{if(d.getAttribute("data-session")!=="none")window.__sfkAccountSummary=d.getAttribute("data-summary")==="inline"?new Promise(function(done){window.__sfkSummaryLanded=function(){var j=null;try{j=JSON.parse(document.getElementById("sfk-account-summary").textContent)}catch(e){}done(j&&j.status>=200&&j.status<600?new Response(JSON.stringify(j.body||{}),{status:j.status,headers:{"content-type":"application/json"}}):ask())}}):ask()}catch(e){}var h=document.head;function add(r,f,a){var l=document.createElement("link");l.rel=r;l.href=f;if(a)l.as=a;l.crossOrigin="";h.appendChild(l)}${scriptJson(scripts)}.forEach(function(f){add("modulepreload",f)});${scriptJson(styles)}.forEach(function(f){add("preload",f,"style")})})()</script>`;
}

// The new-look home page is a lazy chunk. When the page's own boot script has
// picked the new look (data-boot="new"), start its code and CSS with the main
// bundle instead of after it.
const NEW_HOME_ENTRY = "/src/pages/home/NewHomePage.jsx";

export function newHomeEarlyStartScript({ scripts, styles }) {
  return `<script nonce="__SFK_NONCE__">(function(){if(document.documentElement.getAttribute("data-boot")!=="new")return;var h=document.head;function add(r,f,a){var l=document.createElement("link");l.rel=r;l.href=f;if(a)l.as=a;l.crossOrigin="";h.appendChild(l)}${scriptJson(scripts)}.forEach(function(f){add("modulepreload",f)});${scriptJson(styles)}.forEach(function(f){add("preload",f,"style")})})()</script>`;
}

function newHomeEarlyStart() {
  return {
    name: "seofixkit-new-home-early-start",
    apply: "build",
    applyToEnvironment: isClient,
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        if (!context.bundle) return html;
        const files = workspaceFiles(context.bundle, NEW_HOME_ENTRY);
        if (!files.scripts.length) return html;
        const script = newHomeEarlyStartScript(files);
        return html.replace(/<meta property="og:title"/i, (meta) => `${script}\n    ${meta}`);
      }
    }
  };
}

function workspaceEarlyStart() {
  return {
    name: "seofixkit-workspace-early-start",
    apply: "build",
    applyToEnvironment: isClient,
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        if (!context.bundle) return html;
        const script = workspaceEarlyStartScript(workspaceFiles(context.bundle));
        return html.replace(/<meta charset="UTF-8" \/>/i, (charset) => `${charset}\n    ${script}`);
      }
    }
  };
}

// `cf dev` runs `vite`, and the Cloudflare plugin serves the Worker and its
// local bindings from the same dev server (https://developers.cloudflare.com/cf/projects/).
export default defineConfig({
  plugins: [
    react(),
    cloudflare(),
    siteStylesheet(),
    workerPageScripts(),
    plainToolImports(),
    slimToolCatalog(),
    prerenderHomepage(),
    workspaceEarlyStart(),
    newHomeEarlyStart()
  ],
  environments: { client: { build: { rolldownOptions: { output: { chunkFileNames: "assets/[name]-[hash:7].js" } } } } }
});
