import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { buildContentBenchmark, extractContentFacts, scoreDraft } from "../shared/content-score.js";
import { FACT_LIMIT, buildFactBenchmark, factSentences } from "../shared/fact-coverage.js";

const FACTS = [
  "HubSpot offers a free plan for up to 1,000 marketing contacts.",
  "Most small teams pay about $50 per user each month for a CRM.",
  "Salesforce was founded in 1999 and leads the market by revenue.",
  "Pipedrive shows every deal as a card on a visual sales pipeline.",
  "Moving data between CRM tools usually takes two to four weeks.",
  "Zoho CRM costs $14 per user monthly on the standard plan.",
  "Contact scoring ranks leads by how likely they are to buy soon.",
  "Email sync logs every customer conversation against the right record."
];

const page = (url, facts) =>
  extractContentFacts(
    `<html><title>CRM</title><main><h1>Best CRM</h1>${facts.map((fact) => `<p>${fact}</p>`).join("")}<p>${"crm pipeline lead deal ".repeat(40)}</p></main></html>`,
    url
  );

const sources = fc.record({
  rivals: fc.array(fc.subarray(FACTS.map((_, index) => index)), { minLength: 1, maxLength: 5 }),
  overview: fc.subarray(
    FACTS.map((_, index) => index),
    { maxLength: 3 }
  )
});

function world({ rivals, overview }) {
  const competitors = rivals.map((picked, index) =>
    page(
      `https://rival-${index}.example/`,
      picked.map((at) => FACTS[at])
    )
  );
  const overviewText = overview.map((at) => FACTS[at]).join(" ");
  return {
    competitors,
    overviewText,
    benchmark: buildContentBenchmark({ keyword: "crm", competitors, overview: overviewText })
  };
}

test("a key fact comes from the AI Overview or at least two competing pages, never one page alone", () => {
  fc.assert(
    fc.property(sources, (input) => {
      const { benchmark } = world(input);
      assert.ok(benchmark.facts.length <= FACT_LIMIT);
      for (const fact of benchmark.facts) assert.ok(fact.overview || fact.competitors >= 2, JSON.stringify(fact));
      const expected = FACTS.filter(
        (_, at) => input.overview.includes(at) || input.rivals.filter((picked) => picked.includes(at)).length >= 2
      );
      assert.equal(benchmark.facts.length, expected.length);
    }),
    { numRuns: 60 }
  );
});

test("writing a missing fact covers it and never uncovers another, and the JSON brief scores the same", () => {
  fc.assert(
    fc.property(sources, fc.subarray(FACTS.map((_, index) => index)), (input, written) => {
      const { benchmark } = world(input);
      if (!benchmark.facts.length) return;
      const body = written.map((at) => FACTS[at]).join("\n\n");
      const before = scoreDraft(benchmark, { title: "CRM", body });
      const roundTrip = scoreDraft(JSON.parse(JSON.stringify(benchmark)), { title: "CRM", body });
      assert.deepEqual(roundTrip.factCoverage, before.factCoverage);
      const missing = before.factCoverage.facts.find((fact) => !fact.covered);
      if (!missing) return assert.equal(before.factCoverage.score, 100);
      const after = scoreDraft(benchmark, { title: "CRM", body: `${body}\n\n${missing.text}` });
      const coveredAfter = new Set(after.factCoverage.facts.filter((fact) => fact.covered).map((fact) => fact.text));
      assert.ok(coveredAfter.has(missing.text));
      for (const fact of before.factCoverage.facts) if (fact.covered) assert.ok(coveredAfter.has(fact.text));
      assert.ok(after.factCoverage.score > before.factCoverage.score);
    }),
    { numRuns: 60 }
  );
});

test("long unpunctuated runs are still read in windows, and numbers stay part of a fact", () => {
  const run = `${"word ".repeat(70)}Trail shoes with a 4 mm lug grip wet roots`;
  const rows = factSentences([run]);
  assert.ok(rows.length >= 1);
  assert.ok(rows.every((row) => !row.fact));
  assert.ok(rows.some((row) => row.key.includes("4")));
  assert.deepEqual(buildFactBenchmark({ competitors: [], overview: "" }), []);
});
