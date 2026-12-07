import assert from "node:assert/strict";
import test from "node:test";

test("forum threads AI answers cite are listed with questions, engines and whether the brand was named", async () => {
  const { forumThreads, forumReplyPrompt, parseForumReply } = await import("../shared/ai-visibility-depth.js");
  const hostOf = (citation) => new URL(citation.url).hostname.replace(/^www\./, "");
  const thread = "https://www.reddit.com/r/woodworking/comments/abc123/best_pull_saw/";
  const samples = [
    {
      prompt: "best pull saw",
      provider: "openai",
      mentioned: false,
      citations: [{ url: thread, title: "Best pull saw?" }]
    },
    { prompt: "pull saw for beginners", provider: "perplexity", mentioned: false, citations: [{ url: thread }] },
    {
      prompt: "best pull saw",
      provider: "claude",
      mentioned: true,
      citations: [
        { url: "https://www.quora.com/What-is-the-best-Japanese-saw" },
        { url: "https://www.reddit.com/r/woodworking/" },
        { url: "https://www.quora.com/profile/Someone" }
      ]
    }
  ];
  const threads = forumThreads(samples, hostOf);
  assert.deepEqual(
    threads.map((row) => [row.forum, row.count, row.brandNamed]),
    [
      ["Reddit", 2, 0],
      ["Quora", 1, 1]
    ]
  );
  assert.deepEqual(threads[0].prompts, ["best pull saw", "pull saw for beginners"]);
  assert.deepEqual(threads[0].engines, ["openai", "perplexity"]);

  const { system, user } = forumReplyPrompt({
    brand: { name: "Acme Saws", host: "acme.example" },
    facts: "Acme sells Japanese pull saws.",
    thread: threads[0]
  });
  assert.match(system, /works for the brand/);
  assert.match(user, /pull saw for beginners/);
  assert.deepEqual(
    parseForumReply('ok {"reply":"I work at Acme. A ryoba is a good first saw.","checks":["Read rule 3"]}'),
    {
      reply: "I work at Acme. A ryoba is a good first saw.",
      checks: ["Read rule 3"]
    }
  );
  assert.equal(parseForumReply("no json"), null);
});
