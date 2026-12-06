import assert from "node:assert/strict";
import test from "node:test";
import { cleanEngines, cleanSiteSettings, enginesForSite } from "../shared/ai-visibility.js";

const on = [
  { key: "openai", model: "a" },
  { key: "perplexity", model: "b" },
  { key: "gemini", model: "c" }
];

test("a site asks only the engines its owner picked, and every engine when none are picked", () => {
  assert.deepEqual(
    enginesForSite(on, ["perplexity"]).map((engine) => engine.key),
    ["perplexity"]
  );
  assert.equal(enginesForSite(on, []).length, 3);
  assert.equal(enginesForSite(on, ["switched-off"]).length, 3, "an engine that was turned off falls back to all");
});

test("engine choices are cleaned and kept with the site settings", () => {
  assert.deepEqual(cleanEngines(["OpenAI", "openai", " gemini ", "<script>", 4]), ["openai", "gemini"]);
  assert.deepEqual(cleanEngines("openai"), []);
  assert.deepEqual(cleanSiteSettings({ host: "acme.example", engines: ["gemini"] }).engines, ["gemini"]);
});
