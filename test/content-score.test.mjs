import assert from "node:assert/strict";
import test from "node:test";
import {
  buildContentBenchmark,
  buildContentScore,
  draftHtml,
  extractContentFacts,
  scoreAgainstBenchmark,
  scoreDraft
} from "../shared/content-score.js";

const filler = (n, seed) => Array.from({ length: n }, (_, i) => `w${seed}q${i}`).join(" ");
const rival = (extra, seed = 0) =>
  `<html><head><title>Rival</title><script type="application/ld+json">{"@type":"FAQPage"}</script></head><body>
  <nav>Menu pricing login</nav><main><h1>Running shoes</h1><h2>How to choose trail running shoes?</h2>
  <h2>Cushioning and heel drop</h2><p>Trail running shoes need grip. Heel drop matters. Cushioning helps.
  ${extra} ${filler(600, seed)}</p></main><footer>copyright</footer></body></html>`;

test("content facts read the main text, headings, schema and skip nav and footer", () => {
  const facts = extractContentFacts(rival("rock plate"), "https://a.example/");
  assert.equal(facts.title, "Rival");
  assert.deepEqual(facts.headings, ["How to choose trail running shoes?", "Cushioning and heel drop"]);
  assert.equal(facts.questions, 1);
  assert.deepEqual(facts.schemaTypes, ["FAQPage"]);
  assert.equal(facts.terms.has("menu"), false);
  assert.ok(facts.terms.get("heel drop") >= 2);
});

test("the content score lists terms, sections and length the competing pages share and the page lacks", () => {
  const competitors = ["rock plate", "rock plate", "toe box"].map((extra, i) =>
    extractContentFacts(rival(extra, i), `https://r${i}.example/`)
  );
  const page = extractContentFacts(
    "<html><head><title>Shoes</title></head><body><main><h1>Our shoes</h1><p>We sell shoes for running on roads.</p></main></body></html>",
    "https://shop.example.com/shoes"
  );
  const score = buildContentScore({ keyword: "trail running shoes", page, competitors });
  assert.equal(score.status, "ready");
  assert.equal(score.grade, "behind");
  const terms = new Map(score.terms.map((term) => [term.term, term.status]));
  assert.equal(terms.get("heel drop"), "missing");
  assert.equal(terms.get("rock plate"), "missing");
  assert.equal(terms.has("toe box"), false);
  assert.equal(score.terms.find((term) => term.status === "covered")?.status, "covered");
  assert.ok(score.headingGaps.some((gap) => gap.heading === "cushioning and heel drop"));
  assert.deepEqual(score.schemaGaps, [{ type: "FAQPage", competitors: 3 }]);
  assert.match(score.actions.join(" "), /Put "trail running shoes" in the title tag/);

  const strong = buildContentScore({ keyword: "trail running shoes", page: competitors[0], competitors });
  assert.ok(strong.score > score.score + 30);
  assert.equal(buildContentScore({ keyword: "x", page, competitors: [] }).status, "empty");
});

test("a brief survives JSON and scores a page exactly as the one-shot score does, for any mix of pages", () => {
  const vocab = ["heel drop", "rock plate", "toe box", "grip", "cushioning", "trail", "laces", "midsole"];
  let seed = 7;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const page = (i) =>
    `<html><head><title>T${i}</title></head><body><main><h1>Shoes ${i}</h1>${Array.from(
      { length: 1 + rand(4) },
      () => `<h2>${vocab[rand(vocab.length)]}?</h2>`
    ).join("")}<p>${Array.from({ length: 40 + rand(200) }, () => vocab[rand(vocab.length)]).join(" ")} ${filler(
      60 + rand(300),
      i
    )}</p></main></body></html>`;
  for (let round = 0; round < 40; round += 1) {
    const competitors = Array.from({ length: 1 + rand(6) }, (_, i) =>
      extractContentFacts(page(round * 10 + i), `https://r${i}.example/`)
    );
    const own = extractContentFacts(page(round + 500), "https://me.example/");
    const keyword = round % 3 ? "trail running shoes" : "";
    const direct = buildContentScore({ keyword, page: own, competitors });
    const benchmark = JSON.parse(JSON.stringify(buildContentBenchmark({ keyword, competitors })));
    assert.deepEqual(scoreAgainstBenchmark(benchmark, own), direct);
    if (direct.status === "ready") {
      assert.ok(direct.score >= 0 && direct.score <= 100);
      assert.ok(direct.missingCount <= benchmark.terms.length);
    }
  }
});

test("a Markdown draft scores like the same page written in HTML, and HTML is escaped", () => {
  const competitors = ["rock plate", "rock plate", "toe box"].map((extra, i) =>
    extractContentFacts(rival(extra, i), `https://r${i}.example/`)
  );
  const benchmark = buildContentBenchmark({ keyword: "trail running shoes", competitors });
  const markdown = scoreDraft(benchmark, {
    title: "Trail running shoes",
    body: "# Trail running shoes\n## Heel drop\n- rock plate\nTrail running shoes with grip."
  });
  const html = scoreDraft(benchmark, {
    title: "Trail running shoes",
    body: "<h1>Trail running shoes</h1><h2>Heel drop</h2><ul><li>rock plate</li></ul><p>Trail running shoes with grip.</p>"
  });
  assert.deepEqual(markdown, html);
  assert.equal(markdown.page.placement.h1, true);
  assert.match(draftHtml({ body: "<script> & 1 < 2" }), /&lt;script&gt; &amp; 1 &lt; 2/);
});
