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

const JUNK = [
  "https://exa mple.com/x",
  "https://exa%20mple.com/x",
  "https://exa\tmple.com/x",
  "https://exa\nmple.com/x",
  "https://example%.com/x",
  "https://%65xample.com/x",
  "https://b%C3%BCcher.de/x",
  "https://exa!mple.com/x",
  "https://exa,mple.com/x",
  "https://exa'mple.com/x",
  "https://a..example.com/x",
  "https://.example.com/x",
  "https:/x",
  "https:x",
  "https:///example.com/x",
  "https:\\\\example.com\\x",
  "https://https://example.com/x",
  "https://example.com:/x",
  "https://example.com:abc/x",
  "https://",
  "http//example.com/x",
  "ftp://example.com/x",
  "javascript:alert(1)",
  "example.com/x"
];

const REAL = [
  "https://example.com",
  "http://example.com/a%20b?q=%2F#top",
  "  HTTPS://Sub.Example.co.uk:8080/x  ",
  "https://bücher.de/schuhe",
  "https://xn--bcher-kva.de/",
  "https://my_host.example/a b",
  "https://user:p%40ss@example.com/x",
  "https://127.0.0.1:3000/x",
  "https://[2001:db8::1]/x",
  "https://example.com./x"
];

test("the shared address check refuses junk and keeps real addresses", () => {
  for (const url of JUNK) assert.equal(isAbsoluteUrl(url), false, JSON.stringify(url));
  for (const url of REAL) assert.equal(isAbsoluteUrl(url), true, url);
});

const oneLine = JUNK.filter((url) => !/[\t\n]/.test(url));

test("no generator writes an address that is not real into its tags or files", () => {
  for (const url of oneLine) {
    const outputs = {
      meta: metaTags({ title: "A", description: "B", url, image: url }),
      openGraph: openGraph({ title: "A", url }),
      schema: schemaMarkup({ name: "A", url, image: url, sameAs: url }),
      breadcrumbs: schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: `Home | ${url}\nShoes` }),
      robots: robotsTxt({ sitemaps: url }),
      llms: llmsTxt({ siteName: "A", links: `Page | ${url}` }),
      hreflang: hreflang({ entries: `en | ${url}`, xDefault: url }),
      sitemap: sitemapXml({ urls: url }),
      utm: utmLink({ url, source: "a", medium: "b", campaign: "c" }),
      disavow: disavow({ entries: url })
    };
    const host = url.replace(/^[a-z]+:[/\\]*/i, "").split(/[/\\]/)[0];
    for (const [tool, output] of Object.entries(outputs)) {
      if (tool === "disavow" && !/^https?:/i.test(url)) continue;
      const written = output.code.replace(/https?:\/\/(schema\.org|www\.sitemaps\.org|www\.w3\.org)/g, "");
      assert.doesNotMatch(written, /https?:[/\\]/i, `${tool} ${url}`);
      if (host.length > 3) assert.ok(!written.includes(host), `${tool} ${url}`);
    }
    assert.equal(serpPreview({ title: "A", url }).preview.url, "", url);
  }
});

test("a web address with a bad website name is described as that, not as a missing https://", () => {
  const url = "https://exa mple.com/x";
  for (const result of [
    metaTags({ title: "A", url }),
    openGraph({ title: "A", url }),
    hreflang({ entries: `en | ${url}` }),
    sitemapXml({ urls: url }),
    utmLink({ url }),
    robotsTxt({ sitemaps: url }),
    robotsTxt({ disallow: url })
  ])
    assert.ok(
      result.notes.some((note) => note.level === "error" && note.text.includes("typo in its domain")),
      JSON.stringify(result.notes)
    );
});

const robots = "User-agent: *\nDisallow: /checkout";

test("the robots.txt tester gives no verdict for a web address typed without its scheme", () => {
  for (const path of [
    "www.example.com/checkout",
    "example.com/checkout",
    "example.com",
    "Example.CO.UK/checkout?a=1",
    "shop.example.com:8080/checkout",
    "example.com./checkout",
    "bücher.de/checkout",
    "www.example.com\\checkout",
    "//www.example.com/checkout",
    "localhost/checkout",
    "localhost:3000/checkout",
    "192.168.0.1/checkout",
    "[2001:db8::1]/checkout",
    "http//example.com/checkout",
    "https:/x",
    "https:x",
    "https:///checkout",
    "https://exa mple.com/checkout",
    "https://exa%20mple.com/checkout"
  ]) {
    const result = robotsTest({ robots, path });
    assert.equal(result.preview, null, path);
    assert.equal(result.notes[0].field, "path", path);
  }
});

test("the robots.txt tester still reads paths that contain dots", () => {
  for (const path of [
    "checkout",
    "page.html",
    "robots.txt",
    "index.php/checkout",
    "sitemap.xml?x=1",
    "files/report.v2.pdf",
    "/example.com/checkout",
    "//checkout",
    "v1.2/api"
  ]) {
    const result = robotsTest({ robots, path });
    assert.ok(result.preview, path);
    assert.ok(result.preview.headline.endsWith(path.startsWith("/") ? path : `/${path}`), path);
  }
});

test("an hreflang line with no | between the code and the URL is told where to put it", () => {
  for (const [line, fixed] of [
    ["en https://example.com/", "en | https://example.com/"],
    ["en-GB\thttps://example.com/uk/", "en-GB | https://example.com/uk/"],
    ["en, https://example.com/", "en | https://example.com/"],
    ["en: https://example.com/", "en | https://example.com/"],
    ["en=https://example.com/", "en | https://example.com/"],
    ["en:https://example.com/", "en | https://example.com/"],
    ["en - https://example.com/", "en | https://example.com/"],
    ["x-default https://example.com/", "x-default | https://example.com/"],
    ["de www.example.com/de/", "de | www.example.com/de/"],
    ["de example.com/de/", "de | example.com/de/"],
    ["fr /fr/", "fr | /fr/"]
  ]) {
    const { notes } = hreflang({ entries: line });
    assert.deepEqual(
      notes.filter((note) => note.level === "error").map((note) => note.text),
      [`Put | between code and URL: ${fixed}`],
      line
    );
  }
  for (const line of ["https://example.com/", "en | https://example.com/", "not a line"])
    assert.ok(!hreflang({ entries: line }).notes.some((note) => note.text.startsWith("Put |")), line);
});
