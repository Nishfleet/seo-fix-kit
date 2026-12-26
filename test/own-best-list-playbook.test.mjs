import assert from "node:assert/strict";
import test from "node:test";
import { buildGrowthPlaybook } from "../shared/playbook-files.js";

const page = (url, title) => ({ url, rendered: { finalUrl: url, title, h1s: [title], wordCount: 600 } });

test("the playbook drafts a fair best-of list: real rivals, a method, and a line saying we wrote it", () => {
  const playbook = buildGrowthPlaybook({
    url: "https://deck.example/",
    scannedAt: "2026-12-24T00:00:00Z",
    pages: [page("https://deck.example/", "Deck Co | Composite decking")],
    competitorBenchmark: { competitors: [{ host: "trex.com" }, { host: "fiberon.com" }] }
  });
  assert.ok(playbook.sections.includes("Your own best-of list"));
  const list = playbook.content.slice(playbook.content.indexOf("# Your own best-of list"));
  assert.match(list, /We make .*, one of the tools on this list/);
  assert.match(list, /Trex/i);
  assert.match(list, /Fiberon/i);
  assert.match(list, /\[NEEDS FACT: real rival 3\]/, "missing rivals are asked for, never invented");
  assert.match(list, /in 2026/);
  assert.match(list, /Don't pay for, swap or ask for spots/);
});
