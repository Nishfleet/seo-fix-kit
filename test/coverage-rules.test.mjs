import assert from "node:assert/strict";
import test from "node:test";
import { coverageFindings, detectLanguage, merchantListingGaps } from "../shared/coverage-rules.js";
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
