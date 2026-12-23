import assert from "node:assert/strict";
import test from "node:test";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { LIVE_TOOL_SLUGS } from "../shared/free-tools/live-slugs.js";
import { renderOutput } from "../shared/free-tools/render.js";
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
    const failed = renderOutput(tool.generate({}, undefined, { error: "Nope" }));
    assert.match(failed, /Ready to check/);
    assert.match(failed, /note under the address/);
    assert.doesNotMatch(failed, /to fix/);
  }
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
  assert.ok(index.notes.some((note) => /robots meta tag says "noindex, follow"/.test(note.text)));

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
