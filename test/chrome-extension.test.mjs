import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";
import { fullAuditUrl, pageChecks } from "../extension/checks.js";
import { collectPageFacts } from "../extension/collect.js";
import { pageFindings, pageKey } from "../worker/routes/extension.js";

const PAGE = `<!doctype html><html><head><title>Shoes</title>
<meta name="robots" content="noindex,follow">
<link rel="canonical" href="https://shop.example.com/other">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product"},{"@type":"BreadcrumbList"}]}</script>
<script type="application/ld+json">{broken</script>
</head><body><main><h1>Shoes</h1><h1>More shoes</h1><img src="a.png"><img src="b.png" alt="b">
<a href="/x" rel="nofollow">x</a><p>Short page.</p></main></body></html>`;

test("the extension reads a live page and lists what to fix, worst first", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("https://shop.example.com/**", (route) =>
      route.request().url().endsWith("/robots.txt")
        ? route.fulfill({ contentType: "text/plain", body: "User-agent: *\nDisallow: /shoes\n" })
        : route.fulfill({ contentType: "text/html", headers: { "x-robots-tag": "googlebot: noindex" }, body: PAGE })
    );
    await page.goto("https://shop.example.com/shoes");
    const facts = await page.evaluate(collectPageFacts);
    assert.equal(facts.robots, "noindex,follow");
    assert.equal(facts.xRobotsTag, "googlebot: noindex");
    assert.match(facts.robotsTxt, /Disallow: \/shoes/);
    assert.deepEqual(facts.schemaTypes, ["Product", "BreadcrumbList"]);
    assert.equal(facts.schemaErrors, 1);
    assert.equal(facts.imagesWithoutAlt, 1);
    assert.equal(facts.nofollowInternal, 1);
    assert.match(facts.mainText, /^Shoes More shoes/);
    const checks = pageChecks(facts);
    assert.equal(checks[0].status, "bad");
    const labels = checks.map((check) => check.label);
    assert.ok(labels.includes("This page tells search engines not to index it"));
    assert.ok(labels.includes("Canonical points to another URL"));
    assert.ok(labels.includes("robots.txt stops Googlebot from crawling this page"));
    assert.ok(labels.includes("2 H1 headings"));
    assert.ok(labels.includes("No viewport meta tag, the page won't fit phones"));
  } finally {
    await browser.close();
  }
});

test("the extension asks only for the active tab, sign-in, storage and its side panel, and links to a prefilled full audit", () => {
  const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "identity", "storage", "sidePanel"]);
  assert.deepEqual(manifest.side_panel, { default_path: "sidepanel.html" });
  const popup = readFileSync(new URL("../extension/popup.html", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../extension/sidepanel.html", import.meta.url), "utf8");
  assert.equal(
    panel,
    popup
      .replace("<body>", '<body data-surface="panel">')
      .replace(">Keep beside the page</button>", ">Check again</button>"),
    "the side panel is the popup's markup, marked as the panel"
  );
  assert.equal(manifest.host_permissions, undefined);
  assert.ok(
    manifest.description.length <= 132,
    `the Chrome Web Store allows 132 characters; the description is ${manifest.description.length}`
  );
  assert.ok(manifest.name.length <= 75 && manifest.short_name.length <= 12);
  assert.equal(
    fullAuditUrl("https://shop.example.com/a?b=1"),
    "https://seofixkit.com/beta?url=https%3A%2F%2Fshop.example.com%2Fa%3Fb%3D1&utm_source=chrome-extension"
  );
});

test("a report with an empty finding still lists the page's other problems", () => {
  const report = {
    findings: [null, { id: "a", title: "Missing title", severity: "warning", pageUrl: "https://a.com/" }]
  };
  assert.deepEqual(
    pageFindings(report, pageKey("https://a.com/")).map((finding) => finding.id),
    ["a"]
  );
});
