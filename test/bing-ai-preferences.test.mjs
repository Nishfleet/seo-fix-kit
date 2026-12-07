import assert from "node:assert/strict";
import test from "node:test";
import { bingAiPreferences, robotsMetaNotes } from "../shared/site-audit-rules.js";

const before = Date.UTC(2026, 11, 6);
const tool = Date.UTC(2027, 0, 10);
const after = Date.UTC(2027, 2, 2);
const notes = (input, now = before) => robotsMetaNotes({ now, ...input });

test("reads Bing's AI grounding and training preferences from meta tags and headers", () => {
  assert.deepEqual(bingAiPreferences("ai-grounding:disallow, ai-training: disallowextended"), {
    grounding: "disallow",
    training: "disallowextended"
  });
  assert.deepEqual(bingAiPreferences("bingbot: AI-Grounding:Allow"), { grounding: "allow", training: "" });
  assert.deepEqual(bingAiPreferences("noindex"), { grounding: "", training: "" });
});

test("noarchive without a grounding preference warns about the 1 March 2027 deadline", () => {
  const found = notes({ bingbot: "noarchive" });
  assert.equal(found.length, 2);
  assert.match(found[0].title, /Copilot/);
  assert.match(found[1].title, /stops keeping this page out of Bing AI on 1 March 2027/);
  assert.match(found[1].fix, /ai-grounding:disallow/);
  assert.match(found[1].fix, /From 15 December 2026/);
  assert.match(notes({ robots: "nocache" }, tool)[1].fix, /^.*In Bing Webmaster Tools/);
  const ended = notes({ bingbot: "noarchive, nocache" }, after);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].severity, "warning");
  assert.match(ended[0].title, /no longer reads noarchive and nocache/);
  assert.doesNotMatch(ended[0].fix, /Webmaster Tools/);
});

test("a grounding preference replaces the deadline note and is reported", () => {
  const found = notes({ bingbot: "noarchive", header: "bingbot: ai-grounding:disallow" });
  assert.deepEqual(
    found.map((note) => note.title),
    ["Robots meta limits how Microsoft Copilot can use this page", "This page asks Bing to keep it out of AI answers"]
  );
  assert.match(notes({ bingbot: "ai-grounding:disallowextended" })[0].title, /which Microsoft AI services/);
  assert.deepEqual(notes({ bingbot: "ai-grounding:allow, ai-training:disallow" }), []);
});

test("unknown values are flagged", () => {
  const found = notes({ robots: "ai-grounding:no" });
  assert.equal(found[0].severity, "warning");
  assert.match(found[0].title, /can't read this page's ai-grounding value/);
});
