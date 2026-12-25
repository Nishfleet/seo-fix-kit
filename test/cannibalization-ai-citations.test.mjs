import assert from "node:assert/strict";
import test from "node:test";
import {
  aiCitationIndex,
  buildSearchOpportunities,
  searchOpportunityBriefLines,
  searchOpportunityRepairs
} from "../shared/search-opportunities.js";

const HOST = "example.com";
const A = "https://example.com/pricing";
const B = "https://example.com/blog/pricing-guide";
const C = "https://example.com/plans";
const row = (query, page, impressions, clicks, position) => ({
  keys: [query, page],
  impressions,
  clicks,
  position
});
const split = [row("seo tool pricing", A, 600, 6, 7), row("seo tool pricing", B, 500, 4, 8)];

test("aiCitationIndex joins Google AI pages, AI answer citations and Bing citations by page, on this host only", () => {
  const index = aiCitationIndex(
    {
      aiPages: [{ keys: [`${B}/`], impressions: 40 }],
      citedUrls: [B, `https://www.example.com/blog/pricing-guide`, "https://other.com/blog/pricing-guide"],
      bingPages: [
        { key: B, citations: 3 },
        { key: "not a url", citations: 9 }
      ]
    },
    HOST
  );
  assert.equal(index.size, 1);
  assert.deepEqual([...index.values()][0], { googleAiImpressions: 40, answerCitations: 2, bingCitations: 3 });
});

test("without AI data, split searches and their fix stay as before", () => {
  const report = buildSearchOpportunities({ host: HOST, queries: split });
  assert.equal(report.cannibalization.length, 1);
  assert.equal(report.cannibalization[0].keep, undefined);
  const item = searchOpportunityRepairs(report).find((entry) => entry.issueId === "search-console-cannibalization");
  assert.ok(item.fix.startsWith("Pick one page per search."));
  assert.doesNotMatch(item.fix, /AI answers/);
});

test("the page AI answers cite is the one to keep, even with fewer clicks, and the fix says merge into it", () => {
  const report = buildSearchOpportunities({ host: HOST, queries: split, aiCitedUrls: [B, B] });
  const [group] = report.cannibalization;
  assert.equal(group.keep, B);
  assert.equal(group.aiAdvice, "merge-into-cited");
  assert.deepEqual(group.pages.find((page) => page.url === B).ai, {
    googleAiImpressions: 0,
    answerCitations: 2,
    bingCitations: 0
  });
  assert.equal(group.pages.find((page) => page.url === A).ai, undefined);
  const item = searchOpportunityRepairs(report).find((entry) => entry.issueId === "search-console-cannibalization");
  assert.match(item.fix, /For "seo tool pricing", keep \/blog\/pricing-guide: AI answers already cite it/);
  const brief = searchOpportunityBriefLines(report).join("\n");
  assert.match(brief, /pricing-guide \([0-9.]+%; 2 AI answer citations\)/);
  assert.match(brief, /Keep https:\/\/example\.com\/blog\/pricing-guide; AI answers cite it/);
});

test("when AI cites several of the pages, the advice is to retitle them apart, keeping the most cited", () => {
  const report = buildSearchOpportunities({
    host: HOST,
    queries: [...split, row("seo tool pricing", C, 300, 1, 9)],
    aiPages: [{ keys: [A], impressions: 900 }],
    bingAiPages: [{ key: C, citations: 1 }]
  });
  const [group] = report.cannibalization;
  assert.equal(group.pages.length, 3);
  assert.equal(group.aiAdvice, "retitle");
  assert.equal(group.keep, C, "citations in answers outrank AI Overview impressions");
  const item = searchOpportunityRepairs(report).find((entry) => entry.issueId === "search-console-cannibalization");
  assert.match(item.fix, /AI answers cite more than one of the pages, so retitle each to a different search/);
  assert.match(searchOpportunityBriefLines(report).join("\n"), /AI cites several, so retitle rather than merge/);
});

test("Google AI Overview impressions alone also pick the page to keep", () => {
  const report = buildSearchOpportunities({ host: HOST, queries: split, aiPages: [{ keys: [A], impressions: 50 }] });
  assert.equal(report.cannibalization[0].keep, A);
  assert.equal(report.cannibalization[0].aiAdvice, "merge-into-cited");
});
