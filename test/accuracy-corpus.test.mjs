import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { FIXTURES, SITES } from "./support/accuracy-corpus.mjs";
import {
  corpusEngine,
  describeResult,
  passed,
  runFixture,
  scoreCorpus,
  startCorpus
} from "./support/accuracy-harness.mjs";

let corpus;
const engine = corpusEngine();
const results = [];

before(async () => {
  corpus = await startCorpus(SITES);
});
after(() => corpus?.close());

describe("accuracy corpus", () => {
  test("covers at least 30 labelled fixtures, each on a site that exists", () => {
    assert.ok(FIXTURES.length >= 30, `only ${FIXTURES.length} fixtures`);
    const names = new Set(SITES.map((site) => site.name));
    for (const fixture of FIXTURES) assert.ok(names.has(fixture.site), `${fixture.name}: unknown site ${fixture.site}`);
    assert.equal(new Set(FIXTURES.map((fixture) => fixture.name)).size, FIXTURES.length, "fixture names are unique");
  });

  for (const fixture of FIXTURES)
    test(fixture.name, async () => {
      const result = await runFixture(engine, fixture, corpus.origins);
      results.push(result);
      assert.ok(passed(result), describeResult(result));
    });

  test("precision and recall are both 100%", () => {
    const score = scoreCorpus(results);
    assert.equal(score.total, FIXTURES.length);
    assert.deepEqual({ precision: score.precision, recall: score.recall }, { precision: 1, recall: 1 });
  });
});
