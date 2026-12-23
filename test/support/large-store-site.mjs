/** @description A store-like test site of `pages` pages for Deep crawl memory tests: a 60-link header and footer on every page, 40 related links, 8 images and real text. Before the memory fix one such page cost 96 KB in a crawl checkpoint. */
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

/** @description The store as an in-process fetch: no sockets, so a busy machine can't time a request out or drop it, and two
 * crawls of the store always see the same answers. `served()` counts the requests answered so far, which a test can use
 * as a clock that only moves when the crawl does. @returns {Promise<{ origin: string, fetch: typeof fetch, served: () => number, close: () => void }>} */
export async function serveStore(pages) {
  const origin = "http://127.0.0.1:8787";
  let served = 0;
  /** @description Answers one request the way a store's server would. @param {string | URL | Request} input */
  const storeFetch = async (input) => {
    served += 1;
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const match = /^\/p?(\d*)$/.exec(url.pathname);
    const response = match
      ? new Response(storePage(Number(match[1] || 0), pages), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" }
        })
      : new Response("x", {
          status: url.pathname.startsWith("/img/") ? 200 : 404,
          headers: { "content-type": "image/jpeg" }
        });
    Object.defineProperty(response, "url", { value: url.href });
    return response;
  };
  return { origin, fetch: /** @type {typeof fetch} */ (storeFetch), served: () => served, close: () => {} };
}

/** @description A browser that renders by fetching the page from the store and reading the same facts the static pass reads. @param {typeof fetch} storeFetch */
function fakeBrowser(storeFetch) {
  return {
    async newPage() {
      let html = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await storeFetch(url);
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

/** @description An audit engine that reaches only the given store, with the fake browser, for crawling it. @param {{ fetch: typeof fetch }} store */
export function storeEngine(store, clock) {
  return createAuditEngine({
    fetchImpl: store.fetch,
    launchBrowser: async () => fakeBrowser(store.fetch),
    pagespeedDisabled: true,
    allowLocalAudits: true,
    ...(clock ? { clock } : {})
  });
}
