import assert from "node:assert/strict";
import test from "node:test";
import { tidySpokenQuestion } from "../src/lib/spoken-question.js";

test("dictated questions are tidied: spaces, a capital letter and a question mark only for questions", () => {
  assert.equal(tidySpokenQuestion("  what should   i fix first "), "What should i fix first?");
  assert.equal(tidySpokenQuestion("how do I fix the duplicate titles?"), "How do I fix the duplicate titles?");
  assert.equal(tidySpokenQuestion("explain the score"), "Explain the score");
  assert.equal(tidySpokenQuestion("whatever comes next"), "Whatever comes next");
  assert.equal(tidySpokenQuestion(""), "");
});
