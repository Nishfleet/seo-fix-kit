import { FIXTURES, SITES } from "./accuracy-corpus.mjs";
import { corpusEngine, describeResult, passed, runFixture, scoreCorpus, startCorpus } from "./accuracy-harness.mjs";

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const only = args.filter((arg) => !arg.startsWith("--"));
const fixtures = only.length ? FIXTURES.filter((fixture) => only.includes(fixture.name)) : FIXTURES;

const corpus = await startCorpus(SITES);
const engine = corpusEngine();
const results = [];
try {
  for (const fixture of fixtures) {
    const result = await runFixture(engine, fixture, corpus.origins);
    results.push(result);
    console.log(describeResult(result));
    if (verbose)
      for (const finding of result.issues)
        console.log(
          `        [${finding.severity}] ${finding.title} :: ${String(finding.evidence || "").slice(0, 120)}`
        );
  }
} finally {
  await corpus.close();
}

const score = scoreCorpus(results);
const percent = (value) => `${(value * 100).toFixed(1)}%`;
console.log("");
console.log(`Fixtures:  ${score.passed}/${score.total} pass`);
console.log(`Labels:    ${score.tp} found, ${score.fn} missed, ${score.fp} false alarms`);
console.log(`Precision: ${percent(score.precision)}`);
console.log(`Recall:    ${percent(score.recall)}`);
process.exitCode = results.every(passed) ? 0 : 1;
