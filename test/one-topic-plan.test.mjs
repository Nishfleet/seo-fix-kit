import assert from "node:assert/strict";
import test from "node:test";
import { buildGrowthPlaybook, topicCandidates } from "../shared/playbook-files.js";

const page = (url, title, h1 = title) => ({ url, rendered: { finalUrl: url, title, h1s: [h1], wordCount: 600 } });
const row = (query, pageUrl, impressions, position, clicks = 1) => ({ query, pageUrl, impressions, position, clicks });

const report = {
  url: "https://deck.example/",
  scannedAt: "2026-12-24T00:00:00Z",
  pages: [
    page("https://deck.example/", "Deck Co | Composite decking"),
    page("https://deck.example/pricing", "Composite decking prices | Deck Co"),
    page("https://deck.example/blog/composite-decking-maintenance", "How to clean composite decking"),
    page("https://deck.example/blog/garden-ideas", "Garden ideas for summer")
  ],
  keywordRankAudit: {
    rows: [
      row("composite decking prices", "https://deck.example/pricing", 900, 12),
      row("composite decking cost per m2", "https://deck.example/pricing", 400, 24),
      row("how long does composite decking last", "https://deck.example/pricing", 200, 41),
      row("garden ideas", "https://deck.example/blog/garden-ideas", 1200, 3),
      row("deck co", "https://deck.example/", 300, 1)
    ]
  }
};

test("topics are scored on demand, closeness to a sale and how winnable they are", () => {
  const topics = topicCandidates(report);
  assert.equal(topics[0].url, "https://deck.example/pricing");
  assert.equal(topics[0].head, "composite decking");
  assert.equal(topics[0].winnable.length, 2);
  assert.ok(topics.some((topic) => topic.url === "https://deck.example/blog/garden-ideas"));
});

test("the playbook gets a one-topic plan: fix-first searches, pages around it and 15 questions", () => {
  const playbook = buildGrowthPlaybook(report);
  assert.ok(playbook.sections.includes("One-topic plan"));
  const plan = playbook.content.slice(playbook.content.indexOf("# One-topic plan"));
  assert.match(plan, /Your one topic: composite decking/);
  assert.match(plan, /Main page: https:\/\/deck\.example\/pricing/);
  assert.match(plan, /"composite decking prices": position 12\.0, 900 impressions/);
  assert.match(plan, /Existing: https:\/\/deck\.example\/blog\/composite-decking-maintenance/);
  assert.match(plan, /Write: a page that answers "how long does composite decking last"/);
  const section = plan.split("## 15 questions")[1].split("\n## ")[0];
  const questions = section.split("\n").filter((line) => /^\d+\. /.test(line));
  assert.ok(questions.length >= 5 && questions.length <= 15);
  assert.equal(section.includes("garden"), false);
  assert.ok(questions.includes("4. best composite decking"));
});

test("no Search Console rows, no topic plan", () => {
  const playbook = buildGrowthPlaybook({ ...report, keywordRankAudit: null });
  assert.equal(playbook.sections.includes("One-topic plan"), false);
});

test("queries imported without a page are no topic, so the plan never names a blank main page", () => {
  const withoutPages = {
    ...report,
    keywordRankAudit: {
      rows: [...report.keywordRankAudit.rows, row("composite decking boards", "", 5000, 14), row("decking", "", 900, 9)]
    }
  };
  const topics = topicCandidates(withoutPages);
  assert.ok(topics.every((topic) => topic.url));
  assert.equal(topics[0].url, "https://deck.example/pricing");
  const queriesOnly = { ...report, keywordRankAudit: { rows: [row("composite decking boards", "", 5000, 14)] } };
  assert.deepEqual(topicCandidates(queriesOnly), []);
  const playbook = buildGrowthPlaybook(queriesOnly);
  assert.equal(playbook.sections.includes("One-topic plan"), false);
  assert.doesNotMatch(playbook.content, /Main page: \n/);
});
