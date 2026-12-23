/** @description A store-like test site of `pages` pages for Deep crawl memory tests: a 60-link header and footer on every page, 40 related links, 8 images and real text. Before the memory fix one such page cost 96 KB in a crawl checkpoint. */
import http from "node:http";
import { createAuditEngine, extractStaticFacts } from "../../shared/audit-engine.js";

/** @description The HTML of page `index` of a `pages`-page store. */
export function storePage(index, pages) {
  const nav = Array.from({ length: 60 }, (_, i) => `<a href="/p${(i * 17) % pages}">Section ${i}</a>`).join(" ");
  const related = Array.from(
    { length: 40 },
    (_, k) => `<a href="/p${(index * 31 + k * 7) % pages}">Related article ${k} about topic ${index}</a>`
  ).join("\n");
  const images = Array.from(
    { length: 8 },
    (_, k) => `<img src="/img/${index}-${k}.jpg" alt="Picture ${k}" width="600" height="400">`
  ).join("");
  return `<!doctype html><html lang="en"><head><title>Page ${index} of a large store with many products</title>
<meta name="description" content="Page ${index} describes one product in a store used to measure deep crawl memory.">
<link rel="canonical" href="/p${index}"></head>
<body><header><nav>${nav}</nav></header><h1>Product ${index}</h1>${images}
<article>${"<p>Plain words describing this product, its uses and its care in some detail. </p>".repeat(60)}</article>
<aside>${related}</aside><footer>${nav}</footer></body></html>`;
}

/** @description Serves the store on a free local port. `served()` counts the requests answered so far, which a test can use as a clock that only moves when the crawl does. @returns {Promise<{ origin: string, served: () => number, close: () => void }>} */
export async function serveStore(pages) {
  let served = 0;
  const server = http.createServer((request, response) => {
    served += 1;
    const match = /^\/p?(\d*)$/.exec(request.url || "");
    if (!match) {
      response.writeHead(request.url?.startsWith("/img/") ? 200 : 404, { "content-type": "image/jpeg" });
      response.end("x");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(storePage(Number(match[1] || 0), pages));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, served: () => served, close: () => server.close() };
}

/** @description A browser that renders by fetching the page and reading the same facts the static pass reads. */
function fakeBrowser() {
  return {
    async newPage() {
      let html = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await fetch(url);
          html = await response.text();
          finalUrl = response.url;
          return { status: () => response.status };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          return { source: "rendered-dom", ...extractStaticFacts(html, finalUrl) };
        },
        async close() {}
      };
    },
    async close() {}
  };
}

/** @description An audit engine with the fake browser, for crawling the local store. */
export function storeEngine(clock) {
  return createAuditEngine({
    launchBrowser: async () => fakeBrowser(),
    pagespeedDisabled: true,
    allowLocalAudits: true,
    ...(clock ? { clock } : {})
  });
}
