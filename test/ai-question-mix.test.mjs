import assert from "node:assert/strict";
import test from "node:test";
import { questionKind, questionMix, questionsFromNotes } from "../shared/ai-question-mix.js";

const brand = { name: "Fixkit", aliases: [], host: "fixkit.example" };
const rivals = ["Rival"];

test("questions sort into category, problem, comparison and brand", () => {
  assert.equal(questionKind("best seo audit tool for agencies", brand, rivals), "category");
  assert.equal(questionKind("how do I find broken links on my site", brand, rivals), "problem");
  assert.equal(questionKind("why does my site not show in Google", brand, rivals), "problem");
  assert.equal(questionKind("Rival alternatives for small teams", brand, rivals), "comparison");
  assert.equal(questionKind("Fixkit vs Rival", brand, rivals), "comparison");
  assert.equal(questionKind("is Fixkit worth it", brand, rivals), "brand");
});

test("the mix shows which kinds fall short of 5, 4, 3 and 3", () => {
  const texts = [
    "best seo audit tool",
    "top seo audit software",
    "seo audit tool for agencies",
    "cheap site audit tool",
    "seo checker for wordpress",
    "is Fixkit worth it"
  ];
  const mix = questionMix(texts, brand, rivals);
  assert.deepEqual(mix.counts, { category: 5, problem: 0, comparison: 0, brand: 1 });
  assert.deepEqual(mix.target, { category: 5, problem: 4, comparison: 3, brand: 3 });
  assert.deepEqual(
    mix.short.map((row) => [row.kind, row.missing]),
    [
      ["problem", 4],
      ["comparison", 3],
      ["brand", 2]
    ]
  );
});

test("the mix's examples come from the site's own brand, competitors and questions", () => {
  const bikes = { name: "Orbitbikes", aliases: [], host: "orbitbikes.example" };
  const mix = questionMix(["best trail running shoes", "top trail shoes for beginners"], bikes, ["velocity-cycles"]);
  assert.deepEqual(Object.fromEntries(mix.short.map((row) => [row.kind, row.example])), {
    category: "best trail running shoes",
    problem: "how do I choose the right trail running shoes",
    comparison: "Orbitbikes vs Velocity Cycles",
    brand: "is Orbitbikes worth it"
  });
  for (const row of mix.short) assert.equal(questionKind(row.example, bikes, ["velocity-cycles"]), row.kind);
  assert.doesNotMatch(JSON.stringify(mix.short), /invoice/i);
});

test("the mix's examples are neutral when the site gives nothing to build them from", () => {
  const mix = questionMix(["is Fixkit worth it"], {}, []);
  assert.deepEqual(Object.fromEntries(mix.short.map((row) => [row.kind, row.example])), {
    category: "best [what you sell] for [who buys it]",
    problem: "how do I [solve the problem you fix]",
    comparison: "[your brand] vs [a competitor]",
    brand: "is [your brand] worth it"
  });
});

test("questions come out of pasted call notes and tickets, labels and repeats dropped", () => {
  const notes = `Call with Dana, 3 Dec
Customer: Do you work with Shopify stores? We tried Rival last year.
- Q: how long does the first audit take
Ticket #88: "Can I export the report as a PDF?" Thanks!
Customer: Do you work with Shopify stores?
ok`;
  assert.deepEqual(questionsFromNotes(notes), [
    "Do you work with Shopify stores?",
    "how long does the first audit take?",
    "Can I export the report as a PDF?"
  ]);
});
