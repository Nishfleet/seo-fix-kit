import { validateOp } from "./ops.js";

const pathKey = (pageUrl) => {
  const url = new URL(pageUrl);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  return `${path}${url.search}`;
};

export function edgeFixMap(ops = [], siteHost = "") {
  const pages = {};
  const skipped = [];
  for (const raw of ops) {
    const checked = validateOp(raw, siteHost);
    if (!checked.ok || checked.op.value === null) {
      skipped.push({
        pageUrl: raw?.pageUrl || "",
        key: raw?.key || "",
        reason: checked.ok ? "removal" : checked.error
      });
      continue;
    }
    const key = pathKey(checked.op.pageUrl);
    pages[key] = { ...pages[key], [checked.op.key]: checked.op.value };
  }
  return { pages, count: Object.values(pages).reduce((sum, fields) => sum + Object.keys(fields).length, 0), skipped };
}

const scriptJson = (value) =>
  JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

const PATH_OF = `function pathOf(url) {
  const path = url.pathname.length > 1 ? url.pathname.replace(/\\/+$/, "") : "/";
  return FIXES[path + url.search] ? path + url.search : path;
}`;

export function edgeWorkerScript(ops = [], { siteHost = "", generatedAt = "" } = {}) {
  const { pages, count } = edgeFixMap(ops, siteHost);
  return `// SEO Fix Kit edge fixes for ${siteHost || "your site"}${generatedAt ? `, generated ${generatedAt}` : ""}.
// ${count} fix${count === 1 ? "" : "es"}. Deploy as a Cloudflare Worker with the route ${siteHost || "example.com"}/*.
// Crawlers and visitors get the fixed HTML. Remove a page from FIXES once your CMS has the fix.
const FIXES = ${scriptJson(pages)};

const META = {
  description: ["name", "description"],
  "og:title": ["property", "og:title"],
  "og:description": ["property", "og:description"],
  "og:image": ["property", "og:image"]
};

const escapeAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const escapeText = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;");

${PATH_OF}

export default {
  async fetch(request) {
    const response = await fetch(request);
    const type = response.headers.get("content-type") || "";
    if (request.method !== "GET" || !type.includes("text/html")) return response;
    const fields = FIXES[pathOf(new URL(request.url))];
    if (!fields) return response;
    const seen = new Set();
    let rewriter = new HTMLRewriter();
    if (fields.title !== undefined)
      rewriter = rewriter.on("title", {
        element(element) {
          seen.add("title");
          element.setInnerContent(escapeText(fields.title), { html: true });
        }
      });
    for (const [key, [attr, name]] of Object.entries(META)) {
      if (fields[key] === undefined) continue;
      rewriter = rewriter.on(\`meta[\${attr}="\${name}"]\`, {
        element(element) {
          if (seen.has(key)) return element.remove();
          seen.add(key);
          element.setAttribute("content", fields[key]);
        }
      });
    }
    if (fields.canonical !== undefined)
      rewriter = rewriter.on('link[rel="canonical"]', {
        element(element) {
          if (seen.has("canonical")) return element.remove();
          seen.add("canonical");
          element.setAttribute("href", fields.canonical);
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
            src = new URL(element.getAttribute("src"), response.url || "https://invalid/");
          } catch {
            return;
          }
          src.hash = "";
          if (alts.has(src.href)) element.setAttribute("alt", alts.get(src.href));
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
};
`;
}

export function edgeSnippetScript(ops = [], { siteHost = "" } = {}) {
  const { pages } = edgeFixMap(ops, siteHost);
  return `<script>
/* SEO Fix Kit fixes for ${siteHost || "your site"}. Paste before </head> on every page. */
(function () {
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
  [["description", "name"], ["og:title", "property"], ["og:description", "property"], ["og:image", "property"]].forEach(function (pair) {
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
