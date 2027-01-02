import assert from "node:assert/strict";
import { test } from "node:test";
import {
  disavow,
  hreflang,
  isAbsoluteUrl,
  llmsTxt,
  metaTags,
  openGraph,
  robotsTest,
  robotsTxt,
  schemaMarkup,
  serpPreview,
  sitemapXml,
  utmLink
} from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";

const texts = (result, level) => result.notes.filter((note) => note.level === level).map((note) => note.text);
const page = "https://ridgeline.example/p";

const MISSING_SCHEME = [
  ["www.ridgeline.example/a.png", "https://www.ridgeline.example/a.png"],
  ["example.com/img.png", "https://example.com/img.png"],
  ["example.com", "https://example.com"],
  ["shop.example.co.uk:8080/a.png", "https://shop.example.co.uk:8080/a.png"],
  ["bücher.de/a.png", "https://bücher.de/a.png"],
  ["192.168.0.1/a.png", "https://192.168.0.1/a.png"],
  ["https//example.com", "https://example.com"],
  ["http//example.com/x", "http://example.com/x"],
  ["https:/example.com", "https://example.com"],
  ["https:example.com", "https://example.com"],
  ["https::/example.com", "https://example.com"],
  ["https;//example.com", "https://example.com"],
  ["https.//example.com", "https://example.com"],
  ["https:\\\\example.com", "https://example.com"],
  ["htp://example.com", "https://example.com"],
  ["htps://example.com", "https://example.com"],
  ["ttps://example.com", "https://example.com"]
];

test("an address typed without a working https:// is offered back with one, never joined to the page", () => {
  for (const [typed, fixed] of MISSING_SCHEME) {
    for (const result of [
      openGraph({ title: "A", url: page, image: typed }),
      metaTags({ title: "A", url: typed }),
      schemaMarkup({ name: "A", url: typed }),
      utmLink({ url: typed }),
      robotsTxt({ disallow: typed }),
      sitemapXml({ urls: typed }),
      hreflang({ entries: `en | ${typed}` })
    ]) {
      const errors = texts(result, "error");
      assert.ok(
        errors.some((text) => text.endsWith(`Did you mean ${fixed}?`)),
        `${typed} ${JSON.stringify(errors)}`
      );
      assert.ok(!errors.some((text) => text.includes(`ridgeline.example/${typed}`)), typed);
    }
  }
});

test("a real relative image path is still joined to the page address", () => {
  for (const image of [
    "img.png",
    "/img.png",
    "./img.png",
    "../a/img.png",
    "images/a.png",
    "v1.2/a.png",
    "a.png?x=1",
    "//cdn.example.com/a.png"
  ]) {
    const errors = texts(openGraph({ title: "A", url: page, image }), "error");
    assert.ok(
      errors.some((text) => text.includes("is relative")),
      `${image} ${errors}`
    );
  }
  for (const image of ["example,com/a.png", "www,example.com", "example.c/a.png", "ftp://x.com/a.png"])
    assert.ok(
      !texts(openGraph({ title: "A", url: page, image }), "error")
        .join()
        .includes("is relative"),
      image
    );
});

const DOUBTFUL = [
  "https://example",
  "https://example.c",
  "https://example.c0m",
  "https://192.168.0",
  "https://192.168.001.001",
  "https://1",
  "https://0x7f.1",
  "https://-a.com",
  "https://a-.com",
  "https://a.com-",
  "https://com.",
  "https://www",
  "https://example_com",
  "https://https//example.com"
];
const SOUND = [
  "https://example.com",
  "https://sub.example.co.uk:8080/x",
  "https://my_host.example/a",
  "https://bücher.de/",
  "https://пример.рф/",
  "https://例え。jp/",
  "https://xn--bcher-kva.de/",
  "https://example.com./",
  "https://127.0.0.1:3000/x",
  "https://[::1]/x",
  "https://[2001:db8::1]:8080/x"
];

const toolsFor = (url) => ({
  meta: metaTags({ title: "A", url }),
  serp: serpPreview({ title: "A", url }),
  openGraph: openGraph({ title: "A", url }),
  schema: schemaMarkup({ name: "A", url }),
  profiles: schemaMarkup({ name: "A", sameAs: url }),
  breadcrumbs: schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: `Home | ${url}\nShoes` }),
  robots: robotsTxt({ sitemaps: url }),
  llms: llmsTxt({ siteName: "A", links: `Page | ${url}` }),
  hreflang: hreflang({ entries: `en | ${url}` }),
  sitemap: sitemapXml({ urls: url }),
  utm: utmLink({ url }),
  disavow: disavow({ entries: url }),
  redirects: redirects({ rules: `/old ${url}` })
});

test("a website name that looks mistyped is pointed out by every generator that writes it", () => {
  for (const url of DOUBTFUL)
    for (const [tool, result] of Object.entries(toolsFor(url)))
      assert.ok(
        texts(result, "warn").includes(`Check “${url}”: its website name looks mistyped.`),
        `${tool} ${url} ${JSON.stringify(result.notes)}`
      );
  for (const url of SOUND)
    for (const [tool, result] of Object.entries(toolsFor(url)))
      assert.ok(!texts(result, "warn").some((text) => text.includes("mistyped")), `${tool} ${url}`);
});

test("an hreflang line that is only a URL gets one message asking for the language code", () => {
  for (const line of [
    "https://a.example/",
    "a.example/de",
    "www.a.example",
    "htp://a.example",
    "/de/",
    "https://a.example/ |"
  ])
    assert.deepEqual(
      texts(hreflang({ entries: line }), "error"),
      [`Add a language code and | before the URL in “${line}”.`],
      line
    );
  assert.deepEqual(texts(hreflang({ entries: "https://a.example/ | de" }), "error"), [
    "Put the language code first: de | https://a.example/"
  ]);
});

test("text after the URL on a line is reported and not written into the code", () => {
  for (const line of [
    "de | https://a.example/ | x",
    "de | https://a.example/ x",
    "de | https://a.example/ |",
    "de | https://a.example/;fr | https://b.example/"
  ]) {
    for (const result of [
      hreflang({ entries: line }),
      schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: `${line}\nShoes` })
    ]) {
      assert.ok(
        texts(result, "error").some((text) => text.startsWith(`“${line}” has extra text`)),
        line
      );
      assert.doesNotMatch(result.code, /a\.example/, line);
    }
  }
  assert.ok(texts(llmsTxt({ siteName: "A", links: "A | https://a.example/ x" }), "error")[0].includes("extra text"));
  assert.match(texts(sitemapXml({ urls: "https://a.example/ https://a.example/b" }), "error")[0], /two addresses/);
  assert.equal(texts(hreflang({ entries: "de | \u200Bhttps://a.example/" }), "error").length, 0);
});

test("the redirect generator quotes the line as typed and names a broken website name", () => {
  for (const line of [
    "https://exa mple.com/x /y",
    "https://exa mple.com /y",
    "/old https://exa mple.com/new",
    "https://example. com/x /y",
    "https://www.example .com/x /y",
    "https://exa%20mple.com/x /y"
  ]) {
    const result = redirects({ rules: line });
    assert.ok(texts(result, "error").includes(`“${line}” has a typo in its domain.`), line);
    assert.doesNotMatch(result.code, /RewriteRule/, line);
  }
  assert.match(texts(redirects({ rules: "/old to /new" }), "error")[0], /^“\/old to \/new” has extra text/);
  assert.match(redirects({ rules: "https://a.example /new\n/o https://new.example" }).code, /RewriteRule/);
});

test("the robots.txt tools refuse an address with a broken scheme instead of reading it as a path", () => {
  for (const [typed] of MISSING_SCHEME) {
    assert.equal(robotsTest({ robots: "User-agent: *", path: typed }).preview, null, typed);
    assert.doesNotMatch(robotsTxt({ disallow: typed }).code, /Disallow: \/.*example/, typed);
  }
});

test("no junk value makes a tool throw, quote an empty value or suggest an address it would refuse", () => {
  const parts = ["http", "https", "www.", "example", ".com", ".", ":", "/", "//", "\\", "|", " ", "[", "]", "-", "_"];
  parts.push(
    "%",
    "?",
    "#",
    "@",
    ",",
    ";",
    "ü",
    "。",
    "1",
    "192",
    "*",
    "en",
    "\u200B",
    "💩",
    "<",
    "sitemap:",
    "domain:"
  );
  let seed = 7;
  const next = (size) => (seed = (seed * 48271) % 2147483647) % size;
  for (let round = 0; round < 4000; round += 1) {
    const value = Array.from({ length: next(9) + 1 }, () => parts[next(parts.length)]).join("");
    for (const result of [
      ...Object.values(toolsFor(value)),
      openGraph({ title: "A", url: page, image: value }),
      robotsTxt({ sitemaps: value, disallow: value }),
      robotsTest({ robots: "User-agent: *", path: value }),
      llmsTxt({ siteName: "A", links: value }),
      redirects({ rules: value })
    ])
      for (const { text } of result.notes) {
        assert.ok(!text.includes('""'), `${JSON.stringify(value)} ${text}`);
        const suggested = /Did you mean (\S.*)\?$/.exec(text)?.[1];
        if (suggested) assert.ok(isAbsoluteUrl(suggested), `${JSON.stringify(value)} ${text}`);
      }
  }
});
