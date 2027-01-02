import assert from "node:assert/strict";
import { test } from "node:test";
import { disavow, hreflang, llmsTxt, robotsTxt, schemaMarkup, sitemapXml } from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const errors = (result) => result.notes.filter((note) => note.level === "error").map((note) => note.text);
const rules = (values) => robotsTxt(values).code.match(/^(?:Dis)?[Aa]llow: .*$/gm);
const agents = (customBlocked) =>
  robotsTxt({ customBlocked })
    .code.match(/^User-agent: .*$/gm)
    .slice(1);
const ready = (result, input) => assert.match(renderOutput(result), />Ready to use</, input);

test("several paths typed on one line of the robots.txt generator become one rule each", () => {
  for (const typed of [
    "/cart /checkout",
    "/cart, /checkout",
    "/cart,/checkout",
    "/cart; /checkout",
    "/cart | /checkout",
    '"/cart", "/checkout"',
    "- /cart\n• /checkout,",
    "Disallow: /cart /checkout",
    "Disallow /cart\nDisallow: /checkout # basket",
    "https://a.example/cart https://a.example/checkout"
  ]) {
    ready(robotsTxt({ disallow: typed }), typed);
    assert.deepEqual(rules({ disallow: typed }), ["Disallow: /cart", "Disallow: /checkout"], typed);
  }
  assert.deepEqual(rules({ disallow: "/a/b,c\n/?q=a,b" }), ["Disallow: /a/b,c", "Disallow: /?q=a,b"]);
});

test("a robots.txt line pasted in the other box keeps its own directive", () => {
  assert.deepEqual(rules({ disallow: "Allow: /cart/help\n/cart", allow: "Disallow: /account" }), [
    "Allow: /cart/help",
    "Disallow: /cart",
    "Disallow: /account"
  ]);
});

test("a robots.txt path line that cannot be read is left out and named", () => {
  for (const typed of [
    "/a -> /b",
    "/cart and /checkout",
    "cart, checkout",
    "User-agent: *",
    "Sitemap: https://a.example/sitemap.xml",
    "Noindex: /x",
    "<loc>/a</loc>",
    "Disallow: /cart Disallow: /b"
  ]) {
    const result = robotsTxt({ disallow: typed });
    assert.equal(errors(result).length, 1, typed);
    assert.ok(errors(result)[0].includes("was left out"), typed);
    assert.match(result.code, /^User-agent: \*\nDisallow:\n$/, typed);
  }
  const spaced = robotsTxt({ disallow: "/my page" });
  assert.match(renderOutput(spaced), /was written as “\/my%20page”/);
});

test("several crawlers typed on one line of the robots.txt generator are blocked by name", () => {
  for (const typed of [
    "GPTBot, CCBot",
    "GPTBot CCBot",
    "GPTBot;CCBot",
    "GPTBot | CCBot",
    '"GPTBot", "CCBot"',
    "- GPTBot\n- CCBot",
    "User-agent: GPTBot\nUser-agent: CCBot"
  ])
    assert.deepEqual(
      agents(typed).filter((line) => /GPTBot|CCBot/.test(line)),
      ["User-agent: GPTBot", "User-agent: CCBot"],
      typed
    );
});

test("an address, a path or a whole user-agent string is not written as a crawler name", () => {
  for (const typed of [
    "https://openai.com/gptbot",
    "openai.com",
    "/cart",
    "Disallow: /cart",
    "*",
    "GPTBot/1.0",
    "Mozilla/5.0 (compatible; GPTBot/1.1; +https://openai.com/gptbot)",
    "User-agent: GPTBot User-agent: CCBot"
  ]) {
    const result = robotsTxt({ aiTraining: "allow", customBlocked: typed });
    assert.equal(errors(result).length, 1, typed);
    assert.ok(errors(result)[0].includes("is not a crawler name"), typed);
    assert.equal(result.code.match(/^User-agent/gm).length, 1, typed);
  }
  assert.match(renderOutput(robotsTxt({ customBlocked: "Google Extended" })), />1 thing to check</);
});

test("a redirect pair is read from arrows, bars, quotes and Apache Redirect lines", () => {
  for (const [line, status] of [
    ["/a -> /b", 301],
    ["/a->/b", 301],
    ["/a => /b", 301],
    ["/a → /b", 301],
    ["/a | /b", 301],
    ["/a; /b;", 301],
    ['"/a", "/b"', 301],
    ["'/a' => '/b',", 301],
    ["- /a /b", 301],
    ["301 /a /b", 301],
    ["/a -> /b 302", 302],
    ["Redirect 301 /a /b", 301],
    ["Redirect permanent /a /b", 301],
    ["RedirectPermanent /a /b", 301],
    ["Redirect 308 /a /b", 308],
    ["Redirect /a /b", 302],
    ["Redirect temp /a /b", 302],
    ["RedirectTemp /a /b", 302]
  ]) {
    const result = redirects({ rules: line });
    ready(result, line);
    assert.equal(result.code, `RewriteEngine On\nRewriteRule ^a$ /b [R=${status},L]`, line);
  }
});

test("a redirect line in another syntax is refused with the format to write", () => {
  for (const line of [
    "rewrite ^/a$ /b permanent;",
    "location = /a { return 301 /b; }",
    "RewriteRule ^a$ /b [R=301,L]",
    "RedirectMatch 301 ^/a$ /b",
    "/a to /b",
    "{ source: '/a', destination: '/b' }",
    "/a,/b /c,/d"
  ]) {
    const result = redirects({ rules: line });
    assert.ok(result.unusable, line);
    assert.ok(errors(result)[0].includes("Write one per line: /old-page /new-page."), line);
  }
});

test("two addresses on one line are refused by every list of addresses", () => {
  for (const line of [
    "https://a.example/ https://a.example/b",
    "https://a.example/, https://a.example/b",
    "https://a.example/,https://a.example/b",
    "https://a.example/|https://a.example/b",
    "https://a.example/ /b",
    "https://a.example/ a.example/b"
  ]) {
    for (const result of [
      sitemapXml({ urls: line }),
      robotsTxt({ sitemaps: line }),
      schemaMarkup({ name: "A", sameAs: line }),
      disavow({ entries: line })
    ]) {
      assert.ok(errors(result)[0]?.includes("two addresses"), `${result.filename} ${line}`);
      assert.doesNotMatch(result.code, /a\.example/, `${result.filename} ${line}`);
    }
    for (const result of [
      !line.includes("|") && llmsTxt({ siteName: "A", links: `A | ${line}` }),
      hreflang({ entries: `en | ${line}` }),
      schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: `Home | ${line}` })
    ].filter(Boolean)) {
      assert.ok(errors(result)[0]?.includes("has extra text"), `${result.filename} ${line}`);
      assert.doesNotMatch(result.code, /a\.example/, `${result.filename} ${line}`);
    }
  }
});

test("list bullets, quotes and trailing commas around a pasted address are dropped", () => {
  for (const typed of ["- https://a.example/", '"https://a.example/",', "* https://a.example/;"]) {
    assert.match(sitemapXml({ urls: typed }).code, /<loc>https:\/\/a\.example\/<\/loc>/, typed);
    assert.match(robotsTxt({ sitemaps: typed }).code, /^Sitemap: https:\/\/a\.example\/$/m, typed);
    assert.equal(disavow({ entries: typed, mode: "domain" }).code, "domain:a.example\n", typed);
  }
});

test("an arrow before a URL is not repeated in the suggested line", () => {
  assert.ok(errors(llmsTxt({ siteName: "A", links: "A -> https://a.example/" }))[0].endsWith("A | https://a.example/"));
});
