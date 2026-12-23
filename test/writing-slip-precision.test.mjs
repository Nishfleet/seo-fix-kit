import assert from "node:assert/strict";
import test from "node:test";
import { staticContentSignals } from "../shared/content-signals.js";
import { writingSlips } from "../shared/writing-rules.js";

test("Japanese passages count words, and repeated words never span a line break", () => {
  const { passages } = staticContentSignals("<h2>東京の天気</h2><p>東京は今日晴れです。明日は雨が降るでしょう。</p>");
  assert.ok(passages[0].words > 5);
  assert.deepEqual(writingSlips("Read more about\nabout us"), []);
  assert.equal(writingSlips("the the cat").length, 1);
});

test("letter grades and product codes are not article slips", () => {
  assert.deepEqual(writingSlips("Take vitamin A and C. A USB-A adapter. Plan A or B."), []);
  assert.equal(writingSlips("This is a apple.").length, 1);
});
