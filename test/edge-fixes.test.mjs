import assert from "node:assert/strict";
import test from "node:test";
import { agentLinks, edgeFixMap, edgeSnippetScript, edgeWorkerScript } from "../shared/fix-apply/edge.js";
import {
  addAgentReadinessRepairs,
  agentReadinessCheck,
  agentToolFacts,
  estimateTokens,
  htmlToMarkdown,
  summariseAgentProbes
} from "../shared/agent-readiness.js";

const OPS = [
  { pageUrl: "https://shop.example.com/shoes/", key: "title", value: "Trail shoes & boots" },
  { pageUrl: "https://shop.example.com/shoes", key: "description", value: 'Grip "and" drop' },
  { pageUrl: "https://shop.example.com/shoes", key: "canonical", value: "https://shop.example.com/shoes" },
  { pageUrl: "https://shop.example.com/shoes", key: "jsonLd", value: '{"@type":"Product","name":"</script>x"}' },
  { pageUrl: "https://evil.example.org/", key: "title", value: "x" }
];

function matches(selector, name, attrs) {
  const parsed = selector.match(/^(\w+)(?:\[(\w+)="([^"]+)"(?: i)?\])?$/);
  if (!parsed) return false;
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

test("the edge worker answers AI agents with Markdown and points the homepage at the sitemap", async () => {
  const script = edgeWorkerScript(OPS, {
    siteHost: "shop.example.com",
    links: agentLinks({
      sitemaps: ["https://shop.example.com/sitemap.xml"],
      llmsTxt: true,
      origin: "https://shop.example.com"
    })
  });
  const upstream =
    '<html><head><title>Old</title></head><body><nav><a href="/x">Menu</a></nav><main><h1>Trail shoes</h1><p>Grip &amp; drop on <a href="/care">care</a>.</p><script>evil()</script></main></body></html>';
  const code = script.replace(
    "await fetch(request)",
    `new Response(${JSON.stringify(upstream)}, { headers: { "content-type": "text/html" } })`
  );
  globalThis.HTMLRewriter = FakeRewriter;
  try {
    const worker = (await import(`data:text/javascript,${encodeURIComponent(code)}`)).default;
    const asAgent = await worker.fetch(
      new Request("https://shop.example.com/shoes", { headers: { accept: "text/markdown" } })
    );
    assert.match(asAgent.headers.get("content-type"), /text\/markdown/);
    assert.match(asAgent.headers.get("vary"), /Accept/);
    const markdown = await asAgent.text();
    assert.match(markdown, /^# Trail shoes/m);
    assert.match(markdown, /Grip & drop on \[care\]\(https:\/\/shop.example.com\/care\)\./);
    assert.doesNotMatch(markdown, /Menu|evil/);
    const home = await worker.fetch(new Request("https://shop.example.com/"));
    assert.match(home.headers.get("link"), /<https:\/\/shop.example.com\/sitemap.xml>; rel="sitemap"/);
    assert.match(home.headers.get("content-type"), /text\/html/);
  } finally {
    delete globalThis.HTMLRewriter;
  }
});

test("agent readiness levels a site from its probes and asks for Markdown, discovery files and callable forms", () => {
  const html =
    '<html><head><title>Shop</title></head><body><main><h1>Shoes</h1><form action="/search"><input type="search" name="q"></form>' +
    `<script>${"x".repeat(500_000)}</script></main></body></html>`;
  const facts = agentToolFacts(html);
  assert.deepEqual(facts.callableForms, ["search"]);
  const page = {
    url: "https://shop.example.com/",
    status: 200,
    static: {
      schemaTypes: ["Product"],
      agent: { htmlTokens: estimateTokens(html), markdownTokens: estimateTokens(htmlToMarkdown(html)), tools: facts }
    }
  };
  const agents = summariseAgentProbes({
    homeUrl: page.url,
    markdown: { ok: true, status: 200, contentType: "text/html; charset=utf-8", body: html },
    files: { ucp: { ok: true, status: 200, contentType: "text/html", body: "<html>spa</html>" } }
  });
  assert.equal(agents.files.find((file) => file.key === "ucp").present, false);
  assert.deepEqual(agents.nlweb, { checked: false, answers: false, schemaOrg: false, results: 0, types: [] });
  const nlweb = (body, contentType = "application/json") =>
    summariseAgentProbes({ files: { nlweb: { ok: true, status: 200, contentType, body } } });
  const reference = nlweb(
    JSON.stringify({
      query_id: "q1",
      results: [
        { url: "https://shop.example.com/saw", name: "Saw", schema_object: [{ "@type": "Product", name: "Saw" }] },
        { url: "https://shop.example.com/faq", name: "FAQ", schema_object: { "@type": ["FAQPage"] } }
      ]
    })
  );
  assert.equal(reference.files.find((file) => file.key === "nlweb").present, true);
  assert.deepEqual(reference.nlweb.types, ["Product", "FAQPage"]);
  const spec = nlweb(JSON.stringify({ _meta: { version: "0.55" }, content: [{ "@type": "Article", name: "Guide" }] }));
  assert.equal(spec.nlweb.schemaOrg, true);
  assert.equal(spec.nlweb.version, "0.55");
  const plain = nlweb(JSON.stringify({ results: [{ url: "https://shop.example.com/", name: "Home" }] }));
  assert.deepEqual([plain.nlweb.answers, plain.nlweb.schemaOrg], [true, false]);
  assert.equal(nlweb("<html>spa</html>", "text/html").nlweb.answers, false, "an app shell is not an endpoint");
  const check = agentReadinessCheck(
    { pages: [page], crawlerAccess: { agents } },
    { crawlerAccess: {}, discoveryFiles: { sitemapReady: false } }
  );
  assert.equal(check.kind, "store");
  assert.equal(check.level, 1);
  assert.ok(check.tokenSavingsPercent > 90);
  const issues = [];
  addAgentReadinessRepairs(check, (item) => issues.push(item.issueId));
  assert.deepEqual(issues, [
    "agent-readiness-heavy-pages",
    "agent-readiness-markdown",
    "agent-readiness-discovery",
    "agent-readiness-webmcp",
    "agent-readiness-ucp"
  ]);
  const withSitemap = agentReadinessCheck(
    { pages: [page], crawlerAccess: { agents } },
    { crawlerAccess: {}, discoveryFiles: { sitemapReady: true } }
  );
  const quieter = [];
  addAgentReadinessRepairs(withSitemap, (item) => quieter.push(item.issueId));
  assert.ok(!quieter.includes("agent-readiness-discovery"), "a findable sitemap is enough for a store");
});

test("agent checkout: ACP discovery and x402 count as checkout, a bare 402 on product pages is flagged", () => {
  const page = {
    url: "https://shop.example/p/lamp",
    finalUrl: "https://shop.example/p/lamp",
    status: 200,
    isHtml: true,
    static: { schemaTypes: ["Product"], agent: { htmlTokens: 100, markdownTokens: 50, tools: {} } }
  };
  const run = (probeInput) => {
    const agents = summariseAgentProbes({ homeUrl: page.url, ...probeInput });
    const check = agentReadinessCheck({ pages: [page], crawlerAccess: { agents } }, { crawlerAccess: {} });
    const issues = [];
    addAgentReadinessRepairs(check, (item) => issues.push(item));
    return { check, ids: issues.map((item) => item.issueId), issues };
  };
  const json = (body) => ({ ok: true, status: 200, contentType: "application/json", body: JSON.stringify(body) });
  assert.ok(!run({ files: { acp: json({ version: "2026-04-17" }) } }).ids.includes("agent-readiness-ucp"));
  const x402 = run({
    productProbe: { url: page.url, status: 402, headers: { "Payment-Required": "eyJ4NDAyVmVyc2lvbiI6Mn0=" }, body: "" }
  });
  assert.equal(x402.check.payment.x402, true);
  assert.ok(!x402.ids.includes("agent-readiness-ucp") && !x402.ids.includes("agent-readiness-402"));
  const paywalled = run({
    productProbe: { url: page.url, status: 402, headers: { "crawler-price": "USD 0.01" }, body: "" }
  });
  assert.ok(paywalled.ids.includes("agent-readiness-ucp"));
  const blocked = paywalled.issues.find((item) => item.issueId === "agent-readiness-402");
  assert.match(blocked.proof, /pay-per-crawl price of USD 0\.01/);
  const plain = run({ productProbe: { url: page.url, status: 200, headers: {}, body: "<html>" } });
  assert.equal(plain.check.payment.x402, false);
  assert.ok(!plain.ids.includes("agent-readiness-402"));
});
