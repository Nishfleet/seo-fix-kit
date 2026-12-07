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

test("one forum thread or page cited under different URL forms is one row", async () => {
  const { forumThreads, platformSources, citationKey } = await import("../shared/ai-visibility-depth.js");
  const hostOf = (citation) => new URL(citation.url).hostname.replace(/^www\./, "");
  const forms = [
    "https://www.reddit.com/r/Woodworking/comments/abc123/best_pull_saw/?utm_source=openai",
    "https://old.reddit.com/r/woodworking/comments/abc123/best_pull_saw",
    "https://reddit.com/r/woodworking/comments/abc123/best_pull_saw/comment/xyz789/",
    "https://www.reddit.com/r/woodworking/comments/abc123/"
  ];
  const samples = forms.map((url, index) => ({
    prompt: `q${index}`,
    provider: ["openai", "claude", "perplexity", "gemini"][index],
    mentioned: index === 1,
    citations: [{ url }]
  }));
  const threads = forumThreads(samples, hostOf);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].count, 4);
  assert.equal(threads[0].brandNamed, 1);
  assert.doesNotMatch(threads[0].url, /utm_source/);
  const [reddit] = platformSources(samples, hostOf);
  assert.equal(reddit.urls.length, 1);
  assert.equal(
    citationKey("https://www.example.com/best-saws/?utm_medium=x&page=2"),
    citationKey("https://example.com/best-saws?page=2")
  );
  assert.notEqual(citationKey("https://example.com/a?page=2"), citationKey("https://example.com/a?page=3"));
});

test("a Quora question and a Reddit thread group across their answer, share and short links", async () => {
  const { forumThreads } = await import("../shared/ai-visibility-depth.js");
  const hostOf = (citation) => new URL(citation.url).hostname.replace(/^www\./, "");
  const forms = [
    "https://www.quora.com/What-is-the-best-pull-saw",
    "https://www.quora.com/What-is-the-best-pull-saw/answer/Jane-Doe",
    "https://www.quora.com/What-is-the-best-pull-saw/answers/123456",
    "https://www.quora.com/What-is-the-best-pull-saw?share=1",
    "https://www.reddit.com/r/woodworking/comments/abc123/best_pull_saw/",
    "https://www.reddit.com/comments/abc123",
    "https://redd.it/abc123"
  ];
  const samples = forms.map((url, index) => ({
    prompt: `q${index}`,
    provider: "openai",
    mentioned: index === 1,
    citations: [{ url }]
  }));
  const threads = forumThreads(samples, hostOf);
  const quora = threads.find((thread) => thread.forum === "Quora");
  assert.equal(quora.count, 4);
  assert.equal(quora.brandNamed, 1);
  assert.equal(quora.url, "https://www.quora.com/What-is-the-best-pull-saw");
  const reddit = threads.filter((thread) => thread.forum === "Reddit");
  assert.equal(reddit.length, 1);
  assert.equal(reddit[0].count, 3);
  assert.match(reddit[0].url, /\/r\/woodworking\//);
});

test("a real thread title replaces a domain-only one, and the reply prompt carries the URL", async () => {
  const { forumThreads, forumReplyPrompt } = await import("../shared/ai-visibility-depth.js");
  const hostOf = (citation) => new URL(citation.url).hostname.replace(/^www\./, "");
  const url = "https://www.reddit.com/r/woodworking/comments/abc123/best_pull_saw/";
  const samples = [
    { prompt: "a", provider: "gemini", citations: [{ url, title: "reddit.com" }] },
    { prompt: "b", provider: "openai", citations: [{ url, title: "Best pull saw for beginners?" }] }
  ];
  const [thread] = forumThreads(samples, hostOf);
  assert.equal(thread.title, "Best pull saw for beginners?");
  const prompt = JSON.stringify(forumReplyPrompt({ brand: "Acme", facts: [], thread: { ...thread, title: "" } }));
  assert.match(prompt, /comments\/abc123/);
});
