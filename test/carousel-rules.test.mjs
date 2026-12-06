import assert from "node:assert/strict";
import test from "node:test";
import { schemaNodes } from "../shared/aeo-signals.js";
import { carouselFacts, carouselFindings, carouselRegion } from "../shared/carousel-rules.js";

const facts = (json) => carouselFacts(schemaNodes([JSON.stringify(json)]));
const hotel = (slug, extra = {}) => ({
  "@type": "Hotel",
  name: slug,
  image: `https://h.de/img/${slug}.jpg`,
  url: `https://h.de/hotels/${slug}`,
  ...extra
});
const list = (items) => ({
  "@type": "ItemList",
  itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, item }))
});
const page = (path, carousel, extra = {}) => ({
  url: `https://h.de${path}`,
  finalUrl: `https://h.de${path}`,
  isHtml: true,
  status: 200,
  carouselFacts: carousel,
  static: { lang: "de-DE", ...(extra.static || {}) },
  ...extra
});

test("European sites get their carousel ItemLists validated", () => {
  const broken = list([hotel("a"), hotel("b", { image: undefined }), hotel("c", { url: "https://other.com/c" })]);
  const good = list([hotel("a"), hotel("b"), hotel("c")]);
  const details = ["a", "b", "c"].map((slug) => page(`/hotels/${slug}`, facts(hotel(slug))));
  const [finding] = carouselFindings({ pages: [page("/berlin", facts(broken)), ...details] });
  assert.match(finding.evidence, /\/berlin \(items that link to another domain, items without an image\)/);
  assert.deepEqual(carouselFindings({ pages: [page("/berlin", facts(good)), ...details] }), []);
  const us = (p) => ({
    ...p,
    url: p.url.replace("h.de", "h.com"),
    finalUrl: p.finalUrl.replace("h.de", "h.com"),
    static: { lang: "en-US" }
  });
  assert.deepEqual(carouselFindings({ pages: [us(page("/berlin", facts(broken)))] }), []);
});

test("list pages that link to hotel pages without an ItemList are flagged", () => {
  const links = ["a", "b", "c"].map((slug) => ({ href: `https://h.de/hotels/${slug}` }));
  const details = ["a", "b", "c"].map((slug) => page(`/hotels/${slug}`, facts(hotel(slug))));
  const category = page("/munich", { lists: [], entities: [] }, { rendered: { internalLinks: links } });
  const [finding] = carouselFindings({ pages: [category, ...details] });
  assert.match(finding.evidence, /\/munich \(links to 3 lodging pages\)/);
  assert.equal(
    carouselRegion([{ url: "https://shop.example/", static: { lang: "en", hreflangs: [{ hreflang: "tr-TR" }] } }]),
    "tr"
  );
  assert.equal(carouselRegion([{ url: "https://shop.example/", static: { lang: "en-GB" } }]), "");
});
