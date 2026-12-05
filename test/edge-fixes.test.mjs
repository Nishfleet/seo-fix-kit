import assert from "node:assert/strict";
import test from "node:test";
import { edgeFixMap, edgeSnippetScript, edgeWorkerScript } from "../shared/fix-apply/edge.js";

const OPS = [
  { pageUrl: "https://shop.example.com/shoes/", key: "title", value: "Trail shoes & boots" },
  { pageUrl: "https://shop.example.com/shoes", key: "description", value: 'Grip "and" drop' },
  { pageUrl: "https://shop.example.com/shoes", key: "canonical", value: "https://shop.example.com/shoes" },
  { pageUrl: "https://shop.example.com/shoes", key: "jsonLd", value: '{"@type":"Product","name":"</script>x"}' },
  { pageUrl: "https://evil.example.org/", key: "title", value: "x" }
];

function matches(selector, name, attrs) {
  const parsed = selector.match(/^(\w+)(?:\[(\w+)="([^"]+)"\])?$/);
  return parsed[1] === name && (!parsed[2] || attrs[parsed[2]] === parsed[3]);
}

class FakeRewriter {
  handlers = [];
  on(selector, handler) {
    this.handlers.push([selector, handler]);
    return this;
  }
  async transform(response) {
    const html = await response.text();
    const edits = [];
    const endTags = [];
    let skipUntil = 0;
    for (const tag of html.matchAll(/<(\w+)([^>]*)>/g)) {
      if (tag.index < skipUntil) continue;
      const attrs = Object.fromEntries([...tag[2].matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
      const after = tag.index + tag[0].length;
      const close = html.indexOf(`</${tag[1]}>`, after);
      let inner = null;
      let removed = false;
      const element = {
        setAttribute: (key, value) => (attrs[key] = value),
        setInnerContent: (value) => (inner = value),
        remove: () => (removed = true),
        onEndTag: (callback) => endTags.push(() => callback({ before: (value) => edits.push([close, close, value]) }))
      };
      for (const [selector, handler] of this.handlers) if (matches(selector, tag[1], attrs)) handler.element(element);
      const open = `<${tag[1]}${Object.entries(attrs)
        .map(([key, value]) => ` ${key}="${value}"`)
        .join("")}>`;
      edits.push([tag.index, after, removed ? "" : open]);
      if (inner !== null) {
        edits.push([after, close, inner]);
        skipUntil = close;
      }
    }
    for (const run of endTags) run();
    let out = html;
    for (const [from, to, value] of edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]))
      out = `${out.slice(0, from)}${value}${out.slice(to)}`;
    return new Response(out, { headers: response.headers });
  }
}

async function runWorker(script, url, upstream) {
  const code = script.replace(
    "await fetch(request)",
    `new Response(${JSON.stringify(upstream)}, { headers: { "content-type": "text/html" } })`
  );
  globalThis.HTMLRewriter = FakeRewriter;
  try {
    const worker = (await import(`data:text/javascript,${encodeURIComponent(code)}`)).default;
    return await (await worker.fetch(new Request(url))).text();
  } finally {
    delete globalThis.HTMLRewriter;
  }
}

test("edge fixes keep only valid fixes on the site, keyed by path", () => {
  const map = edgeFixMap(OPS, "shop.example.com");
  assert.deepEqual(Object.keys(map.pages), ["/shoes"]);
  assert.equal(map.count, 4);
  assert.equal(map.skipped.length, 1);
});

test("the edge worker rewrites the title, meta and canonical, drops duplicates and adds JSON-LD", async () => {
  const script = edgeWorkerScript(OPS, { siteHost: "shop.example.com" });
  const html = await runWorker(
    script,
    "https://shop.example.com/shoes",
    '<html><head><title>Old</title><meta name="description" content="old"><meta name="description" content="dupe"></head><body>hi</body></html>'
  );
  assert.match(html, /<title>Trail shoes &amp; boots<\/title>/);
  assert.match(html, /<meta name="description" content="Grip "and" drop">/);
  assert.equal(html.match(/name="description"/g).length, 1);
  assert.match(html, /<link rel="canonical" href="https:\/\/shop.example.com\/shoes">/);
  assert.match(
    html,
    /<script type="application\/ld\+json">\{"@type":"Product","name":"\\u003c\/script>x"\}<\/script><\/head>/
  );
  const untouched = "<html><head><title>Old</title></head></html>";
  assert.equal(await runWorker(script, "https://shop.example.com/other", untouched), untouched);
});

test("the snippet carries the same fixes and can't break out of its script tag", () => {
  const snippet = edgeSnippetScript(OPS, { siteHost: "shop.example.com" });
  assert.equal(snippet.match(/<\/script\s*>/gi).length, 1);
  assert.match(snippet, /"title": "Trail shoes & boots"/);
  assert.doesNotThrow(() => new Function(snippet.replace(/^<script>|<\/script\s*>\s*$/gi, "")));
});
