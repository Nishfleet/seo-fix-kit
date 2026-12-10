import assert from "node:assert/strict";
import test from "node:test";
import { qualitySchemaFacts } from "../shared/quality-audit.js";
import { historyFacts } from "../shared/skillpack-rules.js";
import { isEuOrUkLocale, storeLegalFacts } from "../shared/store-markup.js";
import { staticContentSignals } from "../shared/content-signals.js";
import { writingSlips } from "../shared/writing-rules.js";

test("an author linked by @id to a Person node keeps that person's profile links", () => {
  const id = "https://site.example/#/schema/person/1";
  const { authors } = qualitySchemaFacts([
    { types: ["article"], node: { "@type": "Article", author: { "@id": id } } },
    { types: ["person"], node: { "@type": "Person", "@id": id, name: "Ann", sameAs: ["https://x.example/ann"] } }
  ]);
  assert.equal(authors[0].type, "person");
  assert.equal(authors[0].sameAs, 1);
});

test("a lightbox that closes on back is not a back-button trap, a handler that pushes again is", () => {
  const trap = (js) => historyFacts(`<script>${js}</script>`).backTrap;
  assert.equal(
    trap(
      'addEventListener("popstate", function () { closeBox(); }); function openBox() { history.pushState({}, "", "#b"); }'
    ),
    false
  );
  assert.equal(trap('addEventListener("popstate", (e) => { history.pushState(null, "", location.href); });'), true);
  assert.equal(trap('window.onpopstate = () => location.href = "/stay"; function f() { a(); }'), true);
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

test("Japanese passages count words, and repeated words never span a line break", () => {
  const { passages } = staticContentSignals("<h2>東京の天気</h2><p>東京は今日晴れです。明日は雨が降るでしょう。</p>");
  assert.ok(passages[0].words > 5);
  assert.deepEqual(writingSlips("Read more about\nabout us"), []);
  assert.equal(writingSlips("the the cat").length, 1);
});

test("rating values outside their scale or zero counts are flagged as values Google rejects", async () => {
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  const rating = (extra) =>
    structuredDataProblems([
      JSON.stringify({ "@type": "Product", name: "Lamp", aggregateRating: { "@type": "AggregateRating", ...extra } })
    ]).find((problem) => problem.type === "AggregateRating");
  assert.equal(rating({ ratingValue: "4.6", reviewCount: 12 }), undefined);
  assert.deepEqual(rating({ ratingValue: 9, reviewCount: 12 }).invalid, [
    "ratingValue 9 outside its 1-5 scale (add bestRating 10)"
  ]);
  assert.equal(rating({ ratingValue: 9, bestRating: 10, reviewCount: 3 }), undefined);
  assert.deepEqual(rating({ ratingValue: 4, ratingCount: 0 }).invalid, ["ratingCount 0, which must be above 0"]);
});

test("hreflang country codes used as languages and en-uk are flagged with the right code", async () => {
  const { hreflangSlip } = await import("../shared/audit-engine.js");
  assert.match(hreflangSlip("en-uk"), /en-gb/);
  assert.match(hreflangSlip("jp"), /"ja"/);
  assert.match(hreflangSlip("de-eu"), /language alone/);
  assert.equal(hreflangSlip("en-gb"), "");
  assert.equal(hreflangSlip("se"), "");
});
