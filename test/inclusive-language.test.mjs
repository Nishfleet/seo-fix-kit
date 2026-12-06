import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { buildContentBenchmark, extractContentFacts, scoreDraft } from "../shared/content-score.js";
import { inclusiveLanguage } from "../shared/inclusive-language.js";

test("flagged wording comes with a category, a level and a suggestion, avoid first", () => {
  const found = inclusiveLanguage(
    "Our chairman says the tool is crazy fast. Crazy! It helps the elderly and anyone wheelchair-bound. Add IPs to the whitelist."
  );
  assert.deepEqual(
    found.map((item) => [item.phrase, item.level, item.count]),
    [
      ["the elderly", "avoid", 1],
      ["wheelchair-bound", "avoid", 1],
      ["crazy", "consider", 2],
      ["chairman", "consider", 1],
      ["whitelist", "consider", 1]
    ]
  );
  assert.equal(found[0].instead, "older people");
  assert.match(found[0].example, /the elderly/);
});

test("words that only contain a flagged phrase are left alone", () => {
  assert.deepEqual(
    inclusiveLanguage(
      "The poor quality images need a fix. Run node-gyp rebuild. A blacklisted word stays? No: blacklisting. Germany and humanity."
    ).map((item) => item.phrase),
    ["blacklisted", "blacklisting"]
  );
  fc.assert(
    fc.property(fc.stringMatching(/^[a-z ]{0,80}$/), (text) => {
      for (const item of inclusiveLanguage(text)) assert.ok(text.toLowerCase().includes(item.phrase));
    })
  );
});

test("the live score lists wording to review from the draft and changes nothing else", () => {
  const rival = extractContentFacts(
    `<html><main><h1>Care</h1><p>${"home care support for families and carers ".repeat(30)}</p></main></html>`,
    "https://rival.example/"
  );
  const benchmark = buildContentBenchmark({ keyword: "home care", competitors: [rival, rival] });
  const plain = scoreDraft(benchmark, { title: "Home care", body: "Home care that helps older people stay at home." });
  const flagged = scoreDraft(benchmark, { title: "Home care", body: "Home care that helps the elderly stay at home." });
  assert.deepEqual(plain.inclusiveLanguage, []);
  assert.deepEqual(
    flagged.inclusiveLanguage.map((item) => item.phrase),
    ["the elderly"]
  );
  assert.equal(flagged.score, plain.score);
});
