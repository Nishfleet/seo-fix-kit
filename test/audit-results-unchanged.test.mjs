import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { FIXTURES, SITES } from "./support/accuracy-corpus.mjs";
import { corpusEngine, startCorpus } from "./support/accuracy-harness.mjs";
import { SNAPSHOT_FILE, auditCorpus, placeholders, stopWallClockTimeouts } from "./support/audit-snapshot.mjs";

const recorded = JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8"));
const REFRESH = "If the change is intended, run npm run audit-snapshot and review the fixture diff.";
let corpus;
let restoreTimeouts;

before(async () => {
  restoreTimeouts = stopWallClockTimeouts();
  const started = await startCorpus(SITES);
  corpus = {
    close: started.close,
    origins: started.origins,
    engine: corpusEngine(),
    normalise: placeholders(started.origins)
  };
});
after(async () => {
  await corpus?.close();
  restoreTimeouts?.();
});

describe("audit results stay the same on the accuracy corpus", () => {
  test("the fixture holds one snapshot for every corpus page", () => {
    assert.deepEqual(Object.keys(recorded).sort(), FIXTURES.map((fixture) => fixture.name).sort());
  });

  for (const fixture of FIXTURES)
    test(fixture.name, async () => {
      const { snapshot, disagreements } = await auditCorpus(corpus, fixture);
      assert.deepEqual(disagreements, [], "every score in the report comes from the final findings");
      assert.deepEqual(snapshot, recorded[fixture.name], REFRESH);
    });
});
