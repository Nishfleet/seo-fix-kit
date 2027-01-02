import assert from "node:assert/strict";
import test from "node:test";
import { FREE_TOOLS, defaultValues } from "../shared/free-tools/catalog.js";
import { LIVE_TOOL_SLUGS } from "../shared/free-tools/live-slugs.js";
import { renderFields, renderOutput } from "../shared/free-tools/render.js";
import { isBotWall, wallFingerprint } from "../shared/bot-walls.js";
import { aiCrawlerCheck, structuredDataCheck, vitalsCheck } from "../shared/free-tools/live.js";
import { inspectUrl, readPage } from "../worker/routes/live-tools.js";

const PAGE = `<!doctype html><html><head><title>Shoes</title>
<link rel="canonical" href="/shoes"><meta name="robots" content="noindex, follow">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Shoe"}</script>
<script type="application/ld+json">{ broken</script></head><body><h1>Shoes</h1><p>Short page.</p><script>var a = "hidden words";</script></body></html>`;

function fakeWeb(routes) {
  return async (input) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    const route = routes[url];
    if (!route) return new Response("", { status: 404 });
    return new Response(route.body ?? "", { status: route.status ?? 200, headers: route.headers ?? {} });
  };
}

test("every live tool is in the catalog, renders a waiting state server-side and a result from data", () => {
  for (const slug of LIVE_TOOL_SLUGS) {
    const tool = FREE_TOOLS.find((item) => item.slug === slug);
    assert.ok(tool?.live, slug);
    assert.match(renderOutput(tool.generate({ url: "https://example.com" })), /press Check/);
    const failed = renderOutput(tool.generate({}, undefined, { error: "Nope." }));
    assert.match(failed, /<p class="tool-status is-failed">Couldn’t check that address<\/p>/);
    assert.doesNotMatch(failed, /to fix/);
  }
});

test("a live tool that hit its rate limit says so in the result, with no retry button and no blame on the address", () => {
  for (const slug of LIVE_TOOL_SLUGS) {
    const tool = FREE_TOOLS.find((item) => item.slug === slug);
    const html = renderOutput(tool.generate({}, undefined, { error: "Too many checks. Try again later.", limited: 1 }));
    assert.match(html, /<p class="tool-status is-failed">The check didn’t run<\/p>/, slug);
    assert.match(html, /<span class="note-text">Too many checks\. Try again later\.<\/span><\/li>/, slug);
    assert.doesNotMatch(html, /data-tool-retry|note under the address/, slug);
  }
});

test("a live check that failed on our side keeps its message and its Try again button as separate pieces that wrap", () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "redirect-checker");
  const html = renderOutput(tool.generate({}, undefined, { error: "Something broke on our side.", server: 1 }));
  assert.match(
    html,
    /<li class="note-fail"><span class="note-tag">Didn’t run<\/span><span class="note-text">Something broke on our side\.<\/span><button class="btn btn-secondary btn-sm" type="button" data-tool-retry>Try again<\/button><\/li>/
  );
});

test("a redirect chain, noindex, canonical, broken JSON-LD and blocked answer bots are all caught", async () => {
  const fetcher = fakeWeb({
    "http://shop.example/old": { status: 301, headers: { location: "https://shop.example/shoes" } },
    "https://shop.example/shoes": {
      body: PAGE,
      headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noarchive" }
    },
    "https://shop.example/robots.txt": {
      body: "User-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: GPTBot\nDisallow: /"
    }
  });
  const tool = (slug) => FREE_TOOLS.find((item) => item.slug === slug);
  const run = async (slug) =>
    tool(slug).generate({}, undefined, await inspectUrl({}, "http://shop.example/old", slug, fetcher));

  const redirects = await run("redirect-checker");
  assert.equal(redirects.preview.details[0].label, "Hop 1 (301)");
  assert.equal(redirects.preview.details.at(-1).value, "https://shop.example/shoes");

  const index = await run("indexability-checker");
  assert.equal(index.preview.headline, "Not indexable");
  assert.ok(index.notes.some((note) => /robots meta tag says “noindex, follow”/.test(note.text)));

  const ai = await run("ai-crawler-checker");
  assert.ok(
    ai.notes.some((note) => note.level === "error" && /OAI-SearchBot/.test(note.text) && !/GPTBot/.test(note.text))
  );
  assert.ok(ai.notes.some((note) => /Training crawlers blocked: GPTBot/.test(note.text)));
  assert.ok(ai.notes.some((note) => /raw HTML has only/.test(note.text)));

  const schema = await run("structured-data-validator");
  assert.ok(schema.notes.some((note) => /block 2 is not valid JSON/.test(note.text)));
  assert.match(schema.preview.rows[1].value, /Product/);

  const vitals = await run("core-web-vitals");
  assert.match(vitals.notes[0].text, /switched off/);
});

test("private addresses are refused before any fetch", async () => {
  const fetcher = async (input) =>
    String(input).startsWith("https://cloudflare-dns.com/")
      ? Response.json({ Answer: [{ type: 1, data: "10.0.0.5" }] })
      : assert.fail(`fetched ${input}`);
  await assert.rejects(inspectUrl({}, "https://intranet.example/", "redirect-checker", fetcher), /private/);
});

test("readPage resolves the canonical and counts only visible words", () => {
  const page = readPage(PAGE, "https://shop.example/shoes");
  assert.equal(page.canonical, "https://shop.example/shoes");
  assert.equal(page.title, "Shoes");
  assert.equal(page.rawWords, 3);
});

const RICH_PAGE = `<!DOCTYPE html><HTML lang="en"><HEAD><TITLE>Trail &amp; Road Shoes</TITLE>
<META NAME="googlebot" CONTENT="nosnippet"><meta name='robots' content='max-image-preview:large'>
<link rel="stylesheet" href="/a.css"><link rel=canonical href="https://shop.example/shoes/trail">
<style>body { color: red }</style>
<script type='application/ld+json'>{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Shop"},{"@type":"BreadcrumbList","itemListElement":[]}]}</script>
</HEAD><body><header><nav>Home &rsaquo; Shoes</nav></header><main itemscope itemtype="https://schema.org/Product">
<h1>Trail shoes</h1><p>Grip on wet rock, 280 g each.</p><noscript>Enable JavaScript</noscript><template><p>Hidden</p></template>
<!-- a comment --><SCRIPT>window.x = "<p>not text</p>";</SCRIPT></main></body></HTML>`;

test("readPage reads every field of a normal page", () => {
  assert.deepEqual(readPage(PAGE, "https://shop.example/shoes"), {
    title: "Shoes",
    canonical: "https://shop.example/shoes",
    canonicalCount: 1,
    metaRobots: "noindex, follow",
    rawWords: 3,
    jsonLd: [
      { text: '{"@context":"https://schema.org","@type":"Product","name":"Shoe"}', types: ["Product"] },
      { text: "{ broken", types: [] }
    ],
    jsonLdProblems: [
      "JSON-LD block 2 is not valid JSON, so search engines ignore it.",
      "Product is missing offers or review or aggregateRating (see https://developers.google.com/search/docs/appearance/structured-data/product-snippet)."
    ],
    microdata: false
  });
  assert.deepEqual(readPage(RICH_PAGE, "https://shop.example/shoes"), {
    title: "Trail & Road Shoes",
    canonical: "https://shop.example/shoes/trail",
    canonicalCount: 1,
    metaRobots: "nosnippet, max-image-preview:large",
    rawWords: 11,
    jsonLd: [
      {
        text: '{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Shop"},{"@type":"BreadcrumbList","itemListElement":[]}]}',
        types: ["Organization", "BreadcrumbList"]
      }
    ],
    jsonLdProblems: [
      "BreadcrumbList is missing itemListElement (see https://developers.google.com/search/docs/appearance/structured-data/breadcrumb)."
    ],
    microdata: true
  });
});

const LINEAR_CEILING_MS = 2000;
const fill = (unit, size = 1_500_000) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
const UNCLOSED_PAGES = {
  "<a": fill("<a"),
  "<meta ": fill("<meta "),
  "unclosed JSON-LD script": fill('<script type="application/ld+json">'),
  "<title>": fill("<title>"),
  "<title ": fill("<title "),
  "<head ": fill("<head "),
  "<script>": fill("<script>")
};

test("readPage reads a 1.5 MB page of unclosed tags in linear time", () => {
  readPage("<p>warm up</p>", "https://shop.example/");
  for (const [label, html] of Object.entries(UNCLOSED_PAGES)) {
    const started = performance.now();
    const page = readPage(html, "https://shop.example/");
    const elapsed = performance.now() - started;
    assert.ok(elapsed < LINEAR_CEILING_MS, `${label} took ${Math.round(elapsed)} ms`);
    assert.equal(page.jsonLd.length, 0, label);
  }
});

test("bot wall checks read a page of unclosed tags in linear time", () => {
  for (const [label, body] of Object.entries(UNCLOSED_PAGES)) {
    const result = { status: 200, headers: {}, body };
    const started = performance.now();
    isBotWall(result);
    wallFingerprint(result);
    const elapsed = performance.now() - started;
    assert.ok(elapsed < LINEAR_CEILING_MS, `${label} took ${Math.round(elapsed)} ms`);
  }
});

test("the AI crawler checker and robots tester read a __usage_ai-training group for ClaudeBot", async () => {
  const { robotsAllows } = await import("../shared/free-tools/live.js");
  const { robotsTest } = await import("../shared/free-tools/generators.js");
  const robots = "User-agent: *\nAllow: /\n\nUser-agent: __usage_ai-training\nDisallow: /\n";
  assert.equal(robotsAllows(robots, "ClaudeBot", "/").allowed, false);
  assert.equal(robotsAllows(robots, "GPTBot", "/").allowed, true);
  assert.equal(robotsAllows(robots, "Claude-SearchBot", "/").allowed, true);
  assert.equal(robotsAllows(`${robots}\nUser-agent: ClaudeBot\nAllow: /\n`, "ClaudeBot", "/").allowed, true);
  const tested = robotsTest({ robots, userAgent: "ClaudeBot", path: "/" });
  assert.ok(tested.notes.some((note) => /__usage_ai-training/.test(note.text)));
});

const AI_UA = /OAI-SearchBot|ChatGPT-User|PerplexityBot|Claude-SearchBot/;
function uaWeb(handler) {
  return async (input, init = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    const headers = new Headers(init.headers || input?.headers || {});
    return handler(url, headers.get("user-agent") || "");
  };
}
const html = (body, status = 200, headers = {}) =>
  new Response(body, { status, headers: { "content-type": "text/html", ...headers } });

test("the AI crawler checker reports dropped connections and redirects away, and not timeouts", async () => {
  const page = "<!doctype html><html><head><title>Shop</title></head><body><h1>Shop</h1></body></html>";
  const dropped = await inspectUrl(
    {},
    "https://shop.example/",
    "ai-crawler-checker",
    uaWeb((url, ua) => {
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
      if (AI_UA.test(ua)) throw new TypeError("socket hang up");
      return html(page);
    })
  );
  assert.ok(dropped.aiNotes.some((note) => note.level === "error" && /connection dropped/.test(note.text)));
  const slow = await inspectUrl(
    {},
    "https://shop.example/",
    "ai-crawler-checker",
    uaWeb((url, ua) => {
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
      if (AI_UA.test(ua)) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      return html(page);
    })
  );
  assert.ok(!slow.aiNotes.some((note) => note.level === "error"));
  const away = await inspectUrl(
    {},
    "https://shop.example/",
    "ai-crawler-checker",
    uaWeb((url, ua) => {
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
      if (AI_UA.test(ua) && url.startsWith("https://shop.example/"))
        return new Response("", { status: 302, headers: { location: "https://elsewhere.example/" } });
      return html(page);
    })
  );
  assert.ok(away.aiNotes.some((note) => note.level === "error" && /sent to elsewhere\.example/.test(note.text)));
});

test("the AI crawler checker notices a stricter block for AI crawlers behind a plain bot check", async () => {
  const challenge =
    '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
  const block =
    "<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head><body><h1>Sorry, you have been blocked</h1></body></html>";
  const data = await inspectUrl(
    {},
    "https://shop.example/",
    "ai-crawler-checker",
    uaWeb((url, ua) => (AI_UA.test(ua) ? html(block, 403) : html(challenge, 403, { "cf-mitigated": "challenge" })))
  );
  assert.equal(data.botWall, true);
  assert.match(data.wallText, /AI crawlers get a different block/);
});

test("behind a plain bot check, AI crawlers sent to another host are reported only when that host refuses them", async () => {
  const challenge =
    '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
  const run = (landing) =>
    inspectUrl(
      {},
      "https://shop.example/",
      "ai-crawler-checker",
      uaWeb((url, ua) => {
        if (AI_UA.test(ua) && url.startsWith("https://shop.example/"))
          return new Response("", { status: 302, headers: { location: "https://elsewhere.example/" } });
        if (url.startsWith("https://elsewhere.example/")) return landing();
        return html(challenge, 403, { "cf-mitigated": "challenge" });
      })
    );
  const denied = await run(() =>
    html("<!DOCTYPE html><html><head><title>Access denied</title></head><body>Denied</body></html>", 403)
  );
  assert.match(denied.wallText, /AI crawlers get a different block/);
  const fine = await run(() =>
    html("<!DOCTYPE html><html><head><title>Shop</title></head><body><h1>Shop</h1></body></html>")
  );
  assert.doesNotMatch(fine.wallText || "", /different block/);
});

test("the indexability checker judges a PDF as a file and reads its canonical from the Link header", async () => {
  const fetcher = fakeWeb({
    "https://shop.example/guide.pdf": {
      body: "%PDF-1.7",
      headers: { "content-type": "application/pdf", link: '<https://shop.example/guide>; rel="canonical"' }
    }
  });
  const tool = FREE_TOOLS.find((item) => item.slug === "indexability-checker");
  const result = tool.generate(
    {},
    undefined,
    await inspectUrl({}, "https://shop.example/guide.pdf", "indexability-checker", fetcher)
  );
  assert.equal(result.preview.headline, "Indexable file (application/pdf)");
  assert.equal(result.preview.details.find((row) => row.label === "Canonical").value, "https://shop.example/guide");
  assert.ok(result.notes.some((note) => /canonical points at https:\/\/shop\.example\/guide,/.test(note.text)));
  assert.ok(!result.notes.some((note) => /no title|No canonical tag/.test(note.text)));

  const own = tool.generate({}, undefined, {
    url: "https://shop.example/guide.pdf",
    finalUrl: "https://shop.example/guide.pdf",
    status: 200,
    headers: { "content-type": "application/pdf", link: "</guide.pdf>; rel=canonical" }
  });
  assert.deepEqual(own.notes, []);
  assert.equal(own.preview.details.find((row) => row.label === "Canonical").value, "https://shop.example/guide.pdf");
});

test("the indexability checker still asks an HTML page for its canonical tag and title", () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "indexability-checker");
  const result = tool.generate({}, undefined, {
    url: "https://shop.example/",
    finalUrl: "https://shop.example/",
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    page: {}
  });
  assert.equal(result.preview.headline, "Indexable");
  assert.ok(result.notes.some((note) => /No canonical tag/.test(note.text)));
  assert.ok(result.notes.some((note) => /no title/.test(note.text)));
});

test("the Link header canonical skips other relations and reads quoted relation lists", async () => {
  const { linkHeaderCanonical } = await import("../shared/free-tools/live.js");
  const base = "https://shop.example/a.pdf";
  assert.equal(linkHeaderCanonical("", base), "");
  assert.equal(linkHeaderCanonical('</b.pdf>; rel="alternate"', base), "");
  assert.equal(
    linkHeaderCanonical('</fr/a.pdf>; rel="alternate"; hreflang=fr, </a>; rel="canonical"', base),
    "https://shop.example/a"
  );
  assert.equal(linkHeaderCanonical('</c>; rel="preload canonical"', base), "https://shop.example/c");
});

test("an over-quota live check is refused before any DNS lookup or fetch", async () => {
  const { runLiveTool } = await import("../worker/routes/live-tools.js");
  const exhaustedDb = {
    prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 0 } }) }) })
  };
  const original = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (input) => {
    fetched.push(String(input?.url || input));
    return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
  };
  try {
    const response = await runLiveTool(
      new Request("https://seofixkit.com/api/tools/live", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
        body: JSON.stringify({ url: "https://shop.example/", tool: "redirect-checker" })
      }),
      { WAITLIST_DB: exhaustedDb }
    );
    assert.equal(response.status, 429);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(fetched, []);
});

test("behind a Cloudflare wall the AI crawler checker still shows each bot's result and the robots.txt rules", async () => {
  const challenge =
    '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
  const fetcher = async (input, init = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (url.endsWith("/robots.txt"))
      return new Response("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n", { status: 200 });
    const agent = new Headers(init.headers || {}).get("user-agent") || "";
    if (/PerplexityBot/.test(agent))
      return new Response("<!doctype html><html><head><title>Shop</title></head><body><h1>Shop</h1></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" }
      });
    return new Response(challenge, {
      status: 403,
      headers: { "content-type": "text/html", "cf-mitigated": "challenge", server: "cloudflare" }
    });
  };
  const data = await inspectUrl({}, "https://shop.example/", "ai-crawler-checker", fetcher);
  assert.equal(data.botWall, true);
  assert.match(data.robotsTxt, /GPTBot/);
  assert.match(data.aiFirewall["OAI-SearchBot"], /the same bot check as browsers/);
  assert.match(data.aiFirewall.PerplexityBot, /let in/);
  const shown = aiCrawlerCheck({}, null, data);
  assert.equal(shown.notes[0].href, data.wallHref, "the wall note and its help link come first");
  assert.match(shown.notes[0].text, /bot check answered, not the page/);
  const rows = Object.fromEntries(shown.preview.details.map((row) => [row.label.split(" ")[0], row.value]));
  assert.match(rows["OAI-SearchBot"], /^Allowed\. Firewall: the same bot check as browsers/);
  assert.match(rows.PerplexityBot, /^Allowed\. Firewall: let in/);
  assert.match(rows.GPTBot, /^Blocked by Disallow: \//);
  assert.ok(
    !shown.notes.some((note) => /raw HTML has only/.test(note.text)),
    "the wall page's word count is not the page's"
  );
  assert.equal(shown.preview.ok, false);
  assert.equal(shown.preview.headline, "A bot check answers, not the page");
  assert.doesNotMatch(JSON.stringify(shown), /turns away/, "the same wall for everyone is not an AI-only block");

  const plainError = aiCrawlerCheck({}, null, { botWall: true, wallText: "A bot check answered", wallHref: "/bot#x" });
  assert.equal(plainError.preview, null, "an older answer without bot results still shows only the wall");
});

test("the AI crawler checker says the raw HTML has no words, rather than only 0", () => {
  const data = { finalUrl: "https://shop.example/", status: 200, robotsTxt: "", page: { rawWords: 0 } };
  const texts = aiCrawlerCheck({}, null, data).notes.map((note) => note.text);
  assert.ok(
    texts.includes(
      "The raw HTML has no words. Most AI crawlers skip JavaScript, so content added by scripts is invisible to them."
    )
  );
  assert.ok(!texts.some((text) => /only 0/.test(text)));
  const one = aiCrawlerCheck({}, null, { ...data, page: { rawWords: 1 } }).notes.map((note) => note.text);
  assert.ok(one.some((text) => text.startsWith("The raw HTML has only 1 word.")));
});

test("the Core Web Vitals checker says it didn't run when real-user lookups are switched off", async () => {
  const fetcher = fakeWeb({ "https://shop.example/": { body: PAGE, headers: { "content-type": "text/html" } } });
  const data = await inspectUrl({}, "https://shop.example/", "core-web-vitals", fetcher);
  const html = renderOutput(vitalsCheck({}, null, data));
  assert.match(html, /<p class="tool-status is-failed">The check didn’t run<\/p>/);
  assert.match(
    html,
    /<span class="note-tag">Didn’t run<\/span><span class="note-text">Real-user data lookups are switched off/
  );
  assert.doesNotMatch(html, />Checked<|data-tool-retry/);
  const none = renderOutput(
    vitalsCheck({}, null, { finalUrl: "https://shop.example/", crux: { reason: "Chrome has no real-user data." } })
  );
  assert.match(none, /<p class="tool-status">Checked<\/p>/);
});

test("a live check that couldn't reach the address says so once, in the result panel", () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "redirect-checker");
  const html = renderOutput(
    tool.generate({}, undefined, {
      error: "The site didn’t respond. Check that the address is right and the site is up."
    })
  );
  assert.match(html, /<p class="tool-status is-failed">Couldn’t check that address<\/p>/);
  assert.match(
    html,
    /<span class="note-text">The site didn’t respond\. Check that the address is right and the site is up\.<\/span><button[^>]*data-tool-retry>Try again<\/button>/
  );
  assert.equal(html.match(/The site didn’t respond/g).length, 1);
  const refused = renderOutput(
    tool.generate({}, undefined, {
      error: "Private and local addresses can’t be checked. Enter a public website address.",
      invalid: 1
    })
  );
  assert.match(refused, /<span class="note-text">Fix the address above, then check again\.<\/span><\/li>/);
  assert.doesNotMatch(refused, /Private and local addresses|data-tool-retry/);
});

test("a live tool at its rate limit offers the free account as the next step, without promising more live checks", () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "http-header-checker");
  const html = renderOutput(
    tool.generate({}, undefined, {
      error: "You’ve used this hour’s free live checks. Try again in about 15 minutes.",
      limited: 1
    })
  );
  assert.match(html, /Try again in about 15 minutes\./);
  assert.match(html, /<a href="\/#get-started">Create a free account to audit your whole site\.<\/a>/);
  assert.doesNotMatch(html, /more (live )?checks|unlimited/i);
});

test("one-entry-per-line fields keep each entry on one line instead of wrapping it", () => {
  for (const slug of ["hreflang", "redirects", "sitemap-generator", "disavow"]) {
    const tool = FREE_TOOLS.find((item) => item.slug === slug);
    const html = renderFields(tool, defaultValues(tool));
    assert.match(html, /<textarea class="field tool-textarea is-lines" wrap="off"/, slug);
  }
  const meta = FREE_TOOLS.find((item) => item.slug === "meta-tags");
  assert.doesNotMatch(renderFields(meta, defaultValues(meta)), /wrap="off"/);
});

test("the AI crawler and structured data checkers say when the checked address answers 404", () => {
  const data = { finalUrl: "https://shop.example/gone", status: 404, robotsTxt: "", page: { rawWords: 3 } };
  const crawlers = aiCrawlerCheck({}, null, data);
  assert.ok(crawlers.notes.some((note) => note.level === "error" && /returns 404/.test(note.text)));
  assert.ok(
    !crawlers.notes.some((note) => /raw HTML has only/.test(note.text)),
    "the error page's words are not counted"
  );
  assert.equal(crawlers.preview.ok, false);
  assert.equal(crawlers.preview.headline, "The URL returns 404");
  const markup = structuredDataCheck({}, null, data);
  assert.ok(markup.notes.some((note) => note.level === "error" && /returns 404/.test(note.text)));
  assert.ok(!markup.notes.some((note) => /Add schema\.org markup/.test(note.text)));
});
