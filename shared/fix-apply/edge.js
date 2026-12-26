import { validateOp } from "./ops.js";
import { htmlToMarkdown } from "../agent-readiness.js";

/** @typedef {import("./ops.js").FixOpInput} FixOpInput */
/** @typedef {import("./types").CheckedOp} CheckedOp */

/** @param {string} pageUrl */
const pathKey = (pageUrl) => {
  const url = new URL(pageUrl);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  return `${path}${url.search}`;
};

/** @param {FixOpInput[]} [ops]
 * @param {string} [siteHost] */
export function edgeFixMap(ops = [], siteHost = "") {
  /** @type {Record<string, Record<string, string>>} */
  const pages = {};
  const skipped = [];
  for (const raw of ops) {
    const checked =
      /** @type {CheckedOp} @description validateOp returns op (with a string or null value) exactly when ok is true */ (
        validateOp(raw, siteHost)
      );
    if (
      !checked.ok ||
      checked.op.value === null ||
      checked.op.key.startsWith("link:") ||
      checked.op.key === "crawlCleanup"
    ) {
      skipped.push({
        pageUrl: raw?.pageUrl || "",
        key: raw?.key || "",
        reason: !checked.ok ? checked.error : checked.op.value === null ? "removal" : "needs the CMS"
      });
      continue;
    }
    const key = pathKey(checked.op.pageUrl);
    pages[key] = { ...pages[key], [checked.op.key]: checked.op.value };
  }
  return { pages, count: Object.values(pages).reduce((sum, fields) => sum + Object.keys(fields).length, 0), skipped };
}

/** @param {unknown} value */
const scriptJson = (value) =>
  JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

const PATH_OF = `function pathOf(url) {
  const path = url.pathname.length > 1 ? url.pathname.replace(/\\/+$/, "") : "/";
  return FIXES[path + url.search] ? path + url.search : path;
}`;

/** @param {{ sitemaps?: string[], llmsTxt?: boolean, origin?: string }} [options] */
export function agentLinks({ sitemaps = [], llmsTxt = false, origin = "" } = {}) {
  const links = sitemaps.slice(0, 3).map((url) => `<${url}>; rel="sitemap"`);
  if (llmsTxt && origin) links.push(`<${origin}/llms.txt>; rel="describedby"; type="text/plain"`);
  return links.join(", ");
}

/** @param {FixOpInput[]} [ops]
 * @param {{ siteHost?: string, generatedAt?: string, markdown?: boolean, links?: string }} [options] */
export function edgeWorkerScript(ops = [], { siteHost = "", generatedAt = "", markdown = true, links = "" } = {}) {
  const { pages, count } = edgeFixMap(ops, siteHost);
  return `// SEO Fix Kit edge fixes for ${siteHost || "your site"}${generatedAt ? `, generated ${generatedAt}` : ""}.
// ${count} fix${count === 1 ? "" : "es"}. Deploy as a Cloudflare Worker with the route ${siteHost || "example.com"}/*.
// Crawlers and visitors get the fixed HTML. Remove a page from FIXES once your CMS has the fix.
// AI agents that send "Accept: text/markdown" get the same page as Markdown (set MARKDOWN to false to stop).
const FIXES = ${scriptJson(pages)};
const MARKDOWN = ${markdown ? "true" : "false"};
const LINKS = ${JSON.stringify(links || "")};
const htmlToMarkdown = ${htmlToMarkdown.toString()};

const META = {
  description: ["name", "description"],
  robots: ["name", "robots"],
  "og:title": ["property", "og:title"],
  "og:description": ["property", "og:description"],
  "og:image": ["property", "og:image"]
};

const escapeAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const escapeText = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const rawAttr = (value) => String(value).replace(/&/g, "&amp;");
const readAttr = (value) => String(value).replace(/&(amp|#38|#x26);/gi, "&");

${PATH_OF}

const SIGNAL = FIXES["/robots.txt"]?.contentSignal || "";

function withSignal(text) {
  if (!SIGNAL || /^\\s*content-signal\\s*:/im.test(text)) return text;
  const lines = String(text).split("\\n");
  const star = lines.findIndex((line) => /^\\s*user-agent\\s*:\\s*\\*\\s*$/i.test(line));
  if (star === -1) return "User-agent: *\\nContent-Signal: " + SIGNAL + "\\nAllow: /\\n\\n" + text;
  lines.splice(star + 1, 0, "Content-Signal: " + SIGNAL);
  return lines.join("\\n");
}

export default {
  async fetch(request) {
    const wantsMarkdown = MARKDOWN && request.method === "GET" && /text\\/markdown/i.test(request.headers.get("accept") || "");
    if (wantsMarkdown) {
      const headers = new Headers(request.headers);
      headers.set("accept", "text/html");
      request = new Request(request, { headers });
    }
    const fields = FIXES[pathOf(new URL(request.url))];
    if (fields?.redirect && fields.redirect !== request.url && (request.method === "GET" || request.method === "HEAD"))
      return new Response(null, {
        status: 301,
        headers: { location: fields.redirect, "cache-control": "max-age=300" }
      });
    const isRobots = new URL(request.url).pathname === "/robots.txt";
    if (fields?.robotsTxt && (request.method === "GET" || request.method === "HEAD"))
      return new Response(request.method === "HEAD" ? null : withSignal(fields.robotsTxt), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "max-age=300" }
      });
    if (isRobots && SIGNAL && request.method === "GET") {
      const origin = await fetch(request.clone());
      if (!origin.ok) return origin;
      const headers = new Headers(origin.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      return new Response(withSignal(await origin.text()), { status: origin.status, headers });
    }
    const indexNowKey = FIXES["/robots.txt"]?.indexNowKey;
    if (
      indexNowKey &&
      new URL(request.url).pathname === "/" + indexNowKey + ".txt" &&
      (request.method === "GET" || request.method === "HEAD")
    )
      return new Response(request.method === "HEAD" ? null : indexNowKey, {
        headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" }
      });
    if (fields && request.method === "GET") {
      const headers = new Headers(request.headers);
      headers.delete("if-none-match");
      headers.delete("if-modified-since");
      request = new Request(request, { headers });
    }
    const response = await fetch(request);
    const type = response.headers.get("content-type") || "";
    if (request.method !== "GET" || !type.includes("text/html")) return response;
    let fixed = response;
    if (fields) {
      const rewritten = await rewrite(response, fields);
      fixed = new Response(rewritten.body, rewritten);
      fixed.headers.delete("etag");
      fixed.headers.delete("last-modified");
    }
    if (wantsMarkdown) {
      const markdown = htmlToMarkdown(await fixed.text(), request.url);
      const headers = new Headers(fixed.headers);
      headers.set("content-type", "text/markdown; charset=utf-8");
      headers.set("x-markdown-tokens", String(Math.ceil(markdown.length / 4)));
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.append("vary", "Accept");
      if (SIGNAL) headers.set("content-signal", SIGNAL);
      return new Response(markdown, { status: fixed.status, headers });
    }
    if (!MARKDOWN && !LINKS && !SIGNAL) return fixed;
    const out = new Response(fixed.body, fixed);
    if (SIGNAL) out.headers.set("content-signal", SIGNAL);
    if (MARKDOWN) {
      out.headers.append("vary", "Accept");
      out.headers.append("link", "<" + request.url + '>; rel="alternate"; type="text/markdown"');
    }
    if (LINKS && new URL(request.url).pathname === "/") out.headers.append("link", LINKS);
    return out;
  }
};

function rewrite(response, fields) {
    const seen = new Set();
    let rewriter = new HTMLRewriter();
    let iconTitle = false;
    if (fields.title !== undefined)
      rewriter = rewriter.on("svg title", { element: () => void (iconTitle = true) }).on("title", {
        element(element) {
          if (iconTitle) return void (iconTitle = false);
          seen.add("title");
          element.setInnerContent(escapeText(fields.title), { html: true });
        }
      });
    for (const [key, [attr, name]] of Object.entries(META)) {
      if (fields[key] === undefined) continue;
      rewriter = rewriter.on(\`meta[\${attr}="\${name}" i]\`, {
        element(element) {
          if (seen.has(key)) return element.remove();
          seen.add(key);
          element.setAttribute("content", rawAttr(fields[key]));
        }
      });
    }
    if (fields.canonical !== undefined)
      rewriter = rewriter.on('link[rel="canonical" i]', {
        element(element) {
          if (seen.has("canonical")) return element.remove();
          seen.add("canonical");
          element.setAttribute("href", rawAttr(fields.canonical));
        }
      });
    const alts = new Map(
      Object.entries(fields)
        .filter(([key]) => key.startsWith("alt:"))
        .map(([key, value]) => [key.slice(4), value])
    );
    if (alts.size)
      rewriter = rewriter.on("img[src]", {
        element(element) {
          let src;
          try {
            src = new URL(readAttr(element.getAttribute("src")), response.url || "https://invalid/");
          } catch {
            return;
          }
          src.hash = "";
          if (alts.has(src.href)) element.setAttribute("alt", rawAttr(alts.get(src.href)));
        }
      });
    rewriter = rewriter.on("head", {
      element(element) {
        element.onEndTag((end) => {
          const add = [];
          if (fields.title !== undefined && !seen.has("title")) add.push(\`<title>\${escapeText(fields.title)}</title>\`);
          for (const [key, [attr, name]] of Object.entries(META))
            if (fields[key] !== undefined && !seen.has(key))
              add.push(\`<meta \${attr}="\${name}" content="\${escapeAttr(fields[key])}">\`);
          if (fields.canonical !== undefined && !seen.has("canonical"))
            add.push(\`<link rel="canonical" href="\${escapeAttr(fields.canonical)}">\`);
          if (fields.jsonLd !== undefined)
            add.push(
              \`<script type="application/ld+json">\${fields.jsonLd.replace(/</g, "\\\\u003c")}</script>\`
            );
          if (add.length) end.before(add.join(""), { html: true });
        });
      }
    });
    return rewriter.transform(response);
}
`;
}

/** @param {FixOpInput[]} [ops]
 * @param {{ siteHost?: string }} [options] */
export function edgeSnippetScript(ops = [], { siteHost = "" } = {}) {
  const { pages } = edgeFixMap(ops, siteHost);
  const serverOnly = Object.entries(pages).flatMap(([path, fields]) =>
    Object.keys(fields)
      .filter((key) => ["redirect", "robotsTxt", "indexNowKey", "contentSignal"].includes(key))
      .map((key) => `// Not applied by this script (use the Cloudflare Worker): ${key} for ${path}\n`)
  );
  return `<script>
/* SEO Fix Kit fixes for ${siteHost || "your site"}. Paste before </head> on every page. */
${serverOnly.join("")}(function () {
  var FIXES = ${scriptJson(pages)};
  var url = new URL(location.href);
  var path = url.pathname.length > 1 ? url.pathname.replace(/\\/+$/, "") : "/";
  var fields = FIXES[path + url.search] || FIXES[path];
  if (!fields) return;
  var head = document.head;
  function tag(selector, create) {
    var found = head.querySelector(selector);
    if (!found) {
      found = document.createElement(create[0]);
      found.setAttribute(create[1], create[2]);
      head.appendChild(found);
    }
    return found;
  }
  if (fields.title !== undefined) document.title = fields.title;
  [["description", "name"], ["robots", "name"], ["og:title", "property"], ["og:description", "property"], ["og:image", "property"]].forEach(function (pair) {
    if (fields[pair[0]] === undefined) return;
    tag('meta[' + pair[1] + '="' + pair[0] + '"]', ["meta", pair[1], pair[0]]).setAttribute("content", fields[pair[0]]);
  });
  if (fields.canonical !== undefined) tag('link[rel="canonical"]', ["link", "rel", "canonical"]).setAttribute("href", fields.canonical);
  function setAlts() {
    Object.keys(fields).forEach(function (key) {
      if (key.indexOf("alt:") !== 0) return;
      Array.prototype.forEach.call(document.images, function (image) {
        if (image.src.split("#")[0] === key.slice(4)) image.setAttribute("alt", fields[key]);
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setAlts);
  else setAlts();
  if (fields.jsonLd !== undefined) {
    var script = document.createElement("script");
    script.type = "application/ld+json";
    script.text = fields.jsonLd;
    head.appendChild(script);
  }
})();
</script>
`;
}
