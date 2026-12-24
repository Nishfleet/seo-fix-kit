import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { FIXTURES, SITES } from "./support/accuracy-corpus.mjs";
import { startCorpus } from "./support/accuracy-harness.mjs";
import { PAGE_FACTS_FILE, launchChromium, pageFactsFor, placeholders } from "./support/page-facts-snapshot.mjs";

const recorded = JSON.parse(readFileSync(PAGE_FACTS_FILE, "utf8"));
const REFRESH = "If the change is intended, run npm run page-facts-snapshot and review the fixture diff.";
let browser;
let corpus;

before(async () => {
  browser = await launchChromium();
  corpus = await startCorpus(SITES);
});
after(async () => {
  await corpus?.close();
  await browser?.close();
});

describe("the in-page facts script reads the same facts in real Chromium on the accuracy corpus", () => {
  test("the fixture holds the facts of every corpus page", () => {
    assert.deepEqual(Object.keys(recorded).sort(), FIXTURES.map((fixture) => fixture.name).sort());
  });

  test("the script ran in Chromium on most corpus pages", () => {
    const rendered = Object.values(recorded).filter((pages) => Object.keys(pages).length > 0);
    assert.ok(rendered.length >= FIXTURES.length - 2, `only ${rendered.length} corpus pages have rendered facts`);
  });

  for (const fixture of FIXTURES)
    test(fixture.name, async () => {
      const facts = await pageFactsFor(browser, corpus.origins, placeholders(corpus.origins), fixture);
      assert.deepEqual(facts, recorded[fixture.name], REFRESH);
    });
});
