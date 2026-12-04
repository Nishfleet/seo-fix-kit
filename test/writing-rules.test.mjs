import assert from "node:assert/strict";
import test from "node:test";
import { readingEase, writingFindings, writingSlips } from "../shared/writing-rules.js";

const PLAIN =
  "The shop sends your order fast. You can pay by card or bank. We ship to most places in two days. Returns are free for thirty days. Ask us if you need help with sizes. ".repeat(
    8
  );
const HARD =
  "Notwithstanding the aforementioned considerations, organisational stakeholders necessitate comprehensive operationalisation of multidimensional infrastructural capabilities across interdependent jurisdictions. ".repeat(
    14
  );
const page = (path, text, extra = {}) => ({
  url: `https://shop.example${path}`,
  status: 200,
  isHtml: true,
  rendered: { bodyText: text, wordCount: text.split(/\s+/).length, lang: "en", ...extra }
});

test("reading ease separates plain copy from dense copy and skips short text", () => {
  assert.ok(readingEase(PLAIN) > 70);
  assert.ok(readingEase(HARD) < 0);
  assert.equal(readingEase("Too short to score."), null);
});

test("writing slips catch common misspellings, doubled words and a before a vowel, but not one or user", () => {
  assert.deepEqual(
    writingSlips("We definately recieve the the order. Buy a apple, a one-time pass, a user guide, a hour."),
    ['"definately" (definitely)', '"recieve" (receive)', '"the the" (repeated word)', '"a apple" (an apple)']
  );
  assert.deepEqual(writingSlips(PLAIN), []);
  assert.deepEqual(writingSlips("Compared with SEOmator SEOmator lists tools. ONLY Only the report."), []);
});

test("writing findings only judge English pages with enough text", () => {
  const titles = writingFindings({
    pages: [page("/hard", HARD), page("/typo", `${PLAIN} We recieve orders daily.`), page("/de", HARD, { lang: "de" })]
  }).map((item) => item.title);
  assert.deepEqual(titles, ["Pages are hard to read", "Spelling and grammar slips"]);
  assert.deepEqual(writingFindings({ pages: [page("/ok", PLAIN), page("/short", "Hi there recieve")] }), []);
});
