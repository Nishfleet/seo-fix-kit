import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRun } from "../shared/ai-visibility.js";
import { answerCounts, cellCounts, dotState, rowMissed, silentEngines } from "../src/lib/ai-visibility-counts.js";

const site = { brand: { name: "Acme", host: "acme.com" }, competitors: [{ name: "Rival", host: "rival.com" }] };
const sample = (provider, prompt, mentioned, extra = {}) => ({
  provider,
  prompt,
  mentioned,
  cited: false,
  position: mentioned ? 1 : null,
  competitors: [{ name: "Rival", mentioned: !mentioned }],
  citedHosts: [],
  citations: [],
  ...extra
});

test("the figure, the dots and the missed tab count the same answers as the run summary", () => {
  const samples = [
    sample("openai", "best saw", true),
    sample("openai", "best saw", false),
    sample("perplexity", "best saw", true),
    sample("openai", "cheap saw", false),
    sample("perplexity", "cheap saw", false),
    sample("openai", "acme review", true),
    sample("perplexity", "acme review", true),
    sample("openai", "saw for oak", true),
    { provider: "perplexity", prompt: "saw for oak", error: "timeout" }
  ];
  const summary = summarizeRun(samples, site);
  const counts = answerCounts(summary);
  assert.equal(counts.answers, summary.answers);
  assert.equal(counts.named, summary.shareOfVoice.find((row) => row.isBrand).mentions);
  assert.equal(counts.rate, summary.mentionRate);
  assert.equal(counts.noAnswer, 1);
  assert.deepEqual(counts, { answers: 8, named: 5, noAnswer: 1, rate: 63 });

  const byPrompt = Object.fromEntries(summary.prompts.map((row) => [row.prompt, row]));
  assert.equal(dotState(byPrompt["best saw"].providers.openai), "some");
  assert.equal(dotState(byPrompt["best saw"].providers.perplexity), "named");
  assert.equal(dotState(byPrompt["cheap saw"].providers.openai), "missing");
  assert.equal(dotState(byPrompt["saw for oak"].providers.perplexity), "error");
  assert.equal(dotState(undefined), "none");

  let dotNamed = 0;
  let dotAnswers = 0;
  for (const row of summary.prompts)
    for (const cell of Object.values(row.providers)) {
      const cellCount = cellCounts(cell);
      if (!cellCount) continue;
      dotNamed += cellCount.named;
      dotAnswers += cellCount.answers;
    }
  assert.equal(dotNamed, counts.named);
  assert.equal(dotAnswers, counts.answers);

  const missed = summary.prompts.filter(rowMissed).map((row) => row.prompt);
  assert.deepEqual(missed.sort(), ["best saw", "cheap saw"]);
});

test("older summaries without per-cell counts still count one answer per cell", () => {
  assert.deepEqual(cellCounts({ mentioned: true }), { answers: 1, named: 1 });
  assert.deepEqual(cellCounts({ mentioned: false }), { answers: 1, named: 0 });
  assert.equal(cellCounts({ error: true }), null);
});

test("an engine that sent nothing back for every question is named as silent", () => {
  const summary = {
    prompts: [
      { providers: { openai: { mentioned: true }, perplexity: { error: "x" }, gemini: { error: "y" } } },
      { providers: { openai: { mentioned: false }, perplexity: { error: "x" }, gemini: { mentioned: true } } }
    ]
  };
  assert.deepEqual(silentEngines(summary), { silent: ["perplexity"], silentCells: 2 });
});
