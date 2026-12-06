import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { AI_FIX_LIMITS, descriptionPixels, titlePixels } from "../shared/ai-page-fixes.js";
import { briefOutline, briefTitle, buildBriefPlan, internalLinkSources } from "../shared/content-brief.js";
import { extractContentFacts } from "../shared/content-score.js";

const page = (url, headings) =>
  extractContentFacts(
    `<title>${url}</title><main>${headings.map(([level, text]) => `<h${level}>${text}</h${level}>`).join("")}<p>${"crm words ".repeat(80)}</p></main>`,
    url
  );

test("the outline keeps H2s that several ranking pages share, in their usual order, with H3s and asked questions", () => {
  const rivals = [
    page("https://a.com", [
      [2, "What is a CRM"],
      [3, "CRM vs spreadsheet"],
      [2, "Pricing"],
      [2, "Related posts"]
    ]),
    page("https://b.com", [
      [2, "What is a CRM?"],
      [2, "Features"],
      [3, "Pipelines"],
      [2, "Pricing"]
    ]),
    page("https://c.com", [
      [2, "Features"],
      [3, "Pipelines"],
      [2, "Pricing"],
      [2, "Verdict"]
    ])
  ];
  const outline = briefOutline(rivals, ["How much does a CRM cost?", "Pipelines"]);
  assert.deepEqual(
    outline.map((entry) => [entry.h2, entry.competitors, entry.h3]),
    [
      ["What is a CRM", 2, ["CRM vs spreadsheet"]],
      ["Features", 2, ["Pipelines"]],
      ["Pricing", 3, []],
      ["Questions people ask", 0, ["How much does a CRM cost?"]]
    ]
  );
});

test("property: suggested titles and descriptions always fit Google's width", () => {
  const word = fc.constantFrom("crm", "pricing", "enterprise", "implementation", "comparison", "for", "startups");
  fc.assert(
    fc.property(
      fc.array(word, { minLength: 1, maxLength: 12 }).map((words) => words.join(" ")),
      fc.array(
        fc.array(word, { minLength: 1, maxLength: 8 }).map((words) => words.join(" ")),
        { maxLength: 5 }
      ),
      (keyword, sections) => {
        const { title, metaDescription } = briefTitle(
          keyword,
          sections.map((h2) => ({ h2, competitors: 2, h3: [] }))
        );
        assert.ok(title && titlePixels(title) <= AI_FIX_LIMITS.titlePx);
        assert.ok(metaDescription && descriptionPixels(metaDescription) <= AI_FIX_LIMITS.descriptionPx);
      }
    )
  );
});

test("internal links come from the site's own indexable pages that share the keyword's words", () => {
  const pages = [
    { url: "https://site.com/", title: "Home", inlinks: 90 },
    { url: "https://site.com/crm-pricing", title: "CRM pricing", inlinks: 3 },
    { url: "https://site.com/blog/startup-crm", title: "Picking a CRM as a startup", inlinks: 8 },
    { url: "https://site.com/crm-old", title: "CRM for startups (old)", indexable: false },
    { url: "https://site.com/draft", title: "Best CRM for startups" }
  ];
  assert.deepEqual(
    internalLinkSources(pages, "best crm for startups", { exclude: "https://site.com/draft" }).map((row) => [
      row.url,
      row.sharedWords
    ]),
    [
      ["https://site.com/blog/startup-crm", 1],
      ["https://site.com/crm-pricing", 1]
    ]
  );
});

test("a brief plan carries volumes, secondary keywords, length, questions and internal links", () => {
  const rivals = [page("https://a.com", [[2, "Pricing"]]), page("https://b.com", [[2, "Pricing"]])];
  const plan = buildBriefPlan({
    keyword: "CRM for startups",
    benchmark: { wordCount: 1400, terms: [] },
    rivals,
    questions: ["Is a CRM worth it?"],
    metrics: {
      keywords: [
        { keyword: "crm for startups", monthly: 900, cpc: 14, difficulty: 38, intent: "commercial" },
        { keyword: "startup crm", monthly: 300, cpc: 9, difficulty: 30 },
        { keyword: "crm pipeline", monthly: 0, cpc: null, difficulty: null }
      ]
    },
    pages: [{ url: "https://site.com/crm-guide", title: "CRM guide" }]
  });
  assert.deepEqual(plan.target, {
    keyword: "CRM for startups",
    monthly: 900,
    cpc: 14,
    difficulty: 38,
    intent: "commercial"
  });
  assert.deepEqual(
    plan.secondary.map((row) => row.keyword),
    ["startup crm"]
  );
  assert.equal(plan.targetWords, 1400);
  assert.deepEqual(plan.questions, ["Is a CRM worth it?"]);
  assert.match(plan.title, /^CRM for startups: pricing/);
  assert.deepEqual(
    plan.internalLinks.map((row) => row.url),
    ["https://site.com/crm-guide"]
  );
  assert.equal(buildBriefPlan({ keyword: "x", benchmark: null }).target.monthly, null);
});
