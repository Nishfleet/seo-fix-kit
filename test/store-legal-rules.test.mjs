import assert from "node:assert/strict";
import test from "node:test";
import { isEuOrUkLocale, storeLegalFacts, storeMarkupFacts, storeMarkupFindings } from "../shared/store-markup.js";

const page = (path, extra) => ({
  url: `https://site.example${path}`,
  finalUrl: `https://site.example${path}`,
  isHtml: true,
  rendered: { bodyText: "", title: "Site" },
  ...extra
});
const lamp = (price = "40") =>
  storeMarkupFacts([
    JSON.stringify({
      "@type": "Product",
      name: "Lamp",
      offers: { "@type": "Offer", price, priceCurrency: "EUR", availability: "https://schema.org/InStock" }
    })
  ]);

test("a review site mention in a footer is not a review widget, and non-stores get no review rule", () => {
  const footer = storeLegalFacts({
    html: '<footer><a href="https://www.trustpilot.com/review/site.example">See our reviews on Trustpilot</a></footer>',
    bodyText: "See our reviews on Trustpilot",
    lang: "en"
  });
  assert.equal(footer?.reviewWidgets, undefined);
  const widget = storeLegalFacts({
    html: '<script src="https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js"></script>',
    lang: "en"
  });
  assert.deepEqual(widget.reviewWidgets, ["Trustpilot"]);
  const saas = storeMarkupFindings({
    pages: [page("/", { storeLegal: widget }), page("/download", { storeLegal: { lang: "en", epubLinks: 1 } })],
    priceHistory: [],
    now: Date.now()
  }).map((item) => item.title);
  assert.ok(!saas.includes("Reviews don't say how they are verified"));
  assert.ok(!saas.includes("E-book has no accessibility information"));
  const shop = storeMarkupFindings({
    pages: [page("/lamp", { storeFacts: lamp(), storeLegal: widget })],
    priceHistory: [],
    now: Date.now()
  }).map((item) => item.title);
  assert.ok(shop.includes("Reviews don't say how they are verified"));
});

test("the was price is the struck price nearest the product, not a related item's", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  const legal = storeLegalFacts({
    html: "<p><s>€50,00</s> €40,00</p><aside><s>€199,00</s> €149,00</aside>",
    bodyText: "€50,00 €40,00 Lowest price in the last 30 days: €45,00",
    lang: "de-DE"
  });
  const findings = storeMarkupFindings({
    pages: [page("/lamp", { storeFacts: lamp(), storeLegal: legal })],
    priceHistory: [{ url: "https://site.example/lamp", price: 45, at: "2026-11-20T00:00:00Z" }],
    now
  });
  const inflated = findings.find((item) => item.title === "Struck-through prices are higher than your recent prices");
  assert.match(inflated.evidence, /was EUR 50 shown, EUR 45 seen in the last 30 days/);
});

test("a struck recommended retail price is not a sale price, and only EU or UK stores need review verification", () => {
  const uvp = storeLegalFacts({ html: "<p>UVP <s>€59,99</s> Jetzt €49,99</p>", bodyText: "UVP €59,99", lang: "de-DE" });
  assert.equal(uvp, null);
  const sale = storeLegalFacts({ html: "<p><s>€59,99</s> Jetzt €49,99</p>", bodyText: "€59,99", lang: "de-DE" });
  assert.deepEqual(sale.sale.struck, [59.99]);
  assert.equal(isEuOrUkLocale("en-US", "USD"), false);
  assert.equal(isEuOrUkLocale("en-GB", ""), true);
  assert.equal(isEuOrUkLocale("de", "EUR"), true);
});
