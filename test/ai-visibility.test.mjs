import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import {
  AI_VISIBILITY_LIMITS,
  aiVisibilityRecommendations,
  analyzeAnswer,
  brandFromHost,
  buildBuyerPrompts,
  citationHost,
  cleanSiteSettings,
  estimateMonthlyCost,
  firstMention,
  hostMatches,
  normalizeHost,
  percentShares,
  runPlan,
  summarizeRun
} from "../shared/ai-visibility.js";
import {
  configuredEngines,
  engineStatus,
  parseAnthropic,
  parseGemini,
  parseOpenAi,
  parsePerplexity
} from "../worker/lib/ai-answer-engines.js";
import { planItem, runAiVisibility } from "../worker/lib/ai-visibility.js";
import { scheduledTasks } from "../worker/lib/scheduled.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const word = fc.stringMatching(/^[a-z]{2,9}$/);
const brandName = fc.stringMatching(/^[A-Z][a-z]{3,8}$/);
const host = fc
  .tuple(fc.stringMatching(/^[a-z][a-z0-9-]{1,10}[a-z0-9]$/), fc.constantFrom("com", "io", "co.uk", "dev"))
  .map(([label, tld]) => `${label}.${tld}`);

const BRAND = { name: "Acme", aliases: ["Acme Tools"], host: "acme.com" };
const RIVALS = [
  { name: "Globex", host: "globex.com" },
  { name: "Initech", host: "initech.io" }
];
const SITE = { brand: BRAND, competitors: RIVALS };

test("shares are whole numbers that add up to exactly 100, never favour a smaller count, or are all zero", () => {
  fc.assert(
    fc.property(fc.array(fc.nat(1000), { maxLength: 8 }), (counts) => {
      const shares = percentShares(counts);
      assert.equal(shares.length, counts.length);
      const total = shares.reduce((sum, share) => sum + share, 0);
      assert.equal(total, counts.some((count) => count > 0) ? 100 : 0);
      for (const share of shares) assert.ok(Number.isInteger(share) && share >= 0 && share <= 100);
      for (let a = 0; a < counts.length; a += 1) {
        for (let b = 0; b < counts.length; b += 1) {
          if (counts[a] > counts[b]) assert.ok(shares[a] >= shares[b], `${counts} -> ${shares}`);
          if (counts[a] === 0) assert.equal(shares[a], 0);
        }
      }
    })
  );
});

test("a brand counts as mentioned exactly when its name appears as a whole word, in any case", () => {
  fc.assert(
    fc.property(fc.array(word, { maxLength: 30 }), brandName, fc.boolean(), fc.nat(30), (words, name, include, at) => {
      const filler = words.filter((item) => item !== name.toLowerCase());
      if (include) filler.splice(at % (filler.length + 1), 0, at % 2 ? name.toUpperCase() : `${name}'s`);
      const text = filler.join(" ");
      const result = analyzeAnswer({ text }, { brand: { name, host: "" } });
      assert.equal(result.mentioned, include);
      assert.equal(result.position, include ? 1 : null);
    })
  );
  const inside = analyzeAnswer({ text: "Acmeville and SuperAcme are towns." }, SITE);
  assert.equal(inside.mentioned, false, "a name inside a longer word is not a mention");
});

test("names with regex characters match literally and never throw", () => {
  for (const name of ["C++", "Node.js", "A+B (beta)", "[x]", "Q*bert", "$money"]) {
    const brand = { name, host: "" };
    assert.equal(analyzeAnswer({ text: `I would pick ${name} here.` }, { brand }).mentioned, true, name);
    assert.equal(analyzeAnswer({ text: "Nothing relevant here at all." }, { brand }).mentioned, false, name);
  }
  fc.assert(
    fc.property(fc.string({ maxLength: 20 }), fc.string({ maxLength: 200 }), (name, text) => {
      const result = analyzeAnswer(
        { text },
        { brand: { name, host: "" }, competitors: [{ name: text.slice(0, 5), host: "" }] }
      );
      assert.equal(typeof result.mentioned, "boolean");
    })
  );
});

test("position ranks the brand among the tracked names in the order the answer gives them", () => {
  const text = "Top picks: Initech for price, then acme tools for teams, and Globex if you need scale.";
  const result = analyzeAnswer({ text }, SITE);
  assert.equal(result.position, 2);
  assert.deepEqual(
    result.competitors.map((row) => [row.name, row.mentioned]),
    [
      ["Globex", true],
      ["Initech", true]
    ]
  );
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom("Acme", "Globex", "Initech", "filler", "words"), { maxLength: 20 }),
      (tokens) => {
        const answer = analyzeAnswer({ text: tokens.join(" ") }, SITE);
        const named = 1 + answer.competitors.filter((row) => row.mentioned).length;
        if (answer.mentioned) assert.ok(answer.position >= 1 && answer.position <= named);
        else assert.equal(answer.position, null);
      }
    )
  );
});

test("a citation counts for a site only on its own domain or a subdomain, including Gemini's redirect links", () => {
  fc.assert(
    fc.property(host, fc.stringMatching(/^[a-z]{1,6}$/), (domain, prefix) => {
      assert.equal(hostMatches(`blog.${domain}`, domain), true);
      assert.equal(hostMatches(`https://www.${domain}/x?y=1`, domain), true);
      assert.equal(hostMatches(`${prefix}${domain}`, domain), false, "a lookalike domain is not the site");
      assert.equal(normalizeHost(normalizeHost(`https://WWW.${domain}./p`)), normalizeHost(domain));
    })
  );
  assert.equal(
    citationHost({ url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "acme.com" }),
    "acme.com"
  );
  const cited = analyzeAnswer(
    {
      text: "Acme is popular.",
      citations: [
        { url: "https://docs.acme.com/guide", title: "Guide" },
        { url: "https://notacme.com/", title: "Other" },
        { url: "https://vertexaisearch.cloud.google.com/r/1", title: "globex.com" }
      ]
    },
    SITE
  );
  assert.equal(cited.cited, true);
  assert.equal(cited.competitors[0].cited, true);
  assert.deepEqual(cited.citedHosts, ["docs.acme.com", "notacme.com", "globex.com"]);
});

const sampleArb = fc.record({
  prompt: fc.constantFrom("q1", "q2", "q3"),
  provider: fc.constantFrom("openai", "anthropic", "perplexity", "gemini"),
  error: fc.option(fc.constant("HTTP 500"), { nil: null }),
  mentioned: fc.boolean(),
  cited: fc.boolean(),
  position: fc.option(fc.integer({ min: 1, max: 3 }), { nil: null }),
  competitors: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean()).map(([a, b, c, d]) => [
    { name: "Globex", host: "globex.com", mentioned: a, cited: b },
    { name: "Initech", host: "initech.io", mentioned: c, cited: d }
  ]),
  citedHosts: fc.array(fc.constantFrom("acme.com", "g2.com", "reddit.com", "globex.com", "capterra.com"), {
    maxLength: 4
  })
});

test("a run summary's rates, counts and shares always agree with its samples", () => {
  fc.assert(
    fc.property(fc.array(sampleArb, { maxLength: 40 }), (samples) => {
      const summary = summarizeRun(samples, SITE);
      const ok = samples.filter((sample) => !sample.error);
      assert.equal(summary.answers + summary.errors, samples.length);
      assert.equal(summary.answers, ok.length);
      for (const value of [summary.mentionRate, summary.citationRate]) assert.ok(value >= 0 && value <= 100);
      const shares = summary.shareOfVoice.reduce((sum, row) => sum + row.share, 0);
      assert.equal(shares, summary.shareOfVoice.some((row) => row.mentions) ? 100 : 0);
      assert.equal(summary.shareOfVoice[0].mentions, ok.filter((sample) => sample.mentioned).length);
      assert.equal(
        Object.values(summary.byProvider).reduce((sum, row) => sum + row.answers + row.errors, 0),
        samples.length
      );
      assert.equal(summary.prompts.length, new Set(samples.map((sample) => sample.prompt)).size);
      assert.ok(summary.topSources.every((source) => source.count <= ok.length));
      const recs = aiVisibilityRecommendations(summary, SITE);
      assert.deepEqual(recs, aiVisibilityRecommendations(summary, SITE));
      assert.ok(recs.length <= 10);
      for (const rec of recs.filter((item) => item.kind === "content_gap")) {
        const row = summary.prompts.find((item) => rec.title.includes(item.prompt));
        assert.ok(row, rec.title);
        assert.ok(
          Object.values(row.providers).every((cell) => !cell.mentioned),
          "never a gap where the brand was named"
        );
      }
      if (!ok.length) assert.deepEqual(recs, []);
    })
  );
});

const report = {
  url: "https://acme.com/",
  pageSummaries: [
    { title: "Acme | Project management software for small teams", h1: "Plan work without the busywork" },
    { title: "Time tracking for agencies - Acme", h1: "About us" },
    { title: "Pricing", h1: "Simple pricing" }
  ],
  keywordRankAudit: {
    rows: [
      { query: "acme login", impressions: 900 },
      { query: "best kanban app for startups", impressions: 400 },
      { query: "gantt chart tool", impressions: 300 },
      { query: "how to plan a sprint", impressions: 200 },
      { query: "tasks", impressions: 100 }
    ]
  }
};

test("buyer prompts come from search queries, page topics and competitors, never leak the brand, and stay bounded", () => {
  const prompts = buildBuyerPrompts({ brand: BRAND, competitors: RIVALS, report });
  const texts = prompts.map((prompt) => prompt.text);
  assert.ok(texts.includes("Best kanban app for startups?"));
  assert.ok(texts.includes("What are the best options for gantt chart tool?"));
  assert.ok(texts.includes("How to plan a sprint?"));
  assert.ok(texts.includes("Who makes the best project management software for small teams?"));
  assert.ok(texts.includes("What are the best alternatives to Globex?"));
  assert.ok(texts.includes("What is Acme and is it any good?"));
  assert.ok(!texts.some((text) => /login|^tasks/i.test(text)), "branded and one-word queries are skipped");

  const entity = fc.record({ name: brandName, host });
  fc.assert(
    fc.property(
      entity,
      fc.array(entity, { maxLength: 6 }),
      fc.array(fc.record({ query: fc.string({ maxLength: 60 }), impressions: fc.nat() }), { maxLength: 30 }),
      fc.array(fc.record({ title: fc.string({ maxLength: 80 }), h1: fc.string({ maxLength: 80 }) }), { maxLength: 10 }),
      fc.integer({ min: -5, max: 40 }),
      (brand, competitors, rows, pages, max) => {
        const input = { brand, competitors, report: { keywordRankAudit: { rows }, pageSummaries: pages }, max };
        const out = buildBuyerPrompts(input);
        assert.deepEqual(out, buildBuyerPrompts(input), "deterministic");
        assert.ok(out.length >= 1 && out.length <= Math.max(1, Math.min(AI_VISIBILITY_LIMITS.prompts, max)));
        const keys = out.map((prompt) =>
          prompt.text
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, " ")
            .trim()
        );
        assert.equal(new Set(keys).size, keys.length, "no duplicates");
        for (const prompt of out) {
          assert.ok(prompt.text.length <= AI_VISIBILITY_LIMITS.promptLength);
          if (prompt.source === "search" || prompt.source === "page") {
            assert.equal(firstMention(prompt.text, [brand.name, brand.host]), -1, prompt.text);
          }
        }
      }
    )
  );
});

test("site settings are bounded, de-duplicated, never list the site as its own competitor, and cleaning twice changes nothing", () => {
  fc.assert(
    fc.property(
      host,
      fc.option(fc.string({ maxLength: 80 }), { nil: undefined }),
      fc.array(fc.oneof(host, fc.record({ name: fc.string({ maxLength: 70 }), url: host })), { maxLength: 12 }),
      fc.array(fc.string({ maxLength: 250 }), { maxLength: 40 }),
      (domain, brand, competitors, prompts) => {
        const once = cleanSiteSettings({ host: domain, brand, competitors: [domain, ...competitors], prompts });
        assert.ok(once.competitors.length <= AI_VISIBILITY_LIMITS.competitors);
        assert.ok(once.competitors.every((entity) => entity.host !== once.host));
        assert.equal(
          new Set(once.competitors.map((entity) => entity.host || entity.name)).size,
          once.competitors.length
        );
        assert.ok(once.prompts.length <= AI_VISIBILITY_LIMITS.prompts);
        assert.ok(
          once.prompts.every((prompt) => prompt.text && prompt.text.length <= AI_VISIBILITY_LIMITS.promptLength)
        );
        assert.ok(once.brand.name.length > 0);
        const twice = cleanSiteSettings({
          host: once.host,
          brand: once.brand.name,
          aliases: once.brand.aliases,
          competitors: once.competitors,
          prompts: once.prompts
        });
        assert.deepEqual(twice, once);
      }
    )
  );
  assert.equal(brandFromHost("https://www.acme-tools.co.uk/"), "Acme Tools");
  assert.equal(brandFromHost("shop.globex.com"), "Globex");
});

test("the worker's plan item order is the shared run plan, item for item", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 25 }),
      fc.subarray(["openai", "anthropic", "perplexity", "gemini"], { minLength: 1 }),
      (count, keys) => {
        const plan = {
          prompts: Array.from({ length: count }, (_, i) => `p${i}`),
          engines: keys.map((key) => ({ key }))
        };
        runPlan(count, keys).forEach((item, index) => {
          const got = planItem(plan, index);
          assert.equal(got.prompt, `p${item.prompt}`);
          assert.equal(got.engine.key, item.provider);
        });
      }
    )
  );
});

test("the cost estimate is the sum of its parts and zero with no engines", () => {
  assert.deepEqual(estimateMonthlyCost({ prompts: 20, providers: [] }).total, 0);
  const all = estimateMonthlyCost({ prompts: 20, providers: ["openai", "anthropic", "perplexity", "gemini"] });
  assert.equal(all.answersPerMonth, 343);
  assert.ok(Math.abs(all.total - Object.values(all.byProvider).reduce((sum, value) => sum + value, 0)) < 0.011);
  assert.ok(all.total > 10 && all.total < 15, String(all.total));
});

test("each engine's response shape parses to text and de-duplicated source links", () => {
  assert.deepEqual(
    parseOpenAi({
      output: [
        { type: "web_search_call" },
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "Try Acme.",
              annotations: [
                { type: "url_citation", url: "https://acme.com/", title: "Acme" },
                { type: "url_citation", url: "https://acme.com/", title: "Acme" }
              ]
            }
          ]
        }
      ]
    }),
    { text: "Try Acme.", citations: [{ url: "https://acme.com/", title: "Acme" }] }
  );
  assert.deepEqual(
    parseAnthropic({
      content: [
        { type: "server_tool_use" },
        { type: "web_search_tool_result", content: [] },
        {
          type: "text",
          text: "Globex ",
          citations: [{ type: "web_search_result_location", url: "https://g2.com/x", title: "G2" }]
        },
        { type: "text", text: "is good." }
      ]
    }),
    { text: "Globex is good.", citations: [{ url: "https://g2.com/x", title: "G2" }] }
  );
  assert.deepEqual(
    parsePerplexity({
      choices: [{ message: { content: "Initech [1]" } }],
      citations: ["https://initech.io/", "javascript:alert(1)"],
      search_results: [{ url: "https://initech.io/", title: "Initech" }]
    }),
    { text: "Initech [1]", citations: [{ url: "https://initech.io/", title: "Initech" }] }
  );
  assert.deepEqual(
    parseGemini({
      candidates: [
        {
          content: { parts: [{ text: "Acme " }, { text: "wins." }] },
          groundingMetadata: {
            groundingChunks: [{ web: { uri: "https://vertexaisearch.cloud.google.com/r/1", title: "acme.com" } }]
          }
        }
      ]
    }),
    { text: "Acme wins.", citations: [{ url: "https://vertexaisearch.cloud.google.com/r/1", title: "acme.com" }] }
  );
});

test("engines stay off until their keys are set and never expose a key", () => {
  assert.deepEqual(configuredEngines({}), []);
  assert.deepEqual(configuredEngines({ AI_VISIBILITY_OPENAI_API_KEY: "  " }), []);
  assert.deepEqual(
    configuredEngines({
      AI_VISIBILITY_PERPLEXITY_API_KEY: "k",
      AI_VISIBILITY_OPENAI_API_KEY: "k",
      AI_VISIBILITY_OPENAI_MODEL: "gpt-x"
    }),
    [
      { key: "openai", model: "gpt-x" },
      { key: "perplexity", model: "sonar" }
    ]
  );
  assert.ok(!JSON.stringify(engineStatus({ AI_VISIBILITY_OPENAI_API_KEY: "sk-secret" })).includes("sk-secret"));
  assert.ok(scheduledTasks({}).some(([name]) => name === "runAiVisibility"));
});

function signIn(db, email = OWNER, accessMode = "self-serve") {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: accessMode
  });
  return token;
}

function subscribe(db, offerKey = "proof_monitoring", email = OWNER) {
  db.insert("offer_entitlements", {
    id: `ent-${offerKey}-${email}`,
    owner_email: email,
    offer_key: offerKey,
    status: "active",
    source: "dodo_subscription",
    created_at: iso(1),
    updated_at: iso(1)
  });
}

function seedReport(db) {
  db.insert("audit_reports", {
    id: "acme-report-0001",
    url: "https://acme.com/",
    origin: "https://acme.com",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({
      ...report,
      competitorBenchmark: { status: "ready", competitors: [{ host: "globex.com", url: "https://globex.com/" }] }
    }),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme.com",
    expires_at: iso(-29)
  });
}

const call = (db, method, path, session, body, env = {}) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(session ? { cookie: `sfk_beta_session=${session}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    }),
    { WAITLIST_DB: db, ...env },
    ctx
  );

const ENGINES_ON = { AI_VISIBILITY_OPENAI_API_KEY: "k1", AI_VISIBILITY_PERPLEXITY_API_KEY: "k2" };

function fakeEngines() {
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.startsWith("https://api.openai.com/")) {
      const answer = /alternatives/i.test(body.input) ? "Globex is the usual pick." : "Acme is great; Globex too.";
      return Response.json({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: answer,
                annotations: [{ type: "url_citation", url: "https://g2.com/p", title: "G2" }]
              }
            ]
          }
        ]
      });
    }
    if (/sprint/.test(body.messages[1].content)) return new Response("{}", { status: 500 });
    return Response.json({
      choices: [{ message: { content: "Globex and Initech." } }],
      search_results: [
        { url: "https://g2.com/q", title: "G2" },
        { url: "https://acme.com/pricing", title: "Acme" }
      ]
    });
  };
  return { calls, fetcher };
}

test("only paid plans can track; the free view shows engines and cost but no sites", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const view = await (await call(db, "GET", "/api/ai-visibility", session)).json();
  assert.equal(view.plan.included, false);
  assert.deepEqual(view.sites, []);
  assert.equal(view.ready, false);
  assert.equal(view.costPerSite.total, 0);
  const add = await call(db, "POST", "/api/ai-visibility/sites", session, { url: "acme.com" });
  assert.equal(add.status, 402);
  assert.equal((await add.json()).code, "PLAN_REQUIRED");
  assert.equal((await call(db, "GET", "/api/ai-visibility", null)).status, 401);

  db.insert("offer_entitlements", {
    id: "revoked",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    created_at: iso(1),
    updated_at: iso(1),
    revoked_at: iso(0)
  });
  assert.equal((await call(db, "POST", "/api/ai-visibility/sites", session, { url: "acme.com" })).status, 402);
});

test("a paid owner adds a site, the cron samples every prompt on every engine once, and the report shows share of voice", async () => {
  const db = createTestD1();
  const session = signIn(db);
  subscribe(db);
  seedReport(db);

  const created = await call(db, "POST", "/api/ai-visibility/sites", session, {
    url: "https://www.acme.com/",
    aliases: ["Acme Tools"]
  });
  assert.equal(created.status, 201);
  const { site } = await created.json();
  assert.equal(site.host, "acme.com");
  assert.equal(site.brand.name, "Acme");
  assert.deepEqual(
    site.competitors,
    [{ name: "Globex", host: "globex.com" }],
    "competitors come from the audit's benchmark"
  );
  assert.ok(site.prompts.some((prompt) => prompt.source === "search"));
  assert.equal((await call(db, "POST", "/api/ai-visibility/sites", session, { url: "acme.com" })).status, 409);

  const off = await runAiVisibility(
    { WAITLIST_DB: db },
    { fetcher: () => assert.fail("no engine may be called while keys are unset") }
  );
  assert.deepEqual(off, { started: 0, sampled: 0, finished: 0 });
  assert.equal((await call(db, "POST", `/api/ai-visibility/sites/${site.id}/run`, session)).status, 503);

  const { calls, fetcher } = fakeEngines();
  const env = { WAITLIST_DB: db, ...ENGINES_ON };
  const total = site.prompts.length * 2;
  const now = new Date().toISOString();
  const first = await Promise.all([runAiVisibility(env, { fetcher, now }), runAiVisibility(env, { fetcher, now })]);
  assert.equal(first[0].started + first[1].started, 1, "two overlapping ticks start one run");
  for (let tick = 0; tick < 5; tick += 1) await runAiVisibility(env, { fetcher, now });
  assert.equal(calls.length, total, "every prompt asked once on every engine, never twice");
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM ai_visibility_samples")[0].n, total);
  assert.equal(db.rows("SELECT status FROM ai_visibility_runs")[0].status, "done");
  assert.ok(
    calls.every((entry) => !JSON.stringify(entry.body).includes(OWNER)),
    "the owner's email never reaches an engine"
  );

  const detail = await (await call(db, "GET", `/api/ai-visibility/sites/${site.id}`, session)).json();
  const summary = detail.site.latest.summary;
  assert.equal(summary.answers + summary.errors, total);
  assert.ok(summary.errors >= 1, "an engine error is recorded, not retried forever");
  assert.equal(
    summary.shareOfVoice.reduce((sum, row) => sum + row.share, 0),
    100
  );
  assert.ok(summary.byProvider.perplexity.cited > 0, "acme.com in Perplexity's sources counts as a citation");
  assert.equal(summary.topSources[0].host, "g2.com");
  assert.ok(summary.recommendations.some((rec) => rec.kind === "content_gap"));
  assert.ok(summary.recommendations.some((rec) => rec.kind === "source_gap" && rec.title === "Get covered on g2.com"));
  assert.equal(detail.site.answers.length, total);
  assert.equal(detail.site.trend.length, 1);
  assert.equal(detail.site.canRunNow, false);

  const again = await call(db, "POST", `/api/ai-visibility/sites/${site.id}/run`, session, null, ENGINES_ON);
  assert.equal(again.status, 429, "run-now is limited to once a day");
  assert.equal((await runAiVisibility(env, { fetcher, now })).started, 0, "not due again until next week");
  const nextWeek = new Date(Date.now() + 7 * DAY + 60_000).toISOString();
  assert.equal((await runAiVisibility(env, { fetcher, now: nextWeek })).started, 1);
});

test("editing, pausing, the plan's site limit, cancelling the plan and deleting all hold", async () => {
  const db = createTestD1();
  const session = signIn(db);
  subscribe(db);
  const ids = [];
  for (const url of ["a.com", "b.com", "c.com"]) {
    const response = await call(db, "POST", "/api/ai-visibility/sites", session, { url });
    assert.equal(response.status, 201, url);
    ids.push((await response.json()).site.id);
  }
  const fourth = await call(db, "POST", "/api/ai-visibility/sites", session, { url: "d.com" });
  assert.equal(fourth.status, 409);
  assert.equal((await fourth.json()).code, "SITE_LIMIT");

  const edited = await (
    await call(db, "PATCH", `/api/ai-visibility/sites/${ids[0]}`, session, {
      prompts: ["Best CRM for dentists?", "best crm for dentists", ""],
      competitors: ["a.com", "rival.com"],
      status: "paused"
    })
  ).json();
  assert.deepEqual(
    edited.site.prompts.map((prompt) => prompt.text),
    ["Best CRM for dentists?"]
  );
  assert.deepEqual(edited.site.competitors, [{ name: "Rival", host: "rival.com" }]);
  assert.equal(edited.site.status, "paused");
  assert.equal((await call(db, "PATCH", `/api/ai-visibility/sites/${ids[0]}`, session, { prompts: [] })).status, 400);

  const other = signIn(db, "intruder@example.com");
  subscribe(db, "agency_workspace", "intruder@example.com");
  assert.equal((await call(db, "GET", `/api/ai-visibility/sites/${ids[1]}`, other)).status, 404);
  assert.equal((await call(db, "DELETE", `/api/ai-visibility/sites/${ids[1]}`, other)).status, 404);

  const env = { WAITLIST_DB: db, ...ENGINES_ON };
  const { fetcher } = fakeEngines();
  const started = await runAiVisibility(env, { fetcher });
  assert.equal(started.started, 2, "the paused site is skipped");

  db.sqlite.prepare("UPDATE offer_entitlements SET status = 'cancelled' WHERE owner_email = ?").run(OWNER);
  const before = db.rows("SELECT COUNT(*) AS n FROM ai_visibility_samples")[0].n;
  await runAiVisibility(env, { fetcher, now: new Date(Date.now() + 30 * DAY).toISOString() });
  assert.equal(
    db.rows("SELECT COUNT(*) AS n FROM ai_visibility_samples")[0].n,
    before,
    "no engine calls after the plan ends"
  );
  assert.equal((await call(db, "GET", `/api/ai-visibility/sites/${ids[1]}`, session)).status, 402);

  assert.equal((await call(db, "DELETE", `/api/ai-visibility/sites/${ids[1]}`, session)).status, 200);
  assert.equal(db.rows(`SELECT COUNT(*) AS n FROM ai_visibility_samples WHERE site_id = '${ids[1]}'`)[0].n, 0);
  assert.deepEqual(
    db.rows(`SELECT status, plan_json, summary_json FROM ai_visibility_runs WHERE site_id = '${ids[1]}'`),
    [{ status: "done", plan_json: "{}", summary_json: null }],
    "a deleted site keeps only a contentless run stub, for the daily limit"
  );
  await runAiVisibility(env, { fetcher, now: new Date(Date.now() + 2 * DAY).toISOString() });
  assert.equal(db.rows(`SELECT COUNT(*) AS n FROM ai_visibility_runs WHERE site_id = '${ids[1]}'`)[0].n, 0);
});

test("deleting and re-adding sites cannot start more runs in a day than the plan's site limit", async () => {
  const db = createTestD1();
  const session = signIn(db);
  subscribe(db);
  const env = { WAITLIST_DB: db, ...ENGINES_ON };
  const { calls, fetcher } = fakeEngines();
  const ids = [];
  for (const url of ["a.com", "b.com", "c.com"]) {
    ids.push((await (await call(db, "POST", "/api/ai-visibility/sites", session, { url })).json()).site.id);
  }
  assert.equal((await runAiVisibility(env, { fetcher })).started, 3);
  const firstWave = calls.length;
  assert.equal((await call(db, "DELETE", `/api/ai-visibility/sites/${ids[0]}`, session)).status, 200);
  const again = await (await call(db, "POST", "/api/ai-visibility/sites", session, { url: "a.com" })).json();
  assert.ok(Date.parse(again.site.nextRunAt) > Date.now() + DAY - 60_000, "the re-added site waits a day");
  assert.equal((await runAiVisibility(env, { fetcher })).started, 0);
  assert.equal(calls.length, firstWave, "no engine calls from the re-added site today");
});

test("a cron tick stops claiming new samples once its time window is spent", async () => {
  const db = createTestD1();
  const session = signIn(db);
  subscribe(db);
  await call(db, "POST", "/api/ai-visibility/sites", session, { url: "a.com" });
  const { calls, fetcher } = fakeEngines();
  let tick = 0;
  const clock = () => (tick++ === 0 ? 0 : 10 * 60_000);
  const result = await runAiVisibility({ WAITLIST_DB: db, ...ENGINES_ON }, { fetcher, clock });
  assert.equal(result.started, 1);
  assert.equal(result.sampled, 0);
  assert.equal(calls.length, 0);
});
