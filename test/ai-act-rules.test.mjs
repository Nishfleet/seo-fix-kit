import assert from "node:assert/strict";
import test from "node:test";
import { aiActFacts, aiActFindings } from "../shared/ai-act-rules.js";

const page = (url, html, body) => ({ url, finalUrl: url, static: { hygiene: { aiAct: aiActFacts(html, body) } } });
const titles = (findings) => findings.map((finding) => finding.title);

test("AI chat widgets without AI wording get an Art. 50(1) notice", () => {
  const widget = '<script src="https://www.chatbase.co/embed.min.js"></script>';
  const [finding] = aiActFindings({ pages: [page("https://x.example/", widget, "Welcome to Acme. Chat with us.")] });
  assert.equal(finding.title, "The AI chat widget may not say it's AI");
  assert.match(finding.evidence, /^Chatbase on \/\./);
  assert.equal(finding.confidence, "needs-review");
  assert.deepEqual(aiActFindings({ pages: [page("https://x.example/", widget, "Ask our AI assistant anything")] }), []);
});

test("plain support chat is only flagged when the page hints at an AI agent", () => {
  const intercom = '<script src="https://widget.intercom.io/widget/abc"></script>';
  assert.deepEqual(aiActFindings({ pages: [page("https://x.example/", intercom, "Talk to sales")] }), []);
  const fin = aiActFindings({
    pages: [page("https://x.example/", `${intercom}<div>Fin AI Agent</div>`, "Talk to sales")]
  });
  assert.deepEqual(titles(fin), ["The AI chat widget may not say it's AI"]);
  const hinted = page("https://x.example/", intercom, "Lyro answers in seconds");
  assert.deepEqual(hinted.static.hygiene.aiAct.aiChat, ["Intercom"]);
});

test("AI-marked news articles without a visible label get an Art. 50(4) notice", () => {
  const article = (author, extra = "") =>
    `<script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "H", author: { "@type": "Person", name: author }, ...extra })}</script>`;
  const [finding] = aiActFindings({ pages: [page("https://news.example/a", article("AI Newsroom"), "Story text")] });
  assert.equal(finding.title, "AI-written articles have no visible AI label");
  assert.match(finding.evidence, /\/a \(author “AI Newsroom”\)/);
  const labelled = page(
    "https://news.example/a",
    article("AI Newsroom"),
    "This article was generated with AI and checked by our editors."
  );
  const human = page("https://news.example/b", article("Jane Doe"), "Story text");
  const generator = page(
    "https://news.example/c",
    `<meta name="generator" content="Koala Writer"><meta property="og:type" content="article">`,
    "Story text"
  );
  assert.deepEqual(titles(aiActFindings({ pages: [labelled, human] })), []);
  assert.match(aiActFindings({ pages: [generator] })[0].evidence, /generator “Koala Writer”/);
});
