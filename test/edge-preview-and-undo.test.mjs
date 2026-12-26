import assert from "node:assert/strict";
import test from "node:test";
import { Miniflare } from "miniflare";
import { edgeFixMap, edgeSnippetScript, edgeWorkerScript } from "../shared/fix-apply/edge.js";

const HOST = "shop.example.com";
const ORIGIN = `https://${HOST}`;
const PIECES = [
  '"',
  "'",
  "&",
  "&amp;",
  "&copy;",
  "&#39;",
  " < ",
  ">",
  "é",
  "漢字",
  "עברית",
  "🙂",
  "$&",
  "`",
  "${x}",
  "\\"
];

let seed = 20261226;
const random = (limit) => {
  seed = (seed * 48271) % 2147483647;
  return seed % limit;
};
const words = (count) =>
  Array.from({ length: count }, () => (random(2) ? PIECES[random(PIECES.length)] : `w${random(100)}`)).join(" ");

const IMAGE = `${ORIGIN}/a.png?w=1&h=2`;
const PAGES = Array.from({ length: 24 }, (_, index) => {
  const long = index % 8 === 0;
  return {
    path: `/p${index}`,
    values: {
      title: `T ${words(long ? 40 : 6)}`.slice(0, 300),
      description: `D ${words(long ? 150 : 8)}`.slice(0, 1000),
      "og:title": `O ${words(5)}`,
      canonical: `${ORIGIN}/p${index}?copy=1&reg;=2`,
      jsonLd: JSON.stringify({ "@type": "Thing", name: `</script><!-- ${words(6)}\u2028` }),
      [`alt:${IMAGE}`]: `A ${words(4)}`
    },
    hasTags: index % 2 === 0
  };
});
const OPS = PAGES.flatMap(({ path, values }) =>
  Object.entries(values).map(([key, value]) => ({ pageUrl: `${ORIGIN}${path}`, key, value }))
);

const upstream = (hasTags) =>
  `<!doctype html><html><head>\r\n${
    hasTags
      ? '<title>Old</title><meta name="Description" content="old"><meta property="og:title" content="old"><link rel="Canonical" href="/old">'
      : ""
  }</head><body><svg><title>Cart icon</title></svg><img src="https://shop.example.com/a.png?w=1&amp;h=2" alt="old">Zoë &amp; co</body></html>`;

const EXTRA = [
  { pageUrl: `${ORIGIN}/from/`, key: "redirect", value: `${ORIGIN}/from` },
  { pageUrl: `${ORIGIN}/a`, key: "redirect", value: `${ORIGIN}/a/` }
];

async function start(script) {
  const stub = `const UPSTREAM = async (request) => request.headers.get("if-none-match") === '"v1"'
    ? new Response(null, { status: 304 })
    : new Response(${JSON.stringify([upstream(false), upstream(true)])}[Number(new URL(request.url).pathname.slice(2)) % 2 === 0 ? 1 : 0],
        { headers: { "content-type": "text/html; charset=utf-8", etag: '"v1"', "last-modified": "Thu, 01 Jan 2026 00:00:00 GMT" } });\n`;
  const contents = stub + script.replace("await fetch(request)", "await UPSTREAM(request)");
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "edge",
          compatibilityDate: "2025-01-01",
          manifest: { mainModule: "index.js", modulesRoot: "/", modules: { "index.js": { type: "esm", contents } } }
        }
      }
    ]
  });
  const get = (path, headers = {}) => mf.dispatchFetch(`${ORIGIN}${path}`, { headers, redirect: "manual" });
  return { get, stop: () => mf.dispose() };
}

const decode = (value) => {
  assert.doesNotMatch(value, /&(?!amp;|quot;|lt;)/, "every & a browser would read is escaped");
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
};
const only = (html, pattern) => {
  const found = [...html.matchAll(pattern)];
  assert.equal(found.length, 1, `${pattern} in ${html}`);
  return found[0][1];
};

test("what the edge Worker serves reads back as exactly the previewed values", async () => {
  const preview = edgeFixMap(OPS, HOST).pages;
  const worker = await start(edgeWorkerScript([...OPS, ...EXTRA], { siteHost: HOST, markdown: false }));
  try {
    for (const { path } of PAGES) {
      const response = await worker.get(path, { "if-none-match": '"v1"' });
      assert.equal(response.status, 200, "a copy cached before the fix is not revalidated");
      assert.equal(response.headers.get("etag"), null);
      assert.equal(response.headers.get("last-modified"), null);
      const html = await response.text();
      const fields = preview[path];
      const head = html.slice(0, html.indexOf("</head>"));
      assert.equal(decode(only(head, /<title>([^<]*)<\/title>/g)), fields.title);
      assert.equal(decode(only(head, /<meta name="description" content="([^"]*)"/gi)), fields.description);
      assert.equal(decode(only(head, /<meta property="og:title" content="([^"]*)"/g)), fields["og:title"]);
      assert.equal(decode(only(head, /<link rel="canonical" href="([^"]*)"/gi)), fields.canonical);
      assert.equal(decode(only(html, /<img [^>]*alt="([^"]*)"/g)), fields[`alt:${IMAGE}`]);
      const block = only(head, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
      assert.deepEqual(JSON.parse(block), JSON.parse(fields.jsonLd));
      assert.match(html, /<svg><title>Cart icon<\/title><\/svg>/, "an icon's own title is left alone");
      assert.match(html, /Zoë &amp; co/);
    }
    for (const [from, to] of [
      ["/from/", "/from"],
      ["/a", "/a/"]
    ]) {
      const moved = await worker.get(from);
      assert.equal(moved.status, 301);
      assert.equal(moved.headers.get("location"), `${ORIGIN}${to}`);
      assert.equal(moved.headers.get("cache-control"), "max-age=300");
      assert.equal((await worker.get(to)).status, 200, "the target does not redirect to itself");
    }
  } finally {
    await worker.stop();
  }
});

test("with the fixes taken out, the edge Worker serves the origin unchanged", async () => {
  const worker = await start(edgeWorkerScript([], { siteHost: HOST, markdown: false }));
  try {
    for (const [path, hasTags] of [
      ["/p0", true],
      ["/p1", false]
    ]) {
      const response = await worker.get(path);
      assert.equal(await response.text(), upstream(hasTags));
      assert.equal(response.headers.get("etag"), '"v1"');
      assert.equal((await worker.get(path, { "if-none-match": '"v1"' })).status, 304);
    }
  } finally {
    await worker.stop();
  }
});

test("the script tag lists the fixes it cannot apply", () => {
  const snippet = edgeSnippetScript(EXTRA, { siteHost: HOST });
  assert.match(snippet, /\/\/ Not applied by this script \(use the Cloudflare Worker\): redirect for \/a\n/);
  assert.doesNotThrow(() => new Function(snippet.slice(snippet.indexOf(">") + 1, snippet.lastIndexOf("</"))));
  assert.doesNotMatch(edgeSnippetScript(OPS, { siteHost: HOST }), /Not applied/);
});
