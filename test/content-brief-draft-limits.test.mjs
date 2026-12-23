import assert from "node:assert/strict";
import test from "node:test";
import { scoreBriefDraft } from "../worker/routes/content-score.js";

test("content brief drafts are capped before scoring", () => {
  const huge = `<p>${"word ".repeat(200_000)}</p>`;
  const brief = { benchmark: { terms: [], sections: [], words: { median: 1000 } } };
  assert.doesNotThrow(() => scoreBriefDraft(brief, { html: huge }));
});
