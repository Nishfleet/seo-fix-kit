import assert from "node:assert/strict";
import test from "node:test";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { detectFramework, reportFramework } from "../shared/framework-detect.js";

const page = (head = "", body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

const CASES = [
  [
    "next-pages",
    page("", '<div id="__next"><h1>Hi</h1></div><script id="__NEXT_DATA__" type="application/json">{}</script>')
  ],
  [
    "next-app",
    page(
      '<script src="/_next/static/chunks/app/layout-1.js" async></script>',
      "<h1>Hi</h1><script>(self.__next_f=self.__next_f||[]).push([0])</script>"
    )
  ],
  [
    "nuxt",
    page("", '<div id="__nuxt"><h1>Hi</h1></div><script type="application/json" id="__NUXT_DATA__">[]</script>')
  ],
  [
    "sveltekit",
    page(
      '<link href="/_app/immutable/entry/start.js" rel="modulepreload">',
      '<div style="display: contents"><h1>Hi</h1></div>'
    )
  ],
  ["astro", page('<meta name="generator" content="Astro v5.7.0">', "<h1>Hi</h1>")],
  ["astro", page("", '<astro-island uid="1" component-url="/_astro/Counter.js"></astro-island>')],
  ["remix", page("", "<h1>Hi</h1><script>window.__remixContext = {};</script>")],
  ["react-router", page("", "<h1>Hi</h1><script>window.__reactRouterContext = {};</script>")],
  [
    "vite-spa",
    page('<script type="module" crossorigin src="/assets/index-BxQ2k9.js"></script>', '<div id="root"></div>')
  ],
  [
    "wordpress",
    page(
      '<meta name="generator" content="WordPress 6.8">',
      '<img src="https://a.example/wp-content/uploads/x.jpg" alt="">'
    )
  ],
  ["shopify", page('<link rel="stylesheet" href="//cdn.shopify.com/s/files/1/theme.css">', "")],
  ["webflow", '<!doctype html><html data-wf-page="abc" data-wf-site="def"><head></head><body></body></html>'],
  ["html", page("<title>Plain</title>", "<h1>Plain</h1><p>Just HTML.</p>")]
];

test("the framework is read from the HTML the server sends", () => {
  for (const [id, html] of CASES) assert.equal(detectFramework(html).id, id, html.slice(0, 120));
});

test("an AI builder is named when the SPA shows its marks", () => {
  const lovable = detectFramework(
    page(
      '<meta property="og:image" content="https://lovable.dev/opengraph-image-p98pqg.png"><script type="module" src="/assets/index-a1.js"></script>',
      '<div id="root"></div>'
    )
  );
  assert.equal(lovable.family, "vite-spa");
  assert.equal(lovable.builder, "lovable");
  assert.match(lovable.name, /Lovable/);
});

test("static facts and the report carry the detected framework", () => {
  const facts = extractStaticFacts(
    page("", '<div id="__nuxt"><h1>Hi</h1></div><script>window.__NUXT__={}</script>'),
    "https://a.example/"
  );
  assert.equal(facts.framework.family, "nuxt");
  assert.equal(reportFramework({ pages: [{ static: facts }] }).id, "nuxt");
  assert.equal(reportFramework({ pages: [] }), null);
});
