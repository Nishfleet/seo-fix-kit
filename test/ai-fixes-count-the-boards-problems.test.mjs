import assert from "node:assert/strict";
import test from "node:test";
import { buildBusyReport } from "../e2e/fixtures/busy-report.mjs";
import { aiFixesBlockState, aiFixNeedSentences } from "../shared/ai-page-fixes.js";
import { aiFixNeedsOnBoard } from "../shared/ai-fix-needs.js";

test("the AI-written fixes block counts the same title, description and alt problems the board lists", () => {
  const report = buildBusyReport();
  assert.equal(report.pages, undefined, "the busy report carries page summaries, not page facts");
  assert.deepEqual(aiFixNeedsOnBoard(report), { metaPages: 76, altPages: 0 });
});

test("a page flagged for two title or description problems counts once, and a sitewide problem counts as one page", () => {
  const report = {
    findings: [
      { id: "a", severity: "warning", title: "Missing meta description on /a", pageUrl: "https://x.example/a" },
      { id: "b", severity: "warning", title: "Long title on /a", pageUrl: "https://x.example/a" },
      { id: "c", severity: "warning", title: "Missing meta description on /b", pageUrl: "https://x.example/b" },
      { id: "d", severity: "warning", title: "Images missing alt attributes on /b", pageUrl: "https://x.example/b" },
      { id: "e", severity: "good", title: "Missing meta description on /c", pageUrl: "https://x.example/c" }
    ],
    repairPlan: [{ title: "Duplicate title tags across crawled pages", severity: "warning" }]
  };
  assert.deepEqual(aiFixNeedsOnBoard(report), { metaPages: 2, altPages: 1 });
  report.findings.push({ id: "f", severity: "warning", title: "Duplicate title tags across crawled pages" });
  assert.deepEqual(aiFixNeedsOnBoard(report), { metaPages: 3, altPages: 1 });
});

test("a report whose problem list flags titles but holds no page text asks for a new audit instead of claiming every page is fine", () => {
  const onBoard = { metaPages: 30, altPages: 0 };
  assert.equal(aiFixesBlockState({ onBoard, pagesNeedingMeta: 0, imagesNeedingAlt: 0, configured: true }), "rerun");
  assert.equal(aiFixesBlockState({ onBoard, pagesNeedingMeta: 0, imagesNeedingAlt: 0, configured: false }), "off");
  assert.equal(aiFixesBlockState({ onBoard, pagesNeedingMeta: 12, imagesNeedingAlt: 0, configured: true }), "write");
  assert.equal(
    aiFixesBlockState({ onBoard: { metaPages: 0, altPages: 0 }, pagesNeedingMeta: 5, configured: true }),
    "nothing"
  );
  assert.equal(
    aiFixesBlockState({ onBoard: { metaPages: 0, altPages: 0 }, drafts: [{ id: "d" }], configured: true }),
    "write"
  );
});

test("the AI-written fixes lead names only the kinds of fix that have pages, never a zero count", () => {
  assert.deepEqual(aiFixNeedSentences({ metaPages: 1, altPages: 0 }), ["1 page needs a better title or description."]);
  assert.deepEqual(aiFixNeedSentences({ metaPages: 0, altPages: 3 }), ["3 pages have images with no alt text."]);
  assert.deepEqual(aiFixNeedSentences({ metaPages: 0, altPages: 0 }), []);
});
