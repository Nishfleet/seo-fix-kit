import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import {
  CHANNEL_IDS,
  DEFAULT_CHANNELS,
  KEYWORD_COOLDOWN_DAYS,
  MAX_PAIR_SIMILARITY,
  WEEKLY_STACK_LIMIT,
  composeUrl,
  draftWarnings,
  duplicatePairs,
  livePostVerdict,
  postStackTeaser,
  postUrlFits,
  seenInGoogle,
  similarity,
  stackGuard,
  targetFor,
  trackedLink
} from "../shared/post-stack.js";
import { teaseReport } from "../shared/report-teaser.js";
import { app } from "../worker/index.js";
import { checkPostedLinks } from "../worker/lib/post-stack.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;

test("similarity is symmetric, bounded, and 1 for identical text", () => {
  const words = fc.array(fc.constantFrom("seo", "audit", "shopify", "fix", "page", "speed", "links", "the"), {
    minLength: 0,
    maxLength: 30
  });
  fc.assert(
    fc.property(words, words, (a, b) => {
      const left = a.join(" ");
      const right = b.join(" ");
      const score = similarity(left, right);
      assert.ok(score >= 0 && score <= 1);
      assert.equal(score, similarity(right, left));
      if (a.length >= 3) assert.equal(similarity(left, left), 1);
    })
  );
  assert.ok(
    duplicatePairs([
      { channel: "linkedin", body: "one two three four five six" },
      { channel: "x", body: "one two three four five six" }
    ]).length === 1
  );
  assert.ok(MAX_PAIR_SIMILARITY < 1);
});

test("the guard allows one stack per keyword per cooldown and a weekly cap per site", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({ keyword: fc.constantFrom("a b", "c d", "e f", "g h"), ageDays: fc.integer({ min: 0, max: 60 }) }),
        {
          maxLength: 12
        }
      ),
      fc.constantFrom("a b", "c d", "x y"),
      (rows, keyword) => {
        const now = Date.parse("2026-12-05T12:00:00Z");
        const stacks = rows.map((row) => ({
          keyword: row.keyword,
          createdAt: new Date(now - row.ageDays * DAY).toISOString()
        }));
        const verdict = stackGuard(stacks, keyword, now);
        const recentSame = rows.some((row) => row.keyword === keyword && row.ageDays < KEYWORD_COOLDOWN_DAYS);
        const week = rows.filter((row) => row.ageDays < 7).length;
        assert.equal(verdict.ok, !recentSame && week < WEEKLY_STACK_LIMIT);
        if (!verdict.ok) assert.ok(Date.parse(verdict.retryAt) > now);
      }
    )
  );
  assert.equal(stackGuard([], " ").code, "BAD_KEYWORD");
});

test("post URLs must be https on the channel's own site, and links carry UTM tags for that channel", () => {
  assert.ok(postUrlFits("linkedin", "https://www.linkedin.com/posts/acme_1"));
  assert.ok(postUrlFits("github_gist", "https://gist.github.com/acme/abc"));
  assert.ok(!postUrlFits("github_gist", "https://github.com/acme/abc"));
  assert.ok(!postUrlFits("reddit", "https://evilreddit.com/r/x"));
  assert.ok(!postUrlFits("reddit", "http://www.reddit.com/r/x"));
  assert.ok(!postUrlFits("nope", "https://x.com/a"));
  fc.assert(
    fc.property(fc.constantFrom(...CHANNEL_IDS), fc.webPath(), (channel, path) => {
      const link = new URL(trackedLink(`https://acme.dev${path}#frag`, channel));
      assert.equal(link.hostname, "acme.dev");
      assert.equal(link.searchParams.get("utm_source"), channel);
      assert.equal(link.hash, "");
      assert.ok(
        composeUrl(channel, { body: "hi", title: "t", url: link.href, subreddit: "r/acme" }).startsWith("https://")
      );
    })
  );
  assert.match(composeUrl("reddit", { body: "b", title: "t", subreddit: "../evil" }), /reddit\.com\/submit$/);
});

test("draft checks catch missing links, keyword stuffing, hashtag walls, Instagram links and Reddit without disclosure", () => {
  const link = "https://acme.dev/a?utm_source=linkedin";
  assert.deepEqual(draftWarnings("linkedin", { body: `Useful tip. ${link}` }, { keyword: "seo audit", link }), []);
  assert.equal(draftWarnings("linkedin", { body: "No link" }, { link }).length, 1);
  assert.ok(
    draftWarnings("x", { body: "seo audit ".repeat(4) + link }, { keyword: "seo audit", link }).some((w) =>
      /appears/.test(w)
    )
  );
  assert.ok(draftWarnings("instagram", { body: "see https://acme.dev" }, {}).some((w) => /bio/.test(w)));
  assert.ok(draftWarnings("reddit", { body: "tip" }, { brand: "Acme" }).some((w) => /Acme/.test(w)));
  assert.ok(draftWarnings("x", { body: "a".repeat(300) }, {}).some((w) => /280/.test(w)));
});

test("live checks read the link, noindex, removals and login walls", () => {
  const page = (html, status = 200) => ({ ok: status < 400, status, url: "https://www.reddit.com/r/a/1", html });
  assert.deepEqual(livePostVerdict(page(`<a href="https://acme.dev/x">x</a>`), "acme.dev", "reddit"), {
    status: "live",
    linked: true
  });
  assert.equal(livePostVerdict(page(`<p>nothing</p>`), "acme.dev", "reddit").status, "no-link");
  assert.equal(
    livePostVerdict(page(`<meta name="robots" content="noindex"><a href="https://acme.dev/">x</a>`), "acme.dev").status,
    "noindex"
  );
  assert.equal(livePostVerdict(page("", 404), "acme.dev").status, "gone");
  assert.equal(livePostVerdict(page("", 999), "acme.dev").status, "unverifiable");
  assert.equal(livePostVerdict(page(`<p>Sign in to see more</p>`), "acme.dev", "linkedin").status, "unverifiable");
  assert.equal(livePostVerdict(page(`<p>caption</p>`), "acme.dev", "instagram").status, "live");
  assert.equal(livePostVerdict(null, "acme.dev").status, "unverifiable");
});

test("posts are found in saved Google results whatever the www, m. or trailing slash", () => {
  const hits = seenInGoogle(
    [
      { channel: "reddit", postUrl: "https://www.reddit.com/r/acme/comments/1/x/" },
      { channel: "linkedin", postUrl: "https://www.linkedin.com/posts/a" }
    ],
    [
      { keyword: "k", checkedAt: "2026-12-01", results: [[7, "https://old.reddit.com/r/acme/comments/1/x"]] },
      { keyword: "k", checkedAt: "2026-12-03", results: [[4, "https://reddit.com/r/acme/comments/1/x"]] }
    ]
  );
  assert.deepEqual(hits.get("reddit"), { keyword: "k", position: 4, checkedAt: "2026-12-03" });
  assert.equal(hits.has("linkedin"), false);
});

const REPORT = {
  id: "rep-post-stack-1",
  url: "https://www.acme.dev/",
  origin: "https://www.acme.dev",
  score: 70,
  summary: {},
  findings: [],
  pages: [
    { url: "https://www.acme.dev/", title: "Acme" },
    {
      url: "https://www.acme.dev/shopify-seo-audit",
      title: "Shopify SEO audit guide",
      bodyText: "How to audit a Shopify store."
    }
  ],
  rankTracking: {
    status: "ready",
    summary: { tracked: 3, top3: 1, top10: 2 },
    keywords: [
      { keyword: "Shopify SEO audit", position: 8, url: "https://www.acme.dev/shopify-seo-audit" },
      { keyword: "acme", position: 1, url: "https://www.acme.dev/" },
      { keyword: "seo checklist", position: 0, url: "" }
    ]
  }
};

test("the target page is the ranking page, else the best title match, never another site", () => {
  assert.equal(targetFor(REPORT, "shopify seo audit"), "https://www.acme.dev/shopify-seo-audit");
  assert.equal(targetFor(REPORT, "pricing plans", "https://evil.com/"), "https://www.acme.dev/");
  assert.equal(targetFor(REPORT, "shopify guide"), "https://www.acme.dev/shopify-seo-audit");
  assert.deepEqual(postStackTeaser(REPORT), { status: "locked", keywords: 2, nearPageOne: 1 });
  assert.deepEqual(teaseReport(REPORT).postStacks, { status: "locked", keywords: 2, nearPageOne: 1 });
});

async function call(env, path, { method = "GET", body, session } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.7" };
  if (session) headers.cookie = `sfk_beta_session=${session}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return app.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
}

function seed(db) {
  const stamp = new Date().toISOString();
  db.insert("audit_reports", {
    id: REPORT.id,
    url: REPORT.url,
    origin: REPORT.origin,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "seeded",
    target_host: "www.acme.dev",
    expires_at: new Date(Date.now() + 30 * DAY).toISOString()
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: stamp,
    expires_at: new Date(Date.now() + DAY).toISOString(),
    last_seen_at: stamp,
    access_mode: "founder-override"
  });
  return token;
}

test("a paying owner drafts a stack, records posts, checks them live, and can't repeat the keyword", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "test-key" };
  const session = seed(db);
  const prompts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.anthropic.com/v1/messages");
    const prompt = JSON.parse(init.body).messages[0].content;
    prompts.push(prompt);
    const posts = DEFAULT_CHANNELS.map((channel, index) => {
      const link = prompt.match(new RegExp(`- ${channel} .*?Include this link once: (\\S+)`))?.[1] || "";
      return {
        channel,
        title: `Post ${index}`,
        body:
          channel === "reddit"
            ? `I work on Acme. Unique angle ${index} about stores and crawl budgets ${link}`
            : `Unique angle ${index} number ${index * 7} with its own words ${channel} ${link}`
      };
    });
    return Response.json({ content: [{ type: "text", text: JSON.stringify({ posts }) }] });
  };
  try {
    const created = await call(env, `/api/reports/${REPORT.id}/post-stacks`, {
      method: "POST",
      session,
      body: { keyword: "Shopify SEO audit", subreddit: "r/acme" }
    });
    assert.equal(created.status, 200, await created.clone().text());
    const { stack } = await created.json();
    assert.equal(stack.targetUrl, "https://www.acme.dev/shopify-seo-audit");
    assert.deepEqual(
      stack.posts.map((post) => post.channel),
      DEFAULT_CHANNELS
    );
    assert.match(prompts[0], /utm_source=linkedin/);
    assert.ok(stack.posts.every((post) => post.status === "draft" && post.next === "post"));
    assert.match(
      stack.posts.find((post) => post.channel === "reddit").composeUrl,
      /reddit\.com\/r\/acme\/submit\?title=/
    );
    assert.deepEqual(stack.posts.find((post) => post.channel === "linkedin").warnings, []);

    const again = await call(env, `/api/reports/${REPORT.id}/post-stacks`, {
      method: "POST",
      session,
      body: { keyword: "shopify seo audit" }
    });
    assert.equal(again.status, 429);
    assert.equal((await again.json()).code, "KEYWORD_COOLDOWN");
    assert.equal(prompts.length, 1, "a refused stack makes no AI call");

    const bad = await call(env, `/api/reports/${REPORT.id}/post-stacks/${stack.id}`, {
      method: "PUT",
      session,
      body: { channel: "reddit", postUrl: "https://evil.com/r/acme" }
    });
    assert.equal(bad.status, 400);
    const posted = await call(env, `/api/reports/${REPORT.id}/post-stacks/${stack.id}`, {
      method: "PUT",
      session,
      body: { channel: "reddit", postUrl: "https://www.reddit.com/r/acme/comments/1/x" }
    });
    assert.equal(posted.status, 200);
    const reddit = (await posted.json()).stack.posts.find((post) => post.channel === "reddit");
    assert.equal(reddit.status, "posted");
    assert.equal(reddit.next, "wait");

    const checks = await checkPostedLinks(env, OWNER, REPORT, {
      fetcher: async (url) =>
        String(url).endsWith("robots.txt")
          ? new Response("", { status: 404 })
          : new Response(`<a href="https://www.acme.dev/shopify-seo-audit?utm_source=reddit">guide</a>`, {
              headers: { "content-type": "text/html" }
            }),
      privateAddressResolver: async () => false
    });
    assert.deepEqual(
      checks.map((row) => [row.channel, row.status]),
      [["reddit", "live"]]
    );

    db.insert("serp_snapshots", {
      owner_email: OWNER,
      site_domain: "acme.dev",
      keyword: "shopify seo audit",
      market: "us",
      checked_at: new Date().toISOString(),
      position: 8,
      url: "",
      results_json: JSON.stringify([[5, "https://reddit.com/r/acme/comments/1/x/"]])
    });
    const list = await (await call(env, `/api/reports/${REPORT.id}/post-stacks`, { session })).json();
    assert.equal(list.postStacks.summary.inGoogle, 1);
    assert.equal(list.postStacks.stacks[0].posts.find((post) => post.channel === "reddit").next, "done");
    assert.ok(!list.postStacks.candidates.some((row) => row.keyword === "shopify seo audit"));

    const index = await call(env, `/api/reports/${REPORT.id}/post-stacks/${stack.id}/index`, {
      method: "POST",
      session
    });
    const indexing = (await index.json()).indexing;
    assert.equal(indexing.bing, "not-connected");
    assert.match(indexing.searchConsoleUrl, /search-console\/inspect\?resource_id=sc-domain%3Aacme\.dev&id=/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
