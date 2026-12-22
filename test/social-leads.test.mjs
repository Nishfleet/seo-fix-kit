import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DOGFOOD_BRAND,
  disclosureLine,
  finishReply,
  currentKeywords,
  DEFAULT_KEYWORDS,
  intentScore,
  leadBrand,
  replyWarnings,
  selfPromoBanned,
  siteFromText,
  threadFromUrl,
  toolFindings,
  xSearchQuery
} from "../shared/social-leads.js";
import { forumReplyPrompt } from "../shared/ai-visibility-depth.js";
import {
  addManualLead,
  leadOverview,
  processLead,
  runSocialLeadScans,
  saveLeadSettings,
  scanLeads,
  sourceStatus,
  updateLead
} from "../worker/lib/social-leads.js";
import { app } from "../worker/index.js";
import { socialLeadsHandler } from "../worker/routes/social-leads.js";
import { SOCIAL_LEADS_ENABLED } from "../shared/feature-switches.js";
import { SOCIAL_LEAD_TOOLS, toolsetOf } from "../worker/lib/mcp-toolsets.js";
import { MCP_INSTRUCTIONS } from "../worker/routes/mcp.js";
import { ALLOWANCE_COVERS } from "../shared/pricing-flags.js";
import { OPENAPI } from "../shared/openapi.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const FOUNDER = { ownerEmail: "founder@seofixkit.com", accessMode: "founder-override" };
const AGENCY = { ownerEmail: "agency@example.com", accessMode: "self-serve" };
const NOW = Date.parse("2026-12-21T10:00:00Z");
const KEYS = {
  REDDIT_CLIENT_ID: "rid",
  REDDIT_CLIENT_SECRET: "rsecret",
  REDDIT_DATA_API_APPROVED: "true",
  X_BEARER_TOKEN: "xtoken"
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const REDDIT_SEARCH = {
  data: {
    children: [
      {
        data: {
          id: "abc123",
          title: "How do I get my bakery to show up in ChatGPT?",
          selftext: "My site is sweetcrumbs-bakery.shop and nobody finds it. Any advice?",
          author: "baker",
          subreddit: "SEO",
          permalink: "/r/SEO/comments/abc123/how_do_i_get_my_bakery/",
          created_utc: 1766300000,
          is_self: true
        }
      },
      {
        data: {
          id: "def456",
          title: "[For hire] I offer SEO services, DM me",
          selftext: "My agency ranks you on Google.",
          author: "seller",
          subreddit: "SEO",
          permalink: "/r/SEO/comments/def456/for_hire/",
          created_utc: 1766300000,
          is_self: true
        }
      },
      { data: { id: "nsfw1", title: "x", over_18: true, permalink: "/r/a/comments/nsfw1/x/" } }
    ]
  }
};

const X_SEARCH = {
  data: [
    {
      id: "1870000000000000001",
      text: "Why isn't my site showing in AI answers like Perplexity? https://t.co/abc",
      author_id: "u1",
      created_at: "2026-12-20T09:00:00Z",
      entities: { urls: [{ url: "https://t.co/abc", expanded_url: "https://plumbpros.example/" }] }
    }
  ],
  includes: { users: [{ id: "u1", username: "plumbpros" }] }
};

function vendorStub({ judge = true } = {}) {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    calls.push({ method: String(init.method || "GET").toUpperCase(), url: url.href, body: init.body });
    if (url.href === "https://www.reddit.com/api/v1/access_token") return json({ access_token: "rtoken" });
    if (url.hostname === "oauth.reddit.com" && /\/about\/rules$/.test(url.pathname))
      return json({ rules: [{ short_name: "Be helpful", description: "Answer the question." }] });
    if (url.hostname === "oauth.reddit.com") return json(REDDIT_SEARCH);
    if (url.hostname === "api.x.com") return json(X_SEARCH);
    if (url.hostname === "api.openai.com" && judge)
      return json({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  reply:
                    "Two things on your site stop ChatGPT from citing it: robots.txt blocks OAI-SearchBot, and the menu text only loads with JavaScript. Allow the bot and render the text on the server.",
                  checks: ["Read r/SEO's rule on links"]
                })
              }
            ]
          }
        ]
      });
    return json({ error: "unexpected" }, 500);
  };
  return { calls, fetcher };
}

const audit = async () => ({
  url: "https://sweetcrumbs.example/",
  score: 61,
  summary: { critical: 1, warnings: 1, notices: 0 },
  pages: [{ url: "https://sweetcrumbs.example/" }],
  repairPlan: [],
  findings: [
    {
      severity: "critical",
      title: "robots.txt blocks OAI-SearchBot",
      fix: "Allow OAI-SearchBot in robots.txt."
    },
    { severity: "warning", title: "Menu text only appears after JavaScript runs", fix: "Render it on the server." },
    { severity: "good", title: "HTTPS works", fix: "" }
  ]
});

const worldEnv = (extra = {}) => ({ WAITLIST_DB: createTestD1(), ...KEYS, ...extra });

test("intent scoring rewards real questions and sinks sales posts", () => {
  const ask = intentScore({ title: "How do I show up in ChatGPT?", body: "need help", site: "https://a.example/" });
  assert.ok(ask.score >= 70, String(ask.score));
  assert.ok(ask.reasons.includes("About AI answers") && ask.reasons.includes("Shared their site"));
  const offer = intentScore({ title: "[For hire] SEO services", body: "DM me, my agency ranks sites" });
  assert.ok(offer.score < 40, String(offer.score));
  assert.equal(intentScore({}).score, 0);
});

test("the asker's site is found in links or bare domains, never a social or search host", () => {
  assert.equal(siteFromText("see https://www.reddit.com/r/SEO and imgur.com/x"), "");
  assert.equal(siteFromText("my site is sweetcrumbs.example.com, thanks!"), "https://sweetcrumbs.example.com/");
  assert.equal(
    siteFromText("", ["https://t.co/abc", "https://plumbpros.example/?utm=1"]),
    "https://plumbpros.example/"
  );
  assert.equal(siteFromText("Built with Node.js and next.js"), "");
  assert.equal(siteFromText("mail me at me@shop.com"), "");
});

test("only Reddit post and X status links count as threads", () => {
  assert.deepEqual(threadFromUrl("https://old.reddit.com/r/SEO/comments/abc123/title/?x=1"), {
    source: "reddit",
    postId: "abc123",
    community: "SEO",
    url: "https://www.reddit.com/r/SEO/comments/abc123/title/"
  });
  assert.equal(
    threadFromUrl("https://twitter.com/jo/status/1870000000000000001").url,
    "https://x.com/jo/status/1870000000000000001"
  );
  assert.equal(threadFromUrl("https://www.reddit.com/r/SEO/"), null);
  assert.equal(threadFromUrl("http://x.com/jo/status/123456"), null);
  assert.equal(threadFromUrl("https://evil.example/r/SEO/comments/abc123/"), null);
});

test("guard rails: disclosure, link limits, subreddit rules and X length", () => {
  const brand = leadBrand("agency", { brand: "Acme SEO" });
  const dogfood = leadBrand("dogfood");
  const dog = finishReply("Allow OAI-SearchBot in robots.txt.", { mode: "dogfood", brand: dogfood });
  assert.match(dog, /seofixkit\.com\/tools/);
  assert.match(dog, /Disclosure: I work on SEO Fix Kit\.$/);
  assert.equal(finishReply(dog, { mode: "dogfood", brand: dogfood }), dog, "never added twice");
  assert.doesNotMatch(finishReply("Fix it.", { mode: "dogfood", brand: dogfood, noLinks: true }), /https?:/);
  assert.match(finishReply("Fix it.", { mode: "agency", brand }), /Disclosure: I run Acme SEO\.$/);
  assert.deepEqual(replyWarnings("Fix it. Disclosure: I run Acme SEO.", { source: "reddit", brand }), []);
  const spammy = replyWarnings("DM me! https://a.example https://b.example", { source: "x", brand, noLinks: true });
  assert.equal(spammy.length, 4);
  assert.ok(replyWarnings("x".repeat(300) + " Acme SEO", { source: "x", brand }).some((w) => w.includes("280")));
  assert.ok(selfPromoBanned([{ short_name: "No self-promotion" }]));
  assert.ok(!selfPromoBanned([{ short_name: "Be kind" }]));
  assert.ok(xSearchQuery(Array.from({ length: 40 }, (_, i) => `keyword number ${i}`)).length <= 512);
  assert.equal(DOGFOOD_BRAND.host, "seofixkit.com");
});

test("the forum reply prompt still carries the shared guard rails", () => {
  const { system } = forumReplyPrompt({
    brand: { name: "Acme" },
    facts: "",
    thread: { forum: "Reddit", url: "https://www.reddit.com/r/a/comments/b/", prompts: ["q"] }
  });
  assert.match(system, /states plainly that the writer works for the brand/);
  assert.match(system, /self-promotion rule/);
});

test("free-tool findings cover blocked AI crawlers, noindex and thin raw HTML", () => {
  const findings = toolFindings(
    { status: 200, page: { title: "", metaRobots: "noindex", rawWords: 20, jsonLd: [], canonical: "" } },
    { blockedAnswerBots: [{ agent: "OAI-SearchBot" }] }
  );
  assert.equal(findings.length, 3);
  assert.deepEqual(
    findings.map((item) => item.severity),
    ["critical", "critical", "warning"]
  );
});

test("sources stay off until the owner adds keys, and Reddit also needs the approval switch", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(sourceStatus({})).map(([key, value]) => [key, value.on])), {
    reddit: false,
    x: false,
    manual: true
  });
  assert.equal(sourceStatus({ REDDIT_CLIENT_ID: "a", REDDIT_CLIENT_SECRET: "b" }).reddit.on, false);
  assert.equal(sourceStatus(KEYS).reddit.on, true);
});

test("dogfood is owner-only and agency mode needs Pro or Agency Workspace", async () => {
  const env = worldEnv();
  await assert.rejects(scanLeads(env, AGENCY, "dogfood"), { code: "OWNER_ONLY" });
  await assert.rejects(scanLeads(env, AGENCY, "agency"), { code: "PAID_FEATURE_LOCKED" });
  env.WAITLIST_DB.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: AGENCY.ownerEmail,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: new Date(NOW).toISOString(),
    updated_at: new Date(NOW).toISOString()
  });
  await assert.rejects(saveLeadSettings(env, AGENCY.ownerEmail, "agency", { enabled: true, keywords: ["seo help"] }), {
    code: "NO_BRAND"
  });
  const { fetcher } = vendorStub({ judge: false });
  await saveLeadSettings(env, AGENCY.ownerEmail, "agency", { enabled: true, brand: "Acme SEO", sources: ["reddit"] });
  const scan = await scanLeads(env, AGENCY, "agency", {
    fetcher,
    now: NOW,
    audit,
    isPrivate: async () => false
  });
  assert.equal(scan.leads, 1);
  const overview = await leadOverview(env, AGENCY.ownerEmail, "agency", { now: NOW });
  const [lead] = overview.leads;
  assert.match(lead.draft, /Disclosure: I run Acme SEO\.$/);
  assert.doesNotMatch(lead.draft, /seofixkit\.com/, "agency drafts never point at SEO Fix Kit");
  assert.match(lead.draft, /robots\.txt blocks OAI-SearchBot/);
});

test("a scan finds, scores, dedupes and drafts; nothing is ever posted to Reddit or X", async () => {
  const env = worldEnv({ AI_VISIBILITY_OPENAI_API_KEY: "sk-test" });
  await saveLeadSettings(env, FOUNDER.ownerEmail, "dogfood", { enabled: true, keywords: ["show up in ChatGPT"] });
  const { calls, fetcher } = vendorStub();
  const options = { fetcher, now: NOW, audit, isPrivate: async () => false };
  const first = await scanLeads(env, FOUNDER, "dogfood", options);
  assert.equal(first.fetched, 3);
  assert.equal(first.leads, 2);
  assert.equal(first.skippedLowIntent, 1);
  const overview = await leadOverview(env, FOUNDER.ownerEmail, "dogfood", { now: NOW });
  assert.equal(overview.leads.length, 2);
  const reddit = overview.leads.find((lead) => lead.source === "reddit");
  assert.equal(reddit.siteUrl, "https://sweetcrumbs-bakery.shop/");
  assert.equal(reddit.auditStatus, "done");
  assert.equal(reddit.findings.length, 2);
  assert.equal(reddit.draftStatus, "ready");
  assert.match(reddit.draft, /OAI-SearchBot/);
  assert.match(reddit.draft, /seofixkit\.com\/tools/);
  assert.match(reddit.draft, /Disclosure: I work on SEO Fix Kit\.$/);
  assert.equal(reddit.status, "new");
  const xLead = overview.leads.find((lead) => lead.source === "x");
  assert.equal(xLead.url, "https://x.com/plumbpros/status/1870000000000000001");
  assert.equal(xLead.siteUrl, "https://plumbpros.example/");

  const again = await scanLeads(env, FOUNDER, "dogfood", { ...options, now: NOW + 60_000 });
  assert.equal(again.fresh, 0, "posts seen before are skipped, including the low-intent one");
  assert.equal(again.leads, 0);

  const replied = await updateLead(env, FOUNDER, reddit.id, { status: "replied" });
  assert.equal(replied.status, "replied");
  await assert.rejects(updateLead(env, FOUNDER, reddit.id, { status: "posted" }), { code: "BAD_STATUS" });
  await assert.rejects(updateLead(env, AGENCY, reddit.id, { status: "new" }), { code: "NOT_FOUND" });

  const vendorCalls = calls.filter((call) => /reddit\.com|x\.com|twitter\.com/.test(new URL(call.url).hostname));
  assert.ok(vendorCalls.length > 0);
  for (const call of vendorCalls) {
    if (call.method !== "GET")
      assert.equal(call.url, "https://www.reddit.com/api/v1/access_token", `${call.method} ${call.url}`);
    assert.doesNotMatch(
      call.url,
      /\/api\/(comment|submit|vote|compose|del|editusertext|save)|\/2\/(dm|users\/[^/]+\/(likes|retweets))|\/2\/tweets$/
    );
  }
  const tokenCall = vendorCalls.find((call) => call.method === "POST");
  assert.equal(tokenCall.body, "grant_type=client_credentials");
});

test("daily caps hold back extra leads, and the owner can add a post by hand", async () => {
  const env = worldEnv({ SOCIAL_LEADS_PER_DAY: "1" });
  await saveLeadSettings(env, FOUNDER.ownerEmail, "dogfood", { enabled: true, keywords: ["show up in ChatGPT"] });
  const { fetcher } = vendorStub({ judge: false });
  const options = { fetcher, now: NOW, audit, isPrivate: async () => false };
  const scan = await scanLeads(env, FOUNDER, "dogfood", options);
  assert.equal(scan.leads, 1);
  assert.equal(scan.overDailyCap, 1);
  const added = await addManualLead(
    env,
    FOUNDER,
    "dogfood",
    {
      url: "https://www.reddit.com/r/smallbusiness/comments/zzz999/help/",
      text: "How do I get Google to index my shop? It's at tinyshop.example",
      siteUrl: "tinyshop.example"
    },
    options
  );
  assert.equal(added.duplicate, false);
  assert.equal(added.lead.siteUrl, "https://tinyshop.example/");
  assert.equal(added.lead.draftStatus, "ready");
  assert.match(added.lead.draft, /Disclosure: I work on SEO Fix Kit\./);
  const twice = await addManualLead(
    env,
    FOUNDER,
    "dogfood",
    { url: "https://www.reddit.com/r/smallbusiness/comments/zzz999/help/", text: "same post again here" },
    options
  );
  assert.equal(twice.duplicate, true);
  await assert.rejects(
    addManualLead(env, FOUNDER, "dogfood", { url: "https://example.com/post", text: "hello there" }),
    {
      code: "BAD_THREAD_URL"
    }
  );
});

test("the scheduled scan runs due owners, and a lead stuck in the queue is drafted later", async () => {
  const env = worldEnv({ OWN_BRAND_OWNER_EMAIL: FOUNDER.ownerEmail });
  await saveLeadSettings(env, FOUNDER.ownerEmail, "dogfood", { enabled: true, keywords: ["show up in ChatGPT"] });
  const { fetcher } = vendorStub({ judge: false });
  const sent = [];
  const queued = { ...env, AUDIT_QUEUE: { sendBatch: async (batch) => sent.push(...batch) } };
  const result = await runSocialLeadScans(queued, { fetcher, now: NOW, audit, isPrivate: async () => false });
  assert.equal(result.scanned, 1);
  assert.equal(sent.length, 2);
  assert.ok(sent.every((message) => message.body.kind === "social-lead"));
  const later = await runSocialLeadScans(env, {
    fetcher,
    now: NOW + 45 * 60_000,
    audit,
    isPrivate: async () => false
  });
  assert.equal(later.scanned, 0, "scans wait 4 hours");
  assert.equal(later.drafted, 2);
  assert.equal(await processLead(env, sent[0].body.id, { fetcher, now: NOW + 46 * 60_000 }), null, "drafted once");
});

test("while switched off, the app and API routes answer 404 and the MCP tools are not offered", async () => {
  assert.equal(SOCIAL_LEADS_ENABLED, false);
  const env = worldEnv();
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  for (const [method, path] of [
    ["GET", "/api/social-leads?mode=agency"],
    ["POST", "/api/social-leads/scan"],
    ["GET", "/v1/social-leads"],
    ["PUT", "/v1/social-leads/settings"]
  ])
    assert.equal(
      (await app.fetch(new Request(`https://seofixkit.com${path}`, { method }), env, ctx)).status,
      404,
      `${method} ${path}`
    );
  for (const name of SOCIAL_LEAD_TOOLS) {
    assert.equal(toolsetOf(name), null, name);
    assert.doesNotMatch(MCP_INSTRUCTIONS, new RegExp(name), name);
  }
  assert.equal(Object.keys(OPENAPI.paths).filter((path) => path.includes("social-leads")).length, 0);
  assert.doesNotMatch(ALLOWANCE_COVERS, /social lead/);
});

test("the lead routes list leads for a signed-in owner and refuse dogfood for others", async () => {
  const env = worldEnv();
  const cookieFor = async (email, accessMode) => {
    const token = `session-${crypto.randomUUID()}`;
    env.WAITLIST_DB.insert("beta_sessions", {
      token_hash: await sha256Hex(token),
      owner_email: email,
      access_mode: accessMode,
      created_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 3_600_000).toISOString()
    });
    return `__Host-sfk_session=${token}`;
  };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const handler = socialLeadsHandler({ enabled: true });
  const call = (path, cookie, init = {}) =>
    handler(
      new Request(`https://seofixkit.com${path}`, { ...init, headers: { cookie, ...(init.headers || {}) } }),
      env,
      ctx
    );
  const founder = await cookieFor(FOUNDER.ownerEmail, "founder-override");
  const ok = await call("/api/social-leads?mode=dogfood", founder);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.settings.mode, "dogfood");
  assert.deepEqual(body.counts, { new: 0, replied: 0, dismissed: 0 });
  const other = await cookieFor("someone@example.com", "self-serve");
  assert.equal((await call("/api/social-leads?mode=dogfood", other)).status, 403);
  const locked = await call("/api/social-leads?mode=agency", other);
  assert.equal(locked.status, 200, "the app gets a quiet locked state, not an error in the console");
  assert.equal((await locked.json()).locked, true);
  assert.equal((await call("/v1/social-leads?mode=agency", "")).status, 401);
});

test("no source file holds an endpoint that posts, replies, messages or votes", () => {
  for (const file of [
    "../worker/lib/social-leads.js",
    "../worker/routes/social-leads.js",
    "../shared/social-leads.js"
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /\/api\/(comment|submit|vote|compose|del|editusertext)|\/2\/tweets["`]|\/2\/dm_|retweets|\/likes|publishToChannel|post-publish/,
      file
    );
    const methods = [...source.matchAll(/method:\s*"([A-Z]+)"/g)].map((match) => match[1]);
    assert.ok(
      methods.every((method) => method === "GET" || method === "POST"),
      file
    );
    assert.ok(
      methods.filter((method) => method === "POST").length <= 1,
      `${file}: only the Reddit token request POSTs`
    );
  }
});

test("promo posts and statements score below the bar, and short links are never taken for their site", () => {
  const promo = intentScore({
    body: "Want your site cited by ChatGPT? Here's how we do AEO for clients 👇 #SEO #AEO https://buff.ly/3xYzAbc"
  });
  assert.ok(promo.score < 40, `promo scored ${promo.score}`);
  const statement = intentScore({ body: "SEO and ChatGPT ranking are changing fast. Google search is not dead?" });
  assert.ok(statement.score < 40, `statement scored ${statement.score}`);
  assert.ok(intentScore({ body: "How do I get my site to show up in ChatGPT?" }).score >= 40);
  assert.ok(intentScore({ body: "My bakery isn't ranking on Google at all, what am I missing?" }).score >= 40);
  assert.equal(siteFromText("full post: buff.ly/3xYzAbc", ["https://buff.ly/3xYzAbc", "https://lnkd.in/abc"]), "");
});

test("an agency draft ends with a disclosure even before a name is saved", () => {
  const brand = leadBrand("agency", {});
  assert.equal(disclosureLine("agency", brand), "Disclosure: I do SEO work for clients.");
  const reply = finishReply("Fix the robots.txt rule.", { mode: "agency", brand });
  assert.match(reply, /Disclosure: I do SEO work for clients\.$/);
  assert.ok(replyWarnings(reply, { source: "reddit", brand }).some((w) => w.includes("Add your name or agency")));
});

test("a scan on default settings still records when it ran and what each source did", async () => {
  const env = worldEnv();
  const { fetcher } = vendorStub({ judge: false });
  await scanLeads(env, FOUNDER, "dogfood", { fetcher, now: NOW, audit, isPrivate: async () => false });
  const { settings } = await leadOverview(env, FOUNDER.ownerEmail, "dogfood", { now: NOW });
  assert.equal(settings.lastScanAt, new Date(NOW).toISOString());
  assert.equal(typeof settings.lastScan.fetched, "number");
  assert.ok(settings.lastScan.sources.x !== undefined);
  assert.equal(settings.enabled, false, "a manual scan never switches scheduled scans on");
});

test("X reads are capped per customer each day, so one busy account never stops the others", async () => {
  const env = worldEnv();
  const PRO = { ownerEmail: "pro@example.com", accessMode: "self-serve" };
  const day = new Date(NOW).toISOString().slice(0, 10);
  for (const [who, plan] of [
    [PRO, "proof_monitoring"],
    [AGENCY, "agency_workspace"]
  ]) {
    env.WAITLIST_DB.insert("offer_entitlements", {
      id: `ent-${plan}`,
      owner_email: who.ownerEmail,
      offer_key: plan,
      status: "active",
      source: "dodo_subscription",
      provider: "dodo",
      created_at: new Date(NOW).toISOString(),
      updated_at: new Date(NOW).toISOString()
    });
    await saveLeadSettings(env, who.ownerEmail, "agency", { brand: "Acme SEO", sources: ["x"] });
    env.WAITLIST_DB.insert("social_lead_usage", { day, scope: `${who.ownerEmail}|agency`, kind: "x-post", count: 95 });
  }
  env.WAITLIST_DB.insert("social_lead_usage", { day, scope: "*", kind: "x-post", count: 5000 });
  await saveLeadSettings(env, FOUNDER.ownerEmail, "dogfood", { keywords: ["show up in ChatGPT"], sources: ["x"] });
  const { calls, fetcher } = vendorStub({ judge: false });
  const options = { fetcher, now: NOW, audit, isPrivate: async () => false };
  const xCalls = () => calls.filter((call) => new URL(call.url).hostname === "api.x.com");

  const pro = await scanLeads(env, PRO, "agency", options);
  assert.equal(pro.sources.x, "daily limit reached", "Pro reads 100 posts a day");
  assert.equal(xCalls().length, 0);

  const agency = await scanLeads(env, AGENCY, "agency", options);
  assert.equal(typeof agency.sources.x, "number", "Agency still has 205 of its 300 left");
  assert.equal(new URL(xCalls()[0].url).searchParams.get("max_results"), "100");

  const founder = await scanLeads(env, FOUNDER, "dogfood", options);
  assert.equal(typeof founder.sources.x, "number", "customers' reads never block the owner's own scans");
});

test("the X query asks for first-person problems about search, and drops replies, quotes, reposts and promo", () => {
  const query = xSearchQuery(DEFAULT_KEYWORDS.agency);
  assert.ok(query.length <= 512, `${query.length} characters`);
  assert.match(query, /^\("why is my website not" OR /);
  assert.match(query, /\(seo OR google OR chatgpt/);
  for (const part of ["-is:retweet", "-is:reply", "-is:quote", "-is:nullcast", "lang:en", "-giveaway", "-dm", "-#seo"])
    assert.ok(query.includes(part), part);
  assert.ok(xSearchQuery(DEFAULT_KEYWORDS.dogfood).length <= 512);
  assert.deepEqual(
    currentKeywords("dogfood", [
      "how do I show up in ChatGPT",
      "get my site cited by ChatGPT",
      "AEO help",
      "why isn't my site showing in AI answers",
      "seo audit my site"
    ]),
    DEFAULT_KEYWORDS.dogfood,
    "the old untouched defaults move to the new ones"
  );
  assert.deepEqual(currentKeywords("agency", ["my own phrase"]), ["my own phrase"], "keywords someone typed stay");
});

test("a question used as a headline for a link, or off-topic, scores below the bar; real asks pass", () => {
  const headline = intentScore({
    body: "Why is my website not showing up on Google? Our checker shows whether Google fetched the page or what blocks it. https://example.com/checker"
  });
  assert.ok(headline.score < 40, `headline scored ${headline.score}`);
  const offTopic = intentScore({
    body: "How do I get my business to the next level? Here is what I learned about leadership."
  });
  assert.ok(offTopic.score < 40, `off-topic scored ${offTopic.score}`);
  assert.ok(
    intentScore({
      body: "Why isn't my site showing up on Google? I submitted the sitemap 3 weeks ago https://example.shop"
    }).score >= 40
  );
  assert.ok(
    intentScore({ body: "Can anyone recommend an SEO person for a small plumbing business? Our rankings tanked" })
      .score >= 40
  );
});
