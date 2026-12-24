import assert from "node:assert/strict";
import test from "node:test";
import { buildRunItems, probeEnginesOff } from "../shared/ai-visibility-depth.js";

const engines = [{ key: "anthropic" }, { key: "gemini" }];

test("an engine out of credit is asked only the first question once, so a run sees when it's back", () => {
  const items = buildRunItems({ prompts: 4, engines, repeats: 2 });
  const kept = probeEnginesOff(items, engines, new Set(["gemini"]));
  const gemini = kept.filter((item) => engines[item.e].key === "gemini");
  assert.deepEqual(gemini, [{ p: 0, e: 1, r: 0 }]);
  assert.equal(
    kept.filter((item) => engines[item.e].key === "anthropic").length,
    items.filter((item) => engines[item.e].key === "anthropic").length,
    "engines that answer keep every question and repeat"
  );
  assert.deepEqual(probeEnginesOff(items, engines, new Set()), items);
});
