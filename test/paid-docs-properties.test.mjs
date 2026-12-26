import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { buildRepairBrief } from "../shared/audit/repair-brief.js";
import { buildRepairImplementationPack } from "../shared/repair-implementation-pack.js";
import { defaultProposedChangeForItem } from "../shared/repair-queue.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";

const tagName = fc.constantFrom("title", "head", "img", "meta", "table", "script", "div", "label");
const word = fc.constantFrom("page", "見出し", "العربية", "हिन्दी", "ภาษาไทย", "🚀", '"q"', "it's", "a|b", "**b**");
const line = fc.tuple(word, tagName, word).map(([a, tag, b]) => `${a} <${tag} data-x="${b}"> ${a}</${tag}>`);
const code = fc
  .array(fc.tuple(fc.constantFrom("", "  ", "    "), line), { minLength: 1, maxLength: 5 })
  .map((rows) => rows.map(([indent, text]) => indent + text).join("\n"));

const action = (proposed) => ({
  id: "a1",
  report_id: "r1",
  issue_id: "i1",
  approval_state: "approved",
  proposed_change: proposed
});

const unfenced = (markdown) => markdown.replace(/^\s*(`{3,})[\s\S]*?^\s*\1\s*$/gm, "").replace(/`[^`\n]*`/g, "");

test("the implementation pack gives the approved code exactly as approved, tags and indentation included", () => {
  fc.assert(
    fc.property(code, (proposed) => {
      const { markdown } = buildRepairImplementationPack({ action: action(proposed) });
      assert.ok(markdown.includes(`\`\`\`\n${proposed}\n\`\`\``), markdown);
    })
  );
});

test("a tag named in an implementation pack summary line is shown, not rendered or dropped", () => {
  fc.assert(
    fc.property(tagName, (tag) => {
      const { markdown } = buildRepairImplementationPack({
        item: { title: `Add it to the <${tag}>` },
        action: action("change")
      });
      assert.ok(markdown.includes(`- Issue: Add it to the \\<${tag}>`), markdown);
    })
  );
});

test("the repair brief never leaves a raw tag in running text, where a Markdown viewer would hide it", () => {
  fc.assert(
    fc.property(tagName, word, (tag, text) => {
      const sentence = `${text} needs a <${tag}> here`;
      const brief = buildRepairBrief({
        url: "https://example.com/",
        score: 50,
        summary: { pagesScanned: 1, critical: 1, warnings: 0, notices: 0 },
        pages: [],
        findings: [{ severity: "good", title: sentence, evidence: sentence }],
        repairPlan: [
          {
            title: sentence,
            proof: sentence,
            fix: sentence,
            acceptance: sentence,
            severity: "critical",
            snippet: `<${tag}>`
          }
        ]
      });
      assert.doesNotMatch(unfenced(brief), /(?<!\\)<[a-z]/i);
      assert.ok(brief.includes(`   <${tag}>`), brief);
    })
  );
});

test("a drafted change keeps multi-line code on its own lines", () => {
  fc.assert(
    fc.property(code, (snippet) => {
      assert.ok(defaultProposedChangeForItem({ fix: "Add this", snippet }).includes(`Snippet:\n${snippet}`));
    })
  );
});

test("in a right-to-left report the English-only sections take their direction from their own text", () => {
  const report = { url: "https://example.com/", searchPerformance: { status: "ready", totals: {} } };
  const html = (language) => buildWhiteLabelReportHtml({ report, share: { locale: { language } } });
  assert.match(html("ar"), /<h2 dir="auto">0 clicks from Google<\/h2>/);
  assert.match(html("en"), /<h2>0 clicks from Google<\/h2>/);
});

test("long names with no spaces wrap inside the printed page", async (t) => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip("no Chromium");
  try {
    const page = await browser.newPage({ viewport: { width: 746, height: 1000 } });
    await page.emulateMedia({ media: "print" });
    const long = "a".repeat(160);
    const url = `https://example.com/${long}`;
    await page.setContent(
      buildWhiteLabelReportHtml({
        report: { url, repairPlan: [{ title: url }], findings: [{ severity: "warning", title: url }] },
        branding: { footerText: long },
        share: { clientName: long },
        clientSummary: { headline: long }
      })
    );
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 746);
  } finally {
    await browser.close();
  }
});
