import assert from "node:assert/strict";
import test from "node:test";
import { presenceFacts, presenceFindings } from "../shared/presence-rules.js";
import { botSignatureDirectory } from "../shared/agent-readiness.js";
import { analyzeLogs } from "../shared/log-file-analysis.js";
import { sitemapFindings } from "../shared/sitemap-rules.js";

const page = (url, html, extra = {}) => ({
  url,
  finalUrl: url,
  status: 200,
  isHtml: true,
  ...extra,
  static: { ...(extra.static || {}), hygiene: { presence: presenceFacts(html) } }
});
const titles = (findings) => findings.map((item) => item.title);

test("regional verification tags, Google Podcasts links and ad density", () => {
  const ru = page("https://a.ru/", '<a href="https://podcasts.google.com/feed/abc">Listen</a>', {
    static: { lang: "ru" }
  });
  const verified = page("https://a.ru/", '<meta name="yandex-verification" content="x">', {
    static: { lang: "ru-RU" }
  });
  const ads = page("https://a.ru/news", "", {
    rendered: { domHygiene: { adDensity: { slots: 6, inMain: 5, mainWords: 600, aboveFoldShare: 12 } } }
  });
  const found = presenceFindings({ pages: [ru, ads] });
  assert.ok(titles(found).includes("No Yandex verification tag found"));
  assert.ok(titles(found).includes("Links still point to Google Podcasts, which shut down"));
  assert.ok(titles(found).includes("Ads crowd the main content"));
  assert.deepEqual(presenceFindings({ pages: [verified] }), []);
  assert.deepEqual(presenceFindings({ pages: [page("https://a.com/", "", { static: { lang: "en" } })] }), []);
});

test("Rich Pins and legal credentials", () => {
  const pin = '<a href="https://www.pinterest.com/acme/">Pinterest</a>';
  const product = page(
    "https://s.com/p/1",
    `${pin}<meta property="og:type" content="product"><meta property="og:title" content="Tee">`
  );
  const article = page(
    "https://s.com/b/1",
    `${pin}<meta property="og:type" content="article"><meta property="og:title" content="T"><meta property="og:description" content="D"><meta property="article:published_time" content="2026-01-01">`
  );
  const pins = presenceFindings({ pages: [product, article] }).find((item) => item.title.includes("Rich Pins"));
  assert.match(pins.evidence, /\/p\/1 \(no price\)/);
  assert.doesNotMatch(pins.evidence, /\/b\/1/);
  const ld = (json) => `<script type="application/ld+json">${JSON.stringify(json)}</script>`;
  const firm = page("https://law.com/", ld({ "@type": "LegalService", name: "Firm" }));
  const lawyer = page(
    "https://law.com/team/jo",
    ld({
      "@type": "Attorney",
      name: "Jo",
      hasCredential: { "@type": "EducationalOccupationalCredential" },
      memberOf: "State Bar"
    })
  );
  const legal = presenceFindings({ pages: [firm, lawyer] }).find((item) => item.title.startsWith("Lawyer"));
  assert.match(legal.evidence, /Jo on \/team\/jo \(missing knowsAbout\)/);
});

test("Web Bot Auth directory, signed agents in logs, and sitemap hreflang vs HTML", () => {
  const body = JSON.stringify({ keys: [{ kty: "OKP", crv: "Ed25519", x: "abc" }] });
  assert.deepEqual(
    botSignatureDirectory({ status: 200, contentType: "application/http-message-signatures-directory+json", body }),
    { present: true, keys: 1, contentType: "application/http-message-signatures-directory+json" }
  );
  assert.equal(botSignatureDirectory({ status: 404 }).present, false);
  const line = JSON.stringify({
    ClientRequestURI: "/",
    EdgeResponseStatus: 200,
    ClientRequestUserAgent: "Mozilla/5.0 (compatible; ChatGPT-User/1.0)",
    ClientIP: "203.0.113.9",
    RequestHeaders: { "signature-agent": '"https://chatgpt.com"' }
  });
  const analysis = analyzeLogs(line, { report: { pages: [] }, ranges: {} });
  assert.deepEqual(analysis.summary.signedAgents, [{ agent: "chatgpt.com", hits: 1 }]);
  assert.ok(analysis.findings.some((item) => item.title === "Signed AI agents visit your site"));

  const url = "https://a.com/en/";
  const findings = sitemapFindings({
    pages: [
      {
        url,
        finalUrl: url,
        status: 200,
        isHtml: true,
        static: {
          hreflangs: [
            { hreflang: "en", href: url },
            { hreflang: "de", href: "https://a.com/de/" }
          ]
        }
      }
    ],
    inventory: { status: "ready", summary: {} },
    inventoryUrls: [
      {
        url,
        alternates: [
          { hreflang: "en", href: url },
          { hreflang: "fr", href: "https://a.com/fr/" }
        ]
      }
    ]
  });
  const mismatch = findings.find((item) => item.title === "Sitemap hreflang disagrees with the page's hreflang tags");
  assert.match(mismatch.evidence, /de only in the HTML/);
  assert.match(mismatch.evidence, /fr only in the sitemap/);
});

test("AI shopping agents browsing like Chrome are found in logs, with the product, cart and checkout paths they hit", async () => {
  const { agentBrowserName, shoppingStep } = await import("../shared/agent-browsers.js");
  const chrome =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
  assert.equal(agentBrowserName({ userAgent: chrome, signatureAgent: '"https://chatgpt.com"' }), "ChatGPT agent");
  assert.equal(agentBrowserName({ userAgent: `${chrome} Comet/1.2` }), "Perplexity Comet");
  assert.equal(agentBrowserName({ userAgent: chrome, signatureAgent: '"https://agent.muse.ai"' }), "Meta Muse");
  assert.equal(agentBrowserName({ userAgent: chrome }), "", "a plain Chrome visit is a person");
  assert.equal(shoppingStep("/products/deck-saw"), "product");
  assert.equal(shoppingStep("/cart"), "cart");
  assert.equal(shoppingStep("/checkout/shipping"), "checkout");
  const line = (path, status, headers = {}) =>
    JSON.stringify({
      EdgeStartTimestamp: "2026-12-01T10:00:00Z",
      ClientRequestURI: path,
      EdgeResponseStatus: status,
      ClientRequestUserAgent: chrome,
      ClientIP: "203.0.113.9",
      RequestHeaders: headers
    });
  const signed = { "signature-agent": '"https://chatgpt.com"' };
  const analysis = analyzeLogs(
    [
      line("/products/deck-saw", 200, signed),
      line("/cart", 200, signed),
      line("/checkout", 403, signed),
      line("/", 200)
    ].join("\n"),
    { report: { pages: [] }, ranges: {} }
  );
  assert.equal(analysis.agentBrowsers.length, 1);
  assert.deepEqual(
    [
      analysis.agentBrowsers[0].agent,
      analysis.agentBrowsers[0].hits,
      analysis.agentBrowsers[0].blocked,
      analysis.agentBrowsers[0].steps
    ],
    ["ChatGPT agent", 3, 1, { product: 1, cart: 1, checkout: 1, other: 0 }]
  );
  const finding = analysis.findings.find((item) => item.title.startsWith("Your site blocks AI shopping agents"));
  assert.equal(finding.severity, "warning");
});
