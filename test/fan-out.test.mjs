import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { contentTokens, FAN_OUT_LIMITS, fanOutCoverage, fanOutPrompt, parseFanOut } from "../shared/aeo-signals.js";
import { fanOutResult, fanOutSeeds } from "../shared/ai-answer-readiness.js";
import { app } from "../worker/index.js";
import { fanOutEngine, getReportFanOut, runReportFanOut } from "../worker/routes/fan-out.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "acme-report-0001";
const DAY = 86_400_000;
const iso = (offsetDays = 0) => new Date(Date.now() + offsetDays * DAY).toISOString();
const ENGINES_ON = { AI_VISIBILITY_OPENAI_API_KEY: "k1", AI_VISIBILITY_PERPLEXITY_API_KEY: "k2" };

const page = (path, title, bodyText) => ({
  url: `https://acme.com${path}`,
  finalUrl: `https://acme.com${path}`,
  status: 200,
  static: { source: "static-html", wordCount: 300 },
  rendered: {
    finalUrl: `https://acme.com${path}`,
    title,
    h1s: [title.split(" | ")[0]],
    headings: [{ level: "h1", text: title.split(" | ")[0] }],
    wordCount: 300,
    bodyText,
    canonical: `https://acme.com${path}`,
    internalLinks: []
  }
});

const REPORT = {
  url: "https://acme.com/",
  pages: [
    page("/", "Invoicing for freelancers | Acme", "Acme sends invoices for freelancers and chases late payments."),
    page("/pricing", "Pricing | Acme", "Starter costs $9 per month. Team costs $29 per month."),
    page("/blog/late-fees", "How to charge late fees | Acme", "Late fees explained for freelancers.")
  ],
  keywordRankAudit: {
    rows: [{ query: "invoice software for freelancers", pageUrl: "https://acme.com/", impressions: 900, clicks: 30 }]
  }
};

function signIn(db, email = OWNER) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(),
    expires_at: iso(1),
    last_seen_at: iso(),
    access_mode: "self-serve"
  });
  return token;
}

function subscribe(db, email = OWNER) {
  db.insert("offer_entitlements", {
    id: `ent-${email}`,
    owner_email: email,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: iso(-1),
    updated_at: iso(-1)
  });
}

function seedReport(db, owner = OWNER) {
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: "https://acme.com/",
    origin: "https://acme.com",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: iso(-1),
    updated_at: iso(-1),
    owner_email: owner,
    owner_session_hash: "s",
    target_host: "acme.com",
    expires_at: iso(29)
  });
}

const request = (method, session) =>
  new Request(`${ORIGIN}/api/reports/${REPORT_ID}/fan-out`, {
    method,
    headers: { cookie: `sfk_beta_session=${session}` }
  });

function fakePerplexity(lines = null) {
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const content =
      lines ||
      [
        "1. best invoice software for freelancers",
        "- invoice software late payment reminders",
        "**recurring invoices for retainers**",
        "invoice software with stripe payouts",
        "best invoice software for freelancers",
        "Here are the searches:"
      ].join("\n");
    return Response.json({ choices: [{ message: { content } }], search_results: [] });
  };
  return { calls, fetcher };
}

function setup({ paid = true, env = ENGINES_ON } = {}) {
  const db = createTestD1();
  const session = signIn(db);
  if (paid) subscribe(db);
  seedReport(db);
  return { db, session, env: { WAITLIST_DB: db, ...env } };
}

test("unpaid owners see it locked, and no engine is ever called for them", async () => {
  const { session, env } = setup({ paid: false });
  const { calls, fetcher } = fakePerplexity();
  const view = await (await getReportFanOut(request("GET", session), env)).json();
  assert.equal(view.locked, true);
  assert.equal(view.canRun, false);
  assert.equal(view.result, null);
  const response = await runReportFanOut(request("POST", session), env, { fetcher });
  assert.equal(response.status, 402);
  assert.equal(calls.length, 0);
});

test("with no engine key set it says it is off and calls nothing", async () => {
  const { session, env } = setup({ env: {} });
  const view = await (await getReportFanOut(request("GET", session), env)).json();
  assert.equal(view.enabled, false);
  assert.equal((await runReportFanOut(request("POST", session), env, {})).status, 503);
});

test("a paying owner gets the follow-up searches per page, scored against the page, once a week", async () => {
  const { db, session, env } = setup();
  const { calls, fetcher } = fakePerplexity();
  const response = await runReportFanOut(request("POST", session), env, { fetcher });
  assert.equal(response.status, 200);
  const view = await response.json();
  assert.equal(view.status, "ready");
  assert.equal(view.result.engine, "perplexity", "the cheapest configured engine is used");
  assert.equal(calls.length, 3, "one call per page");
  assert.ok(calls.every((call) => call.url.startsWith("https://api.perplexity.ai/")));
  assert.ok(!JSON.stringify(calls).includes(OWNER), "the owner's email never reaches an engine");
  assert.match(calls[0].body.messages[1].content, /invoice software for freelancers/);

  const home = view.result.pages.find((row) => row.url === "https://acme.com/");
  assert.equal(home.seed, "invoice software for freelancers");
  assert.deepEqual(
    home.questions.map((question) => question.query),
    [
      "best invoice software for freelancers",
      "invoice software late payment reminders",
      "recurring invoices for retainers",
      "invoice software with stripe payouts"
    ]
  );
  assert.equal(home.questions[0].covered, true);
  assert.equal(home.questions.find((q) => q.query === "recurring invoices for retainers").covered, false);
  assert.equal(view.result.repair.issueId, "ai-answer-readiness-fan-out");
  assert.match(view.result.repair.proof, /follow-up searches/);

  const again = await runReportFanOut(request("POST", session), env, { fetcher });
  assert.equal(again.status, 409, "a second run within the week is refused");
  assert.equal(calls.length, 3, "and costs nothing");
  const stored = await (await getReportFanOut(request("GET", session), env)).json();
  assert.equal(stored.result.summary.questions, view.result.summary.questions);
  assert.equal(stored.canRun, false);

  const later = await runReportFanOut(request("POST", session), env, { fetcher, now: Date.now() + 8 * DAY });
  assert.equal(later.status, 200, "after a week it can run again");
  assert.equal(calls.length, 6);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM report_fan_outs")[0].n, 1);
});

test("two clicks at once pay for one run", async () => {
  const { session, env } = setup();
  const { calls, fetcher } = fakePerplexity();
  const statuses = (
    await Promise.all([
      runReportFanOut(request("POST", session), env, { fetcher }),
      runReportFanOut(request("POST", session), env, { fetcher })
    ])
  ).map((response) => response.status);
  assert.deepEqual([...statuses].sort(), [200, 409]);
  assert.equal(calls.length, 3);
});

test("an engine that returns nothing usable fails the run, and it can be retried", async () => {
  const { session, env } = setup();
  const empty = fakePerplexity("Sure! Here you go:");
  assert.equal((await runReportFanOut(request("POST", session), env, { fetcher: empty.fetcher })).status, 502);
  const good = fakePerplexity();
  assert.equal((await runReportFanOut(request("POST", session), env, { fetcher: good.fetcher })).status, 200);
});

test("another owner's report is not found", async () => {
  const { db, env } = setup();
  const stranger = signIn(db, "stranger@example.com");
  subscribe(db, "stranger@example.com");
  const { calls, fetcher } = fakePerplexity();
  assert.equal((await runReportFanOut(request("POST", stranger), env, { fetcher })).status, 404);
  assert.equal(calls.length, 0);
});

test("the route is wired behind the full-report gate", async () => {
  const { session, env } = setup();
  const response = await app.fetch(request("GET", session), env, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).locked, false);
});

test("engine preference: Perplexity, then Gemini, then ChatGPT, then Claude", () => {
  assert.equal(fanOutEngine({}), null);
  assert.equal(fanOutEngine({ AI_VISIBILITY_ANTHROPIC_API_KEY: "a" }).key, "anthropic");
  assert.equal(fanOutEngine({ AI_VISIBILITY_ANTHROPIC_API_KEY: "a", AI_VISIBILITY_OPENAI_API_KEY: "o" }).key, "openai");
  assert.equal(fanOutEngine({ ...ENGINES_ON, AI_VISIBILITY_GEMINI_API_KEY: "g" }).key, "perplexity");
});

test("seeds: busiest Search Console query first, else the H1; never more than the limit, never duplicates", () => {
  const seeds = fanOutSeeds(REPORT);
  assert.deepEqual(seeds[0], {
    url: "https://acme.com/",
    label: "home",
    seed: "invoice software for freelancers",
    source: "search-console"
  });
  assert.equal(seeds[1].seed, "Pricing");
  fc.assert(
    fc.property(fc.nat(10), (limit) => {
      const list = fanOutSeeds({ ...REPORT, pages: [...REPORT.pages, ...REPORT.pages] }, limit);
      assert.ok(list.length <= limit);
      assert.equal(new Set(list.map((row) => row.seed)).size, list.length);
    })
  );
});

test("parsed fan-outs are clean, unique by meaning, capped, and survive any engine text", () => {
  const line = fc.oneof(
    fc.string(),
    fc
      .tuple(
        fc.constantFrom("", "- ", "1. ", "* ", "(2) ", "• ", "**", "- **", "`"),
        fc.array(fc.stringMatching(/^[a-z]{3,8}$/), { maxLength: 6 })
      )
      .map(([bullet, words]) => `${bullet}${words.join(" ")}`)
  );
  fc.assert(
    fc.property(fc.array(line, { maxLength: 30 }), (lines) => {
      const out = parseFanOut(lines.join("\n"));
      assert.ok(out.length <= FAN_OUT_LIMITS.questionsPerPage);
      for (const query of out) {
        assert.ok(contentTokens(query).length >= 2);
        assert.ok(query.length <= FAN_OUT_LIMITS.questionLength);
        assert.doesNotMatch(query, /^\s*([-*•]|\d+[.)]|\(\d+\))\s/);
        assert.doesNotMatch(query, /^[*`]|\*\*|`/, "markdown emphasis is stripped (regression: **bold** kept a star)");
      }
      const keys = out.map((query) => contentTokens(query).sort().join(" "));
      assert.equal(new Set(keys).size, keys.length);
    }),
    { numRuns: 300 }
  );
  assert.match(fanOutPrompt('x"'.repeat(200)), /one per line/);
});

test("a fan-out is covered exactly when at least half its words are on the page", () => {
  fc.assert(
    fc.property(
      fc.array(fc.stringMatching(/^[a-z]{3,8}$/), { minLength: 2, maxLength: 6 }),
      fc.array(fc.stringMatching(/^[a-z]{3,8}$/), { maxLength: 20 }),
      (query, pageWords) => {
        const [row] = fanOutCoverage([query.join(" ")], new Set(contentTokens(pageWords.join(" "))));
        assert.equal(row.covered, row.coverage >= FAN_OUT_LIMITS.minCoverage);
        assert.ok(row.coverage >= 0 && row.coverage <= 1);
      }
    ),
    { numRuns: 300 }
  );
});

test("no follow-ups means no repair card, and missing counts add up", () => {
  const none = fanOutResult(REPORT, [
    { url: "https://acme.com/", label: "home", seed: "x", source: "heading", questions: [] }
  ]);
  assert.equal(none.status, "empty");
  assert.equal(none.repair, null);
  const result = fanOutResult(REPORT, [
    {
      url: "https://acme.com/",
      label: "home",
      seed: "invoice software",
      source: "heading",
      questions: ["recurring retainer invoices", "acme invoices freelancers"]
    }
  ]);
  assert.equal(
    result.summary.missing,
    result.pages.reduce((sum, row) => sum + row.missing, 0)
  );
  assert.equal(result.summary.missing, 1);
});
