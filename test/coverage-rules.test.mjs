import assert from "node:assert/strict";
import test from "node:test";
import { coverageFindings, detectLanguage, merchantListingGaps, organizationSameAs } from "../shared/coverage-rules.js";
import { pageContentFindings } from "../shared/page-content-rules.js";
import { buildKeywordRankAudit } from "../shared/keyword-rank-audit.js";
import { accessibilityFinding } from "../shared/site-audit-rules.js";

const SPANISH =
  "el sistema de la tienda es para los clientes que buscan productos con una entrega rápida y del mejor precio ".repeat(
    12
  );
const ENGLISH = "the shop sends your order to you in two days and the price is fair for this kind of tool ".repeat(10);
const page = (path, rendered, extra = {}) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  renderMode: "rendered",
  isHtml: true,
  rendered: { scripts: [], accessibility: {}, ...rendered },
  ...extra
});

test("language detection needs enough text and a clear winner", () => {
  assert.equal(detectLanguage(SPANISH), "es");
  assert.equal(detectLanguage(ENGLISH), "en");
  assert.equal(detectLanguage("hello world"), null);
});

test("merchant listing gaps list the missing offer fields, and an org-wide return policy counts", () => {
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Saw",
    offers: { "@type": "Offer", price: "9" }
  };
  assert.deepEqual(merchantListingGaps([JSON.stringify(product)]), [
    "offers.priceCurrency",
    "offers.availability",
    "offers.shippingDetails",
    "offers.hasMerchantReturnPolicy"
  ]);
  const withOrg = {
    "@graph": [product, { "@type": "Organization", hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy" } }]
  };
  assert.ok(!merchantListingGaps([JSON.stringify(withOrg)]).includes("offers.hasMerchantReturnPolicy"));
  assert.deepEqual(merchantListingGaps(['{"@type":"WebSite"}', "not json"]), []);
});

test("coverage findings: merchant fields, wrong lang, analytics gaps and the EAA statement", () => {
  const ga = [{ src: "https://www.googletagmanager.com/gtag/js?id=G-1" }];
  const titles = coverageFindings({
    pages: [
      page(
        "/",
        { lang: "en", bodyText: ENGLISH, scripts: ga, schemaTypes: ["Product"] },
        { merchantGaps: ["offers.availability"] }
      ),
      page("/es/", { lang: "en", bodyText: SPANISH, scripts: [] })
    ]
  }).map((item) => item.title);
  assert.deepEqual(titles, [
    "Product schema lacks merchant listing details",
    "Page language doesn't match the lang attribute",
    "Analytics tag is missing on some pages",
    "No accessibility statement"
  ]);
  const quiet = coverageFindings({ pages: [page("/", { lang: "en", bodyText: ENGLISH, scripts: ga })] });
  assert.deepEqual(quiet, []);
  assert.deepEqual(
    coverageFindings({ pages: [page("/", { lang: "en", bodyText: ENGLISH })] }).map((item) => item.title),
    ["No analytics tag found"]
  );
});

test("WCAG 2.2 additions: small targets, hidden focus and a missing main landmark", () => {
  const found = accessibilityFinding(
    { smallTargets: { count: 2, examples: ["a.icon"] }, focusOutlineRemoved: true, noMainLandmark: true },
    "home"
  );
  assert.equal(found.severity, "warning");
  assert.match(found.evidence, /2\.5\.8/);
  assert.match(found.evidence, /2\.4\.7/);
  assert.match(found.evidence, /<main>/);
});

test("organization sameAs: bad entries and profiles that differ between pages", () => {
  const org = (sameAs) => JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", sameAs });
  assert.deepEqual(organizationSameAs([org(["https://www.linkedin.com/company/acme/", "@acme"])]), {
    profiles: ["linkedin.com/company/acme"],
    invalid: ["@acme"]
  });
  assert.equal(organizationSameAs(['{"@type":"WebSite","sameAs":"https://x.com/acme"}']), null);
  const ga = [{ src: "https://www.googletagmanager.com/gtag/js?id=G-1" }];
  const site = (path, json) =>
    page(path, { lang: "en", bodyText: ENGLISH, scripts: ga }, { orgSameAs: organizationSameAs([json]) });
  const titles = coverageFindings({
    pages: [
      site("/", org(["https://x.com/acme", "https://www.linkedin.com/company/acme"])),
      site("/about", org(["https://x.com/acme", "acme on facebook"]))
    ]
  }).map((item) => item.title);
  assert.deepEqual(titles, [
    "Organization sameAs entries are not full URLs",
    "Organization profiles differ between pages"
  ]);
  const same = coverageFindings({
    pages: [site("/", org(["https://x.com/acme"])), site("/about", org("https://www.x.com/acme/"))]
  });
  assert.deepEqual(same, []);
});

test("a video page with little text and no transcript gets a transcript notice", () => {
  const video = (bodyText, wordCount) =>
    pageContentFindings({
      url: "https://shop.example/demo",
      rendered: {
        finalUrl: "https://shop.example/demo",
        title: "Product demo video for the saw",
        h1s: ["Product demo"],
        videoEmbeds: ["https://www.youtube.com/embed/abc"],
        schemaTypes: ["VideoObject"],
        bodyText,
        wordCount
      }
    }).map((item) => item.title);
  assert.ok(video("Watch the demo.", 3).includes("Video has no transcript on the page on page"));
  assert.ok(
    !video("Watch the demo. Transcript: hello", 5).some((title) => title.startsWith("Video has no transcript"))
  );
  assert.ok(!video("words ".repeat(500), 500).some((title) => title.startsWith("Video has no transcript")));
});

test("a target keyword with no search data is checked against its page's title and body", () => {
  const report = {
    url: "https://shop.example/",
    pages: [
      {
        url: "https://shop.example/saws",
        rendered: { title: "Hand tools", h1s: ["Tools"], description: "", bodyText: "We sell tools." }
      },
      {
        url: "https://shop.example/drills",
        rendered: { title: "Cordless drills", h1s: ["Cordless drills"], bodyText: "Our cordless drills last." }
      }
    ]
  };
  const audit = buildKeywordRankAudit(report, [
    { query: "japanese pull saw", pageUrl: "https://shop.example/saws" },
    { query: "cordless drills", pageUrl: "https://shop.example/drills" }
  ]);
  assert.equal(audit.summary.targetKeywordRows, 1);
  const repair = audit.repairOpportunities.find(
    (item) => item.title === "Pages don't use the keyword you're targeting"
  );
  assert.match(
    repair.proof,
    /"japanese pull saw" on \/saws, which is missing from the title, H1 or description and body text/
  );
});
