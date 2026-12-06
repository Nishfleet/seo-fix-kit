import assert from "node:assert/strict";
import test from "node:test";
import { buildBacklinkAudit } from "../shared/backlink-audit.js";
import { registrableDomain } from "../shared/link-graph.js";
import { parseOrganic, positionOf } from "../shared/rank-tracking.js";
import { fixedPageUrls } from "../worker/lib/bing-webmaster.js";
import { parseKeywordRows } from "../shared/keyword-rank-audit.js";
import { DOMAIN_PATTERN, hostKey, pickSearchConsoleSite } from "../shared/search-data.js";
import { parseCrawlSettings } from "../shared/crawl-settings.js";
import { brandFromHost } from "../shared/ai-visibility.js";
import { decodePunycodeLabel } from "../shared/punycode.js";
import { bareHostSql, wwwPair } from "../worker/lib/paid-features.js";

test("a backlink row with no target counts links to any page of the site", async () => {
  const html = `<a href="https://www.example.com/pricing">Pricing</a>`;
  const fetcher = async (_url, init) =>
    new Response(init?.method === "HEAD" ? null : html, { status: 200, headers: { "content-type": "text/html" } });
  const audit = await buildBacklinkAudit({ url: "https://example.com/", pages: [] }, "https://partner.org/post", {
    fetcher,
    privateAddressResolver: async () => false
  });
  assert.equal(audit.rows[0].live, true);
});

test("hosting platform tenants are separate sites", () => {
  assert.equal(registrableDomain("https://bakery.wixsite.com/home"), "bakery.wixsite.com");
  assert.equal(registrableDomain("joe.github.io"), "joe.github.io");
  assert.equal(registrableDomain("www.shop.co.at"), "shop.co.at");
  const organic = parseOrganic({ organic: [{ position: 2, link: "https://otherbakery.wixsite.com/x" }] });
  assert.equal(positionOf(organic, registrableDomain("https://bakery.wixsite.com/")).position, 0);
  assert.equal(brandFromHost("bakery.wixsite.com"), "Bakery");
});

test("Bing gets fixed pages on www when the site was typed without it", () => {
  const report = {
    reportDelta: {
      status: "ready",
      fixedIssues: [{ pageUrl: "https://www.example.com/about" }, { pageUrl: "https://example.com/" }]
    }
  };
  assert.deepEqual(fixedPageUrls(report, "example.com"), ["https://www.example.com/about", "https://example.com/"]);
});

test("keyword uploads keep subdomain rows and skip off-site rows", () => {
  const parsed = parseKeywordRows(
    {
      keywordRows: [
        { query: "shoes", page: "https://example.com/shoes" },
        { query: "help", page: "https://help.example.com/a" },
        { query: "other", page: "https://other.com/a" }
      ]
    },
    "https://example.com/"
  );
  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.rows.map((row) => row.query),
    ["shoes", "help"]
  );
});

test("Fix Pack host checks pair www and apex", () => {
  assert.deepEqual(wwwPair("www.Example.com"), ["example.com", "www.example.com"]);
  assert.match(bareHostSql("j.target_host"), /LIKE 'www\.%'/);
});

test("subfolder Search Console properties can be linked, root ones still win", () => {
  assert.equal(
    pickSearchConsoleSite([{ siteUrl: "https://example.com/blog/" }], "example.com"),
    "https://example.com/blog/"
  );
  assert.equal(
    pickSearchConsoleSite(
      [{ siteUrl: "https://example.com/blog/" }, { siteUrl: "https://example.com/" }],
      "example.com"
    ),
    "https://example.com/"
  );
});

test("crawl URL lists accept www, apex and http spellings of the site", () => {
  const parsed = parseCrawlSettings(
    { urlList: "https://www.example.com/a\nhttp://example.com/b" },
    "https://example.com/"
  );
  assert.equal(parsed.ok, true);
  assert.equal(parseCrawlSettings({ urlList: "https://other.com/a" }, "https://example.com/").ok, false);
});

test("internationalised domains", () => {
  assert.equal(decodePunycodeLabel("xn--bcher-kva"), "bücher");
  assert.equal(brandFromHost("xn--bcher-kva.de"), "Bücher");
  assert.equal(hostKey("Bücher.de"), "xn--bcher-kva.de");
  assert.ok(DOMAIN_PATTERN.test("xn--80aswg.xn--p1ai"));
  assert.ok(DOMAIN_PATTERN.test("example.com"));
  assert.ok(!DOMAIN_PATTERN.test("localhost"));
});
