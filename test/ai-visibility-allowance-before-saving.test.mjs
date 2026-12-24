import assert from "node:assert/strict";
import test from "node:test";
import { allowanceCoverage, siteMonthlyCost } from "../shared/ai-visibility-allowance.js";

const perAnswer = { anthropic: 0.084, openai: 0.0012, perplexity: 0.01 };

test("a site's monthly cost follows its questions, repeats and engines", () => {
  const weekly = 30 / 7;
  const one = siteMonthlyCost({ prompts: 20, engines: ["anthropic"], perAnswer, runsPerMonth: weekly });
  assert.equal(one.answersPerRun, 20);
  assert.equal(one.usd, Math.round(20 * 0.084 * weekly * 100) / 100);
  const twice = siteMonthlyCost({
    prompts: 20,
    engines: ["anthropic", "openai"],
    repeats: 2,
    perAnswer,
    runsPerMonth: weekly
  });
  assert.equal(twice.answersPerRun, 80);
  assert.equal(twice.usd, Math.round(40 * (0.084 + 0.0012) * weekly * 100) / 100);
});

test("the plan's answer cap scales the cost down", () => {
  const capped = siteMonthlyCost({
    prompts: 25,
    engines: ["anthropic", "perplexity"],
    repeats: 3,
    perAnswer,
    runsPerMonth: 4,
    cap: 120
  });
  assert.equal(capped.answersPerRun, 120);
  const full = 75 * (0.084 + 0.01) * 4;
  assert.equal(capped.usd, Math.round(full * (120 / 150) * 100) / 100);
});

test("coverage says how many sites like this the allowance holds, and when one alone is too many", () => {
  assert.deepEqual(allowanceCoverage(7.2, 100), { share: 7, sitesThatFit: 13, over: false });
  assert.deepEqual(allowanceCoverage(36, 30), { share: 120, sitesThatFit: 0, over: true });
  assert.equal(allowanceCoverage(5, null), null);
  assert.equal(allowanceCoverage(0, 100), null);
});
