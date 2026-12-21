import assert from "node:assert/strict";
import { test } from "node:test";
import { chatgptSampleVerdict, chatgptVerdicts, withWinBacks } from "../shared/ai-visibility-depth.js";
import { citationHost, hostMatches, summarizeRun } from "../shared/ai-visibility.js";
import { askEngine, openAiSearchTrace } from "../worker/lib/ai-answer-engines.js";
import { createTestD1 } from "./support/d1.mjs";

const own = (page) => /trailco\.com/.test(page.url);
const options = { ownHost: "trailco.com", hostOf: citationHost, matches: hostMatches };
const sample = (fields) => ({ provider: "openai", prompt: "best trail shoes", citations: [], ...fields });

test("each ChatGPT answer gets the furthest stage the stored data proves", () => {
  assert.equal(chatgptSampleVerdict(sample({ cited: true, via: "app" }), own), "cites");
  assert.equal(
    chatgptSampleVerdict(sample({ via: "app", retrieved: [{ url: "https://trailco.com/shoes" }] }), own),
    "found_not_cited"
  );
  assert.equal(chatgptSampleVerdict(sample({ via: "app", fanOut: ["trail shoes 2026"] }), own), "not_found");
  assert.equal(chatgptSampleVerdict(sample({ via: "app" }), own), "no_search");
  assert.equal(chatgptSampleVerdict(sample({ via: "api", searched: false }), own), "no_search");
  assert.equal(chatgptSampleVerdict(sample({ via: "api", searched: true, sourcesListed: true }), own), "not_found");
  assert.equal(chatgptSampleVerdict(sample({ via: "api", searched: true }), own), "unknown");
  assert.equal(chatgptSampleVerdict(sample({ via: "api" }), own), "unknown");
  assert.equal(chatgptSampleVerdict(sample({ via: "app", error: "HTTP 500" }), own), "unknown");
});

test("verdicts group ChatGPT answers per question with searches, own pages, totals and a next step", () => {
  const verdicts = chatgptVerdicts(
    [
      sample({ prompt: "a", via: "app", fanOut: ["best trail shoes 2026", "trail shoe reviews"] }),
      sample({ prompt: "a", via: "app", fanOut: ["Best trail shoes 2026"] }),
      sample({
        prompt: "b",
        via: "app",
        fanOut: ["x"],
        retrieved: [{ url: "https://www.trailco.com/guide", title: "Trail guide" }]
      }),
      sample({ prompt: "b", via: "app" }),
      sample({ prompt: "c", via: "app" }),
      sample({ prompt: "d", via: "app", cited: true }),
      sample({ prompt: "e", via: "api" }),
      sample({ prompt: "e", provider: "gemini", via: "app", cited: true }),
      sample({ prompt: "f", provider: "perplexity", cited: true })
    ],
    options
  );
  assert.deepEqual(
    verdicts.rows.map((row) => [row.prompt, row.verdict]),
    [
      ["b", "found_not_cited"],
      ["a", "not_found"],
      ["c", "no_search"],
      ["e", "unknown"],
      ["d", "cites"]
    ]
  );
  assert.deepEqual(verdicts.totals, { found_not_cited: 1, not_found: 1, no_search: 1, unknown: 1, cites: 1 });
  const [found, missed, silent] = verdicts.rows;
  assert.deepEqual(found.counts, { found_not_cited: 1, no_search: 1 });
  assert.deepEqual(found.pages, [{ url: "https://www.trailco.com/guide", title: "Trail guide" }]);
  assert.match(found.next, /Trail guide/);
  assert.deepEqual(missed.searches, ["best trail shoes 2026", "trail shoe reviews"]);
  assert.match(missed.next, /“best trail shoes 2026”/);
  assert.match(silent.next, /training data/);
  assert.deepEqual(missed.via, ["app"]);
  assert.equal(chatgptVerdicts([sample({ provider: "gemini" })], options), null);
});

test("a drafted ChatGPT win-back is linked from the found-but-not-cited verdict", () => {
  const verdicts = chatgptVerdicts(
    [sample({ prompt: "b", via: "app", retrieved: [{ url: "https://trailco.com/x" }] })],
    options
  );
  const linked = withWinBacks(verdicts, [
    { source: "openai", prompt: "b", draft: { heading: "h" } },
    { source: "gemini", prompt: "c", draft: { heading: "h" } }
  ]);
  assert.equal(linked.rows[0].winBack, true);
  assert.match(linked.rows[0].next, /win-back draft/);
  assert.equal(withWinBacks(verdicts, [{ source: "gemini", prompt: "b", draft: {} }]).rows[0].winBack, undefined);
  assert.equal(withWinBacks(null, []), null);
});

test("summarizeRun adds chatgptVerdicts from every ChatGPT sample", () => {
  const summary = summarizeRun(
    [sample({ via: "app", fanOut: ["q"], mentioned: false, cited: false }), sample({ via: "app", error: "HTTP 500" })],
    { brand: { name: "Trailco", host: "trailco.com" }, competitors: [] }
  );
  assert.equal(summary.chatgptVerdicts.rows[0].verdict, "not_found");
  assert.equal(summary.chatgptVerdicts.rows[0].answers, 1);
});

test("the ChatGPT API answer reports its web searches and the pages they returned", async () => {
  let sent;
  const answer = await askEngine(
    { AI_VISIBILITY_OPENAI_API_KEY: "k", WAITLIST_DB: createTestD1() },
    { key: "openai", model: "gpt-5-mini" },
    "best trail shoes?",
    async (_url, init) => {
      sent = JSON.parse(init.body);
      return Response.json({
        model: "gpt-5-mini",
        output: [
          {
            type: "web_search_call",
            action: {
              type: "search",
              query: "best trail shoes 2026",
              sources: [
                { type: "url", url: "https://trailco.com/shoes" },
                { type: "url", url: "https://rival.com/best" }
              ]
            }
          },
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "Rival",
                annotations: [{ type: "url_citation", url: "https://rival.com/best", title: "Best" }]
              }
            ]
          }
        ]
      });
    }
  );
  assert.deepEqual(sent.include, ["web_search_call.action.sources"]);
  assert.equal(answer.searched, true);
  assert.deepEqual(answer.searches, ["best trail shoes 2026"]);
  assert.equal(answer.sourcesListed, true);
  assert.deepEqual(
    answer.retrieved.map((page) => page.url),
    ["https://trailco.com/shoes"]
  );
  assert.equal(chatgptSampleVerdict({ ...answer, via: "api" }, own), "found_not_cited");
  assert.deepEqual(openAiSearchTrace({ output: [{ type: "message", content: [] }] }), { searched: false });
});
