import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import { analyzeLogs } from "../shared/log-file-analysis.js";
import {
  OUTREACH_STATUSES,
  buildLinkOpportunities,
  opportunityScore,
  pitchable,
  serpMovement
} from "../shared/link-opportunities.js";
import { teaseReport } from "../shared/report-teaser.js";
import { app } from "../worker/index.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { rankTrackingForAudit } from "../worker/lib/rank-tracking.js";
import {
  DEFAULT_TEMPLATES,
  FOLLOW_UP_DAYS,
  MAX_FOLLOW_UPS,
  cleanBody,
  fillTemplate,
  followUpPlan,
  followUpSubject,
  mimeMessage,
  pitchVariables,
  templateFor,
  replyFromThread,
  unfilledFields
} from "../shared/outreach-mail.js";
import { BROKEN_CONNECTIONS, connectionBrokenMessage } from "../worker/lib/connection-alerts.js";
import { PAUSED_REASON, runOutreachMail, saveMailConnection, sendOutreach } from "../worker/lib/outreach-mail.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const HOUR = 3_600_000;

const domainArb = fc
  .constantFrom("site.com", "rival.com", "blog.net", "news.org", "tool.io", "reddit.com", "guide.dev", "list.co")
  .map((value) => value);

test("every opportunity is pitchable, new, and never the site, a competitor or a site that already links", () => {
  fc.assert(
    fc.property(
      fc.array(fc.record({ domain: domainArb, linksTo: fc.array(domainArb, { maxLength: 3 }) }), { maxLength: 8 }),
      fc.array(fc.record({ keyword: fc.constantFrom("a", "b", "c"), results: fc.array(domainArb, { maxLength: 5 }) }), {
        maxLength: 4
      }),
      fc.array(fc.record({ host: domainArb, provider: fc.constantFrom("openai", "perplexity") }), { maxLength: 6 }),
      fc.array(domainArb, { maxLength: 3 }),
      fc.array(fc.record({ domain: domainArb, status: fc.constantFrom(...OUTREACH_STATUSES) }), { maxLength: 4 }),
      (gap, serp, citations, existing, outreach) => {
        const result = buildLinkOpportunities({
          site: "https://www.site.com/",
          competitors: ["https://rival.com"],
          linkGap: gap.map((row) => ({ ...row, authority: 40 })),
          existing,
          serp: serp.map((row) => ({
            keyword: row.keyword,
            results: row.results.map((domain, index) => ({ position: index + 1, url: `https://${domain}/x` })),
            aiSources: null
          })),
          aiCitations: citations,
          outreach: outreach.map((row) => ({ prospect_domain: row.domain, status: row.status, updated_at: "t" }))
        });
        const contacted = new Set(outreach.map((row) => row.domain));
        for (const row of result.opportunities) {
          assert.ok(row.domain !== "site.com" && row.domain !== "rival.com" && pitchable(row.domain));
          assert.ok(!existing.includes(row.domain), `${row.domain} already links`);
          assert.ok(!contacted.has(row.domain), `${row.domain} was already contacted`);
          assert.ok(row.score >= 0 && row.score <= 100);
          assert.ok(row.reasons.length >= 1 && row.signals >= 1);
        }
        const scores = result.opportunities.map((row) => row.score);
        assert.deepEqual(
          scores,
          [...scores].sort((a, b) => b - a)
        );
        assert.equal(result.outreach.length, new Set(outreach.map((row) => row.domain)).size);
      }
    )
  );
});

test("the score never drops when a site gains a signal", () => {
  const counts = fc.record({
    competitors: fc.nat(6),
    engines: fc.nat(6),
    keywords: fc.nat(6),
    authority: fc.option(fc.integer({ min: 0, max: 100 }))
  });
  fc.assert(
    fc.property(counts, fc.constantFrom("competitors", "engines", "keywords"), (base, key) => {
      const more = { ...base, [key]: base[key] + 1 };
      assert.ok(opportunityScore(more) >= opportunityScore(base));
      assert.ok(opportunityScore(base) >= 0 && opportunityScore(base) <= 100);
    })
  );
});

test("SERP movement compares the first and latest snapshot, counting out of the top 10 as 11", () => {
  const moves = serpMovement([
    { keyword: "best crm", checkedAt: "2026-11-01", position: 9 },
    { keyword: "best crm", checkedAt: "2026-12-01", position: 3 },
    { keyword: "crm pricing", checkedAt: "2026-12-01", position: 0 },
    { keyword: "crm pricing", checkedAt: "2026-11-01", position: 4 },
    { keyword: "crm api", checkedAt: "2026-12-01", position: 2 }
  ]);
  assert.deepEqual(
    moves.map((row) => [row.keyword, row.position, row.change]),
    [
      ["crm pricing", 0, -7],
      ["best crm", 3, 6],
      ["crm api", 2, 0]
    ]
  );
});

test("server logs yield referring sites, AI referrals and the pages AI crawlers read", () => {
  const log = [
    `1.1.1.1 - - [01/Dec/2026:10:00:00 +0000] "GET /guide HTTP/1.1" 200 10 "https://www.partner.org/post" "Mozilla/5.0"`,
    `1.1.1.1 - - [01/Dec/2026:10:00:01 +0000] "GET /pricing HTTP/1.1" 200 10 "https://site.com/" "Mozilla/5.0"`,
    `1.1.1.1 - - [01/Dec/2026:10:00:02 +0000] "GET /guide HTTP/1.1" 200 10 "https://www.perplexity.ai/search" "Mozilla/5.0"`,
    `2.2.2.2 - - [01/Dec/2026:10:00:03 +0000] "GET /guide HTTP/1.1" 200 10 "-" "Mozilla/5.0 (compatible; ClaudeBot/1.0)"`,
    `2.2.2.2 - - [01/Dec/2026:10:00:04 +0000] "GET /gone HTTP/1.1" 404 10 "-" "Mozilla/5.0 (compatible; ClaudeBot/1.0)"`
  ].join("\n");
  const { links } = analyzeLogs(log, { report: { url: "https://site.com/" } });
  assert.deepEqual(links.referrers, [{ domain: "partner.org", hits: 1, topPath: "/guide" }]);
  assert.deepEqual(links.aiReferrals, [{ engine: "Perplexity", visits: 1 }]);
  assert.deepEqual(links.aiPaths, [{ path: "/guide", hits: 1, bots: ["ClaudeBot"] }]);
});

function memoryBucket() {
  const objects = new Map();
  return {
    objects,
    async get(key) {
      if (!objects.has(key)) return null;
      const text = objects.get(key);
      return { text: async () => text, json: async () => JSON.parse(text) };
    },
    async put(key, value) {
      objects.set(key, String(value));
    },
    async delete() {}
  };
}

async function call(env, path, { method = "GET", body, session } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.7" };
  if (session) headers.cookie = `sfk_beta_session=${session}`;
  if (body !== undefined) headers["content-type"] = typeof body === "string" ? "text/plain" : "application/json";
  const pending = [];
  const response = await app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)
    }),
    env,
    { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} }
  );
  await Promise.all(pending);
  return response;
}

function signIn(db, ownerEmail) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: new Date(Date.now() + DAY).toISOString(),
    last_seen_at: now,
    access_mode: "founder-override"
  });
  return token;
}

test("the link engine joins competitor links, Google results, AI citations, logs and outreach for one site", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const env = { WAITLIST_DB: db, REPORTS: memoryBucket(), SERPER_API_KEY: "key" };
  const now = Date.now();
  const stamp = new Date(now).toISOString();

  const serp = {
    "best crm": ["https://rival.com/crm", "https://www.site.com/crm", "https://reviews.net/best-crm"],
    "crm pricing": ["https://reviews.net/pricing", "https://compare.io/crm"]
  };
  const fetcher = async (_url, init) => {
    const { q } = JSON.parse(String(init.body));
    return Response.json({ organic: serp[q].map((link, index) => ({ link, position: index + 1 })) });
  };
  const job = { owner_email: OWNER, access_mode: "founder-override", target_url: "https://www.site.com/" };
  const tracked = await rankTrackingForAudit(env, job, {
    keywordRows: [{ keyword: "best crm" }, { keyword: "crm pricing" }],
    searchConsoleRows: [],
    competitorUrls: ["https://rival.com/"],
    fetcher,
    now
  });
  assert.equal(tracked.status, "ready");
  assert.equal(db.rows(`SELECT * FROM serp_snapshots`).length, 2, "each results page is kept");
  await rankTrackingForAudit(env, job, {
    keywordRows: [{ keyword: "best crm" }],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher,
    now
  });
  assert.equal(db.rows(`SELECT * FROM serp_snapshots`).length, 2, "a cached results page is not kept twice");

  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: OWNER,
    target_host: "site.com",
    brand_json: "{}",
    competitors_json: JSON.stringify([{ name: "Tracked Rival", url: "https://www.tracked-rival.com/" }]),
    next_run_at: stamp,
    created_at: stamp,
    updated_at: stamp
  });
  for (const [index, provider, hosts] of [
    [0, "openai", ["compare.io", "www.reddit.com"]],
    [1, "perplexity", ["compare.io", "linker.org"]],
    [2, "gemini", ["tracked-rival.com"]]
  ]) {
    db.insert("ai_visibility_samples", {
      run_id: "r1",
      item_index: index,
      site_id: "s1",
      provider,
      prompt: "which crm is best",
      cited_hosts_json: JSON.stringify(hosts),
      created_at: stamp
    });
  }

  const report = {
    id: "rep-link-engine-1",
    url: "https://www.site.com/",
    origin: "https://www.site.com",
    score: 70,
    summary: {},
    findings: [],
    linkProfile: {
      status: "ready",
      target: { domain: "site.com", topReferringDomains: [{ domain: "friend.org", authority: 30 }] },
      competitors: [{ domain: "rival.com" }],
      linkGap: [
        { domain: "reviews.net", authority: 60, linksTo: ["rival.com"] },
        { domain: "friend.org", authority: 30, linksTo: ["rival.com"] },
        { domain: "linker.org", authority: 20, linksTo: ["rival.com"] }
      ]
    }
  };
  db.insert("audit_reports", {
    id: report.id,
    url: report.url,
    origin: report.origin,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "seeded",
    target_host: "www.site.com",
    expires_at: new Date(now + 30 * DAY).toISOString()
  });
  const session = signIn(db, OWNER);

  const log = `1.1.1.1 - - [01/Dec/2026:10:00:00 +0000] "GET /crm HTTP/1.1" 200 10 "https://linker.org/tools" "Mozilla/5.0"
2.2.2.2 - - [01/Dec/2026:10:00:03 +0000] "GET /crm HTTP/1.1" 200 10 "-" "Mozilla/5.0 (compatible; meta-externalagent/1.1)"`;
  assert.equal(
    (await call(env, `/api/reports/${report.id}/log-analysis`, { method: "POST", body: log, session })).status,
    200
  );
  assert.equal(db.rows(`SELECT * FROM log_signals`).length, 1, "log counts are kept, not the log");

  const response = await call(env, `/api/reports/${report.id}/link-opportunities`, { session });
  assert.equal(response.status, 200);
  const { links } = await response.json();
  assert.equal(links.site, "site.com");
  assert.deepEqual(
    links.opportunities.map((row) => [row.domain, row.signals]),
    [
      ["reviews.net", 2],
      ["compare.io", 2]
    ],
    "friend.org already links, linker.org sends visits, reddit cannot be pitched, and a rival the AI tracking names is never a prospect"
  );
  const [top] = links.opportunities;
  assert.deepEqual(top.linksTo, ["rival.com"]);
  assert.deepEqual(
    top.keywords.map((row) => [row.keyword, row.position]),
    [
      ["crm pricing", 1],
      ["best crm", 3]
    ]
  );
  assert.equal(top.pitchUrl, "https://www.site.com/crm");
  assert.deepEqual(links.opportunities[1].engines, ["openai", "perplexity"]);
  assert.equal(links.summary.alreadyLinking, 2);
  assert.deepEqual(links.aiReadPages, [{ path: "/crm", hits: 1, bots: ["Meta-ExternalAgent"] }]);
  assert.equal(links.serpHistory.length, 2);

  const saved = await call(env, `/api/reports/${report.id}/outreach`, {
    method: "PUT",
    session,
    body: { domain: "https://www.reviews.net/best-crm", status: "contacted", note: "Wrote to the editor" }
  });
  assert.equal(saved.status, 200);
  const won = await (
    await call(env, `/api/reports/${report.id}/outreach`, {
      method: "PUT",
      session,
      body: { domain: "reviews.net", status: "won", linkUrl: "https://reviews.net/best-crm" }
    })
  ).json();
  assert.equal(won.outreach.status, "won");
  assert.equal(won.outreach.note, "Wrote to the editor", "a later step keeps the earlier note");
  assert.ok(won.outreach.contactedAt && won.outreach.wonAt);
  const bad = await call(env, `/api/reports/${report.id}/outreach`, {
    method: "PUT",
    session,
    body: { domain: "reviews.net", status: "maybe" }
  });
  assert.equal(bad.status, 400);

  const after = (await (await call(env, `/api/reports/${report.id}/link-opportunities`, { session })).json()).links;
  assert.deepEqual(
    after.opportunities.map((row) => row.domain),
    ["compare.io"]
  );
  assert.deepEqual(
    after.outreach.map((row) => [row.domain, row.status]),
    [["reviews.net", "won"]]
  );
  assert.equal(after.summary.outreach.won, 1);

  const stranger = signIn(db, "stranger@example.org");
  assert.equal((await call(env, `/api/reports/${report.id}/link-opportunities`, { session: stranger })).status, 404);
  assert.equal((await call(env, `/v1/audits/${report.id}/link-opportunities`)).status, 401);
});

test("an unpaid report counts link opportunities without naming a single site", () => {
  const report = {
    url: "https://site.com/",
    findings: [],
    summary: {},
    linkProfile: {
      status: "ready",
      target: { domain: "site.com", authority: 20, referringDomains: 4, topReferringDomains: [] },
      competitors: [{ domain: "rival.com" }],
      linkGap: [{ domain: "reviews.net", authority: 50, linksTo: ["rival.com"] }]
    },
    rankTracking: {
      status: "ready",
      competitors: ["rival.com"],
      summary: { tracked: 1, top3: 0, top10: 0 },
      keywords: [
        {
          keyword: "best crm",
          top: [
            { position: 1, domain: "reviews.net" },
            { position: 2, domain: "compare.io" },
            { position: 3, domain: "rival.com" }
          ],
          aiOverview: null
        }
      ]
    }
  };
  const teaser = teaseReport(report);
  assert.deepEqual(teaser.linkOpportunities, { status: "locked", found: 2, multiSignal: 1 });
  const json = JSON.stringify(teaser.linkOpportunities);
  for (const domain of ["reviews.net", "compare.io"]) assert.ok(!json.includes(domain));
});

test("outreach mail: MIME is safe, follow-ups wait in order, and a reply from anyone else stops them", () => {
  const raw = mimeMessage({
    from: "me@site.com",
    to: "ed@blog.net\r\nBcc: victim@x.com",
    subject: "Hello\r\nBcc: x@y.z",
    body: "Hi"
  });
  const headers = raw.split("\r\n\r\n")[0];
  assert.ok(!/^Bcc:/im.test(headers), "a newline in a header can't inject another header");
  assert.match(mimeMessage({ to: "a@b.co", subject: "Café", body: "x" }), /Subject: =\?UTF-8\?B\?/);
  fc.assert(
    fc.property(
      fc.array(
        fc.record({ days: fc.constantFrom(...FOLLOW_UP_DAYS), body: fc.string({ minLength: 1, maxLength: 40 }) }),
        {
          maxLength: 4
        }
      ),
      (rows) => {
        const result = followUpPlan(rows, "2026-12-01T00:00:00.000Z");
        if (!result.ok) return assert.ok(rows.slice(0, MAX_FOLLOW_UPS).some((row) => !cleanBody(row.body)));
        assert.ok(result.plan.length <= MAX_FOLLOW_UPS);
        let last = Date.parse("2026-12-01T00:00:00.000Z");
        for (const step of result.plan) {
          assert.ok(Date.parse(step.sendAt) > last);
          last = Date.parse(step.sendAt);
        }
      }
    )
  );
  assert.equal(followUpPlan([{ days: 1, body: "x" }], "2026-12-01T00:00:00.000Z").ok, false);
  assert.equal(replyFromThread([{ from: "Me <ME@site.com>" }], "me@site.com"), null);
  assert.equal(replyFromThread([{ from: "Mailer-Daemon <mailer-daemon@googlemail.com>" }], "me@site.com"), null);
  assert.ok(replyFromThread([{ from: "me@site.com" }, { from: "Ed <ed@blog.net>" }], "me@site.com"));
  const filled = fillTemplate(
    DEFAULT_TEMPLATES[0].body,
    pitchVariables({ domain: "blog.net", linksTo: ["rival.com"] }, { site: "site.com" })
  );
  assert.deepEqual(unfilledFields(filled), ["my_name"], "the sender's name is left for them to fill in");
  assert.equal(followUpSubject("Re: hi"), "Re: hi");
});

const subscribe = (db, owner) =>
  db.insert("offer_entitlements", {
    id: `ent-${owner}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z"
  });

test("outreach sends from the connected Gmail, schedules follow-ups, then cancels them when the prospect replies", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const calls = [];
  let replied = false;
  const fetcher = async (url, init = {}) => {
    calls.push([String(url), init]);
    if (String(url).endsWith("/token")) return Response.json({ access_token: "token" });
    if (String(url).endsWith("/messages/send")) return Response.json({ id: `m${calls.length}`, threadId: "t1" });
    if (String(url).includes("/threads/t1")) {
      const headers = [{ name: "From", value: "me@site.com" }];
      return Response.json({
        messages: [
          { payload: { headers } },
          ...(replied
            ? [{ snippet: "Sure, happy to add it.", payload: { headers: [{ name: "From", value: "ed@blog.net" }] } }]
            : [])
        ]
      });
    }
    return new Response("{}", { status: 404 });
  };
  assert.deepEqual(
    (
      await sendOutreach(
        env,
        OWNER,
        "site.com",
        { domain: "blog.net", to: "ed@blog.net", subject: "Hi", body: "Hello" },
        { fetcher }
      )
    ).code,
    "MAILBOX_NOT_CONNECTED"
  );
  await saveMailConnection(env, OWNER, "google", { refreshToken: "refresh", email: "me@site.com", canRead: true });
  subscribe(db, OWNER);
  const blank = await sendOutreach(
    env,
    OWNER,
    "site.com",
    { domain: "blog.net", to: "ed@blog.net", subject: "Hi", body: "Hi {first_name}" },
    { fetcher }
  );
  assert.match(blank.error, /\{first_name\}/);
  const now = Date.parse("2026-12-01T10:00:00.000Z");
  const sent = await sendOutreach(
    env,
    OWNER,
    "site.com",
    {
      domain: "blog.net",
      to: "ed@blog.net",
      subject: "Hi",
      body: "Hello",
      followUps: [
        { days: 3, body: "Bump" },
        { days: 5, body: "Last" }
      ]
    },
    { fetcher, now }
  );
  assert.equal(sent.ok, true);
  assert.equal(sent.sent.followUps, 2);
  const raw = JSON.parse(String(calls.find(([url]) => url.endsWith("/messages/send"))[1].body)).raw;
  assert.match(Buffer.from(raw, "base64url").toString(), /To: ed@blog\.net/);
  const again = await sendOutreach(
    env,
    OWNER,
    "site.com",
    { domain: "blog.net", to: "ed@blog.net", subject: "Hi", body: "Hello" },
    { fetcher, now }
  );
  assert.equal(again.status, 409, "the same prospect is never emailed twice from here");
  const prospect = await db
    .prepare(`SELECT status, contact_email FROM outreach_prospects WHERE prospect_domain = 'blog.net'`)
    .first();
  assert.deepEqual({ ...prospect }, { status: "contacted", contact_email: "ed@blog.net" });

  const early = await runOutreachMail(env, { fetcher, now: now + DAY });
  assert.deepEqual(early, { sent: 0, replies: 0 });
  const due = await runOutreachMail(env, { fetcher, now: now + 3 * DAY + 1000 });
  assert.equal(due.sent, 1, "the first follow-up goes on day 3, in the same thread");
  const followUp = JSON.parse(String(calls.filter(([url]) => url.endsWith("/messages/send")).at(-1)[1].body));
  assert.equal(followUp.threadId, "t1");
  const firstId = Buffer.from(raw, "base64url")
    .toString()
    .match(/Message-ID: (<[^>]+@site\.com>)/)?.[1];
  assert.ok(firstId, "the first email carries its own Message-ID");
  const followUpRaw = Buffer.from(followUp.raw, "base64url").toString();
  assert.ok(followUpRaw.includes(`In-Reply-To: ${firstId}`), "the follow-up replies to the first email");
  assert.ok(followUpRaw.includes(`References: ${firstId}`));
  replied = true;
  const reply = await runOutreachMail(env, { fetcher, now: now + 9 * DAY });
  assert.deepEqual(reply, { sent: 0, replies: 1 });
  const rows = await db.prepare(`SELECT step, status FROM outreach_messages ORDER BY step`).all();
  assert.deepEqual(
    rows.results.map((row) => [row.step, row.status]),
    [
      [0, "sent"],
      [1, "sent"],
      [2, "cancelled"]
    ]
  );
  const after = await db
    .prepare(`SELECT status, reply_kind, reply_snippet FROM outreach_prospects WHERE prospect_domain = 'blog.net'`)
    .first();
  assert.deepEqual({ ...after }, { status: "replied", reply_kind: "yes", reply_snippet: "Sure, happy to add it." });
});

test("Outlook follow-ups reply in the first email's conversation, so a reply to follow-up 1 stops follow-up 2", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    MAIL_MICROSOFT_CLIENT_ID: "id",
    MAIL_MICROSOFT_CLIENT_SECRET: "secret"
  };
  const posts = [];
  const conversation = [];
  let drafts = 0;
  const fetcher = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith("/token")) return Response.json({ access_token: "token", refresh_token: "r" });
    if (target.includes("/messages?$filter=")) {
      return Response.json({ value: target.includes("conv1") ? conversation : [] });
    }
    if (init.method === "POST")
      posts.push([target, init.headers?.prefer || "", init.body ? JSON.parse(init.body) : null]);
    if (target.endsWith("/me/messages")) {
      drafts += 1;
      return Response.json({
        id: `draft${drafts}`,
        conversationId: `conv${drafts}`,
        internetMessageId: `<m${drafts}@out>`
      });
    }
    if (target.endsWith("/createReply")) {
      drafts += 1;
      return Response.json({ id: `reply${drafts}`, conversationId: "conv1", internetMessageId: `<m${drafts}@out>` });
    }
    if (target.endsWith("/send")) {
      conversation.push({ from: { emailAddress: { address: "me@site.com" } }, subject: "Hi", bodyPreview: "x" });
      return new Response(null, { status: 202 });
    }
    return new Response("{}", { status: 404 });
  };
  await saveMailConnection(env, OWNER, "microsoft", { refreshToken: "r", email: "me@site.com", canRead: true });
  subscribe(db, OWNER);
  const now = Date.parse("2026-12-01T10:00:00.000Z");
  const sent = await sendOutreach(
    env,
    OWNER,
    "site.com",
    {
      domain: "blog.net",
      to: "ed@blog.net",
      subject: "Hi",
      body: "Hello",
      followUps: [
        { days: 3, body: "Bump" },
        { days: 5, body: "Last" }
      ]
    },
    { fetcher, now }
  );
  assert.equal(sent.ok, true);
  assert.equal(posts[0][1], 'IdType="ImmutableId"', "the first email keeps an id that survives the move to Sent");
  const first = await db
    .prepare(`SELECT provider_message_id, rfc_message_id FROM outreach_messages WHERE step = 0`)
    .first();
  assert.deepEqual({ ...first }, { provider_message_id: "draft1", rfc_message_id: "<m1@out>" });

  assert.equal((await runOutreachMail(env, { fetcher, now: now + 3 * DAY + 1000 })).sent, 1);
  const reply = posts.find(([target]) => target.endsWith("/messages/draft1/createReply"));
  assert.ok(reply, "follow-up 1 is a reply to the first email");
  assert.deepEqual(reply[2].message.toRecipients, [{ emailAddress: { address: "ed@blog.net" } }]);
  assert.equal(reply[2].message.body.content, "Bump");
  assert.equal(posts.filter(([target]) => target.endsWith("/me/messages")).length, 1, "no new conversation");
  const followUp = await db
    .prepare(`SELECT thread_id, provider_message_id FROM outreach_messages WHERE step = 1`)
    .first();
  assert.deepEqual({ ...followUp }, { thread_id: "conv1", provider_message_id: "reply2" });

  conversation.push({ from: { emailAddress: { address: "ed@blog.net" } }, subject: "RE: Hi", bodyPreview: "Sure!" });
  const later = await runOutreachMail(env, { fetcher, now: now + 8 * DAY + 1000 });
  assert.deepEqual(later, { sent: 0, replies: 1 });
  const rows = await db.prepare(`SELECT step, status FROM outreach_messages ORDER BY step`).all();
  assert.deepEqual(
    rows.results.map((row) => [row.step, row.status]),
    [
      [0, "sent"],
      [1, "sent"],
      [2, "cancelled"]
    ]
  );
  assert.equal((await db.prepare(`SELECT status FROM outreach_prospects`).first()).status, "replied");
});

test("a follow-up that landed in its own conversation is still checked for a reply before the next one", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url") };
  await saveMailConnection(env, OWNER, "microsoft", { refreshToken: "r", email: "me@site.com", canRead: true });
  subscribe(db, OWNER);
  const now = Date.parse("2026-12-10T10:00:00.000Z");
  db.insert("outreach_prospects", {
    owner_email: OWNER,
    site_domain: "site.com",
    prospect_domain: "blog.net",
    status: "contacted",
    note: "",
    link_url: "",
    contacted_at: iso(now - 8 * DAY),
    created_at: iso(now - 8 * DAY),
    updated_at: iso(now - 8 * DAY)
  });
  const row = (id, step, status, thread, sendAt) => ({
    id,
    owner_email: OWNER,
    site_domain: "site.com",
    prospect_domain: "blog.net",
    to_email: "ed@blog.net",
    subject: "Hi",
    body: "Hello",
    step,
    provider: "microsoft",
    provider_message_id: `${id}-old`,
    thread_id: thread,
    status,
    send_at: sendAt,
    sent_at: status === "sent" ? sendAt : null,
    created_at: iso(now - 8 * DAY)
  });
  db.insert("outreach_messages", row("a", 0, "sent", "conv1", iso(now - 8 * DAY)));
  db.insert("outreach_messages", row("b", 1, "sent", "conv2", iso(now - 5 * DAY)));
  db.insert("outreach_messages", row("c", 2, "scheduled", "conv1", iso(now - 1000)));
  const sends = [];
  const fetcher = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith("/token")) return Response.json({ access_token: "token", refresh_token: "r" });
    if (target.includes("/messages?$filter=")) {
      const mine = { from: { emailAddress: { address: "me@site.com" } }, subject: "Hi", bodyPreview: "x" };
      const theirs = { from: { emailAddress: { address: "ed@blog.net" } }, subject: "RE: Hi", bodyPreview: "Yes" };
      return Response.json({ value: target.includes("conv2") ? [mine, theirs] : [mine] });
    }
    if (init.method === "POST") sends.push(target);
    return Response.json({ id: "x", conversationId: "conv9" });
  };
  const result = await runOutreachMail(env, { fetcher, now });
  assert.equal(result.sent, 0);
  assert.equal(result.replies >= 1, true);
  assert.deepEqual(sends, []);
  assert.equal((await db.prepare(`SELECT status FROM outreach_messages WHERE id = 'c'`).first()).status, "cancelled");
});

test("follow-ups are fair across mailboxes, check for a reply first, and a broken mailbox raises an alert", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const now = Date.parse("2026-12-10T10:00:00.000Z");
  const iso = (offset) => new Date(now + offset).toISOString();
  const BROKEN = "broken@example.com";
  const CAPPED = "capped@example.com";
  const FINE = "fine@example.com";
  for (const owner of [BROKEN, CAPPED, FINE]) {
    await saveMailConnection(env, owner, "google", { refreshToken: `r-${owner}`, email: owner, canRead: true });
    subscribe(db, owner);
  }
  await db
    .prepare(
      `UPDATE mail_connections SET status = 'needs_reconnect', last_error = 'Revoked.', updated_at = ? WHERE owner_email = ?`
    )
    .bind(iso(-DAY), BROKEN)
    .run();
  let id = 0;
  const add = async (owner, prospect, fields) => {
    id += 1;
    await db
      .prepare(
        `INSERT INTO outreach_messages (id, owner_email, site_domain, prospect_domain, to_email, subject, body, step,
          provider, thread_id, status, send_at, sent_at, created_at) VALUES (?, ?, 'site.com', ?, ?, 'Hi', 'Bump', ?,
          'google', ?, ?, ?, ?, ?)`
      )
      .bind(
        `m${id}`,
        owner,
        prospect,
        `ed@${prospect}`,
        fields.step,
        `t-${prospect}`,
        fields.status,
        fields.sendAt,
        fields.sentAt || null,
        iso(-5 * DAY)
      )
      .run();
  };
  const prospect = (owner, domain) =>
    db
      .prepare(
        `INSERT INTO outreach_prospects (owner_email, site_domain, prospect_domain, status, created_at, updated_at)
          VALUES (?, 'site.com', ?, 'contacted', ?, ?)`
      )
      .bind(owner, domain, iso(-5 * DAY), iso(-5 * DAY))
      .run();
  for (let i = 0; i < 60; i += 1) {
    await prospect(BROKEN, `b${i}.net`);
    await add(BROKEN, `b${i}.net`, { step: 1, status: "scheduled", sendAt: iso(-2 * DAY - i) });
  }
  for (let i = 0; i < 40; i += 1)
    await add(CAPPED, `sent${i}.net`, {
      step: 0,
      status: "sent",
      sendAt: iso(-HOUR * 20),
      sentAt: iso(-HOUR * 20 + i)
    });
  for (let i = 0; i < 5; i += 1) {
    await prospect(CAPPED, `c${i}.net`);
    await add(CAPPED, `c${i}.net`, { step: 1, status: "scheduled", sendAt: iso(-DAY - i) });
  }
  for (const domain of ["quiet.net", "answered.net"]) {
    await prospect(FINE, domain);
    await add(FINE, domain, { step: 0, status: "sent", sendAt: iso(-3 * DAY), sentAt: iso(-3 * DAY) });
    await add(FINE, domain, { step: 1, status: "scheduled", sendAt: iso(-HOUR) });
  }
  const sends = [];
  const fetcher = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith("/token")) return Response.json({ access_token: "token" });
    if (target.endsWith("/messages/send")) {
      sends.push(JSON.parse(String(init.body)).threadId);
      return Response.json({ id: `s${sends.length}`, threadId: "x" });
    }
    const thread = target.match(/\/threads\/(t-[^?]+)/)?.[1];
    if (thread) {
      const from = thread === "t-answered.net" ? "ed@answered.net" : FINE;
      return Response.json({ messages: [{ payload: { headers: [{ name: "From", value: from }] } }] });
    }
    return new Response("{}", { status: 404 });
  };
  const result = await runOutreachMail(env, { fetcher, now });
  assert.deepEqual(sends, ["t-quiet.net"], "the healthy mailbox sends even behind 60 older broken rows");
  assert.ok(result.replies >= 1);
  const answered = await db
    .prepare(`SELECT status, error FROM outreach_messages WHERE prospect_domain = 'answered.net' AND step = 1`)
    .first();
  assert.deepEqual(
    { ...answered },
    { status: "cancelled", error: "They replied." },
    "a reply found just before sending stops it"
  );
  const paused = await db
    .prepare(`SELECT COUNT(*) AS n FROM outreach_messages WHERE owner_email = ? AND status = 'scheduled' AND error = ?`)
    .bind(BROKEN, PAUSED_REASON)
    .first();
  assert.equal(paused.n, 60, "a broken mailbox's follow-ups wait with a reason instead of blocking others");
  const capped = await db
    .prepare(
      `SELECT MIN(send_at) AS next, COUNT(*) AS n FROM outreach_messages WHERE owner_email = ? AND status = 'scheduled'`
    )
    .bind(CAPPED)
    .first();
  assert.equal(capped.n, 5);
  assert.ok(capped.next > iso(0), "capped rows move to when a slot frees, so they stop filling the batch");

  await saveMailConnection(env, BROKEN, "google", { refreshToken: "new", email: BROKEN, canRead: true });
  const resumed = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM outreach_messages WHERE owner_email = ? AND status = 'scheduled' AND error IS NULL`
    )
    .bind(BROKEN)
    .first();
  assert.equal(resumed.n, 60, "reconnecting picks the paused follow-ups back up");
  await runOutreachMail(env, { fetcher, now: now + 20 * DAY });
  const stale = await db
    .prepare(`SELECT COUNT(*) AS n FROM outreach_messages WHERE status = 'cancelled' AND error LIKE 'Too late%'`)
    .first();
  assert.ok(stale.n >= 60, "follow-ups weeks overdue are dropped rather than sent late");

  const mailbox = BROKEN_CONNECTIONS.find((row) => row.table === "mail_connections");
  const message = connectionBrokenMessage(mailbox, "Revoked.", { appOrigin: "https://seofixkit.com" });
  assert.match(message.subject, /outreach mailbox disconnected/i);
  assert.match(message.text, /follow-ups wait/);
  assert.match(message.text, /https:\/\/seofixkit\.com\/beta\/reports/);
});

test("outreach checks the address's mail server first, and a bounce stops the follow-ups", async () => {
  const { threadOutcome } = await import("../shared/outreach-mail.js");
  const { mailDomainProblem } = await import("../worker/lib/outreach-mail.js");
  assert.equal(
    threadOutcome([{ from: "me@site.com" }, { from: "Mail Delivery <mailer-daemon@googlemail.com>" }], "me@site.com"),
    "bounced"
  );
  assert.equal(
    threadOutcome([{ from: "mailer-daemon@x.com" }, { from: "Ed <ed@blog.net>" }], "me@site.com"),
    "replied"
  );
  assert.equal(threadOutcome([{ from: "me@site.com" }], "me@site.com"), "");

  const dns = (answers) => async (url) => {
    const params = new URL(String(url)).searchParams;
    const answer = answers[`${params.get("name")} ${params.get("type")}`];
    return answer ? Response.json(answer) : new Response("{}", { status: 500 });
  };
  const zones = {
    "gone.example MX": { Status: 3 },
    "nullmx.example MX": { Status: 0, Answer: [{ type: 15, data: "0 ." }] },
    "nomail.example MX": { Status: 0 },
    "nomail.example A": { Status: 0 },
    "apex.example MX": { Status: 0 },
    "apex.example A": { Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] },
    "blog.net MX": { Status: 0, Answer: [{ type: 15, data: "10 mx.blog.net." }] }
  };
  assert.match(await mailDomainProblem("a@gone.example", dns(zones)), /doesn't exist/);
  assert.match(await mailDomainProblem("a@nullmx.example", dns(zones)), /accepts no email/);
  assert.match(await mailDomainProblem("a@nomail.example", dns(zones)), /no mail server/);
  assert.match(await mailDomainProblem("a@mailinator.com", dns(zones)), /throwaway/);
  assert.equal(await mailDomainProblem("a@apex.example", dns(zones)), "", "an A record can take mail");
  assert.equal(await mailDomainProblem("a@blog.net", dns(zones)), "");
  assert.equal(await mailDomainProblem("a@unknown.example", dns(zones)), "", "a failed lookup never blocks a send");

  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  let bounced = false;
  let sends = 0;
  const fetcher = async (url, init = {}) => {
    const text = String(url);
    if (text.startsWith("https://cloudflare-dns.com/")) return dns(zones)(url, init);
    if (text.endsWith("/token")) return Response.json({ access_token: "token" });
    if (text.endsWith("/messages/send")) {
      sends += 1;
      return Response.json({ id: `m${sends}`, threadId: `t${sends}` });
    }
    if (text.includes("/threads/t1")) {
      return Response.json({
        messages: [
          { payload: { headers: [{ name: "From", value: "me@site.com" }] } },
          ...(bounced
            ? [{ payload: { headers: [{ name: "From", value: "MAILER-DAEMON <mailer-daemon@googlemail.com>" }] } }]
            : [])
        ]
      });
    }
    return new Response("{}", { status: 404 });
  };
  await saveMailConnection(env, OWNER, "google", { refreshToken: "refresh", email: "me@site.com", canRead: true });
  subscribe(db, OWNER);
  const now = Date.parse("2026-12-01T10:00:00.000Z");
  const input = (to) => ({
    domain: "blog.net",
    to,
    subject: "Hi",
    body: "Hello",
    followUps: [{ days: 3, body: "Bump" }]
  });
  const dead = await sendOutreach(
    env,
    OWNER,
    "site.com",
    { ...input("ed@gone.example"), domain: "gone.example" },
    { fetcher, now }
  );
  assert.equal(dead.code, "UNDELIVERABLE");
  assert.equal(sends, 0);
  assert.equal((await sendOutreach(env, OWNER, "site.com", input("ed@blog.net"), { fetcher, now })).ok, true);
  bounced = true;
  await runOutreachMail(env, { fetcher, now: now + DAY });
  const rows = await db
    .prepare(`SELECT step, status, error FROM outreach_messages WHERE prospect_domain = 'blog.net' ORDER BY step`)
    .all();
  assert.deepEqual(
    rows.results.map((row) => row.status),
    ["failed", "cancelled"]
  );
  assert.equal(rows.results[0].error, rows.results[1].error);
  const { outreachMessagesFor } = await import("../worker/lib/outreach-mail.js");
  assert.equal((await outreachMessagesFor(env, OWNER, "site.com")).find((row) => row.step === 0).status, "bounced");
  assert.match(rows.results[1].error, /bounced/);
  await runOutreachMail(env, { fetcher, now: now + 4 * DAY });
  assert.equal(sends, 1, "no follow-up goes to a bounced address");
  const again = await sendOutreach(env, OWNER, "site.com", input("ed@blog.net"), { fetcher, now: now + 4 * DAY });
  assert.match(again.error, /bounced before/);
  const other = await sendOutreach(env, OWNER, "site.com", input("editor@blog.net"), { fetcher, now: now + 4 * DAY });
  assert.equal(other.ok, true, "another address at the same site can be tried");
});

test("won links are re-checked weekly and a removed one alerts once", async () => {
  const { lostWonLinks, watchWonLinks, buildLostLinkEmail } = await import("../worker/lib/won-link-watch.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  subscribe(db, OWNER);
  const row = (domain, status, linkStatus, checkedAt) => ({
    owner_email: OWNER,
    site_domain: "site.com",
    prospect_domain: domain,
    status,
    link_url: `https://${domain}/post`,
    link_status: linkStatus,
    link_checked_at: checkedAt,
    contact_email: `ed@${domain}`,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z"
  });
  db.insert("outreach_prospects", row("kept.net", "won", "live", "2026-11-20T00:00:00.000Z"));
  db.insert("outreach_prospects", row("gone.net", "won", "live", "2026-11-20T00:00:00.000Z"));
  db.insert("outreach_prospects", row("down.net", "won", "live", "2026-11-20T00:00:00.000Z"));
  const pages = {
    "https://kept.net/post": '<a href="https://site.com/">Site</a>',
    "https://gone.net/post": "<p>No link here any more</p>"
  };
  const fetcher = async (url) => {
    const text = String(url);
    if (text.endsWith("/robots.txt")) return new Response("", { status: 404 });
    if (text.startsWith("https://down.net/")) return new Response("", { status: 503 });
    return new Response(pages[text] || "", {
      status: pages[text] ? 200 : 404,
      headers: { "content-type": "text/html" }
    });
  };
  const options = { fetcher, privateAddressResolver: async () => false };
  const now = Date.parse("2026-12-01T00:00:00.000Z");
  assert.deepEqual(await watchWonLinks(env, { now, ...options }), { sites: 1, lost: 1 });
  const statuses = await db
    .prepare(`SELECT prospect_domain, link_status FROM outreach_prospects ORDER BY prospect_domain`)
    .all();
  assert.deepEqual(
    statuses.results.map((item) => [item.prospect_domain, item.link_status]),
    [
      ["down.net", "unreachable"],
      ["gone.net", "missing"],
      ["kept.net", "live"]
    ]
  );
  assert.deepEqual(
    await watchWonLinks(env, { now: now + DAY, ...options }),
    { sites: 0, lost: 0 },
    "weekly, not daily"
  );
  assert.deepEqual(await watchWonLinks(env, { now: now + 8 * DAY, ...options }), { sites: 1, lost: 0 }, "alerts once");

  const busy = createTestD1();
  subscribe(busy, OWNER);
  for (let index = 0; index < 31; index += 1) {
    busy.insert("outreach_prospects", {
      ...row(`blog${index}.net`, "won", "live", ""),
      link_url: `https://blog${index}.net/post`,
      link_checked_at: null
    });
  }
  const fetched = [];
  const counting = async (url) => {
    const text = String(url);
    if (!text.endsWith("/robots.txt")) fetched.push(text);
    return text.endsWith("/robots.txt")
      ? new Response("", { status: 404 })
      : new Response('<a href="https://site.com/">Site</a>', { status: 200, headers: { "content-type": "text/html" } });
  };
  const busyEnv = { WAITLIST_DB: busy };
  const busyOptions = { fetcher: counting, privateAddressResolver: async () => false };
  await watchWonLinks(busyEnv, { now, ...busyOptions });
  assert.equal(fetched.length, 30, "30 links a run");
  await watchWonLinks(busyEnv, { now: now + 15 * 60_000, ...busyOptions });
  assert.equal(fetched.length, 31, "the next run checks only the link left over");
  assert.equal(new Set(fetched).size, 31);
  await watchWonLinks(busyEnv, { now: now + 30 * 60_000, ...busyOptions });
  assert.equal(fetched.length, 31, "then the site waits a week");

  const lost = lostWonLinks(
    [{ prospect_domain: "a.net", link_status: "live", contact_email: "ed@a.net" }],
    [{ domain: "a.net", linkUrl: "https://a.net/p", status: "nofollow" }]
  );
  assert.equal(lost[0].label, "Live, nofollow");
  const email = buildLostLinkEmail("site.com", lost, {
    appOrigin: "https://seofixkit.com",
    unsubscribeUrl: "https://u"
  });
  assert.equal(email.subject, "A link you won on a.net is gone");
  const chat = alertParts("link.lost", {
    site: { host: "site.com" },
    links: [{ domain: "a.net", page: "https://a.net/p", reason: "nofollow" }]
  });
  assert.match(chat.body, /a\.net: now nofollow/);
});

test("profile lost links alert strong new losses once, capped weekly, email behind its switch", async () => {
  const { alertProfileLostLinks } = await import("../worker/lib/profile-lost-links.js");
  const { profileLostLinks } = await import("../shared/profile-lost-links.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const profile = (lost) => ({
    status: "ready",
    backlinks: {
      links: [10, 20, 30, 40, 50].map((authority) => ({ source: `https://keep${authority}.net/p`, authority })),
      lostLinks: lost.map(([source, authority]) => ({ source, authority, reason: "link-removed" })),
      nofollowedLinks: []
    }
  });
  const weak = profileLostLinks(profile([["https://weak.net/a", 5]]));
  assert.equal(weak.floor, 30);
  assert.equal(weak.links.length, 0, "below the median is not alerted");

  const now = Date.parse("2026-12-01T00:00:00.000Z");
  assert.deepEqual(
    await alertProfileLostLinks(env, OWNER, "www.site.com", profile([["https://old.net/a", 60]]), { now }),
    [],
    "the first audit only records what's already lost"
  );
  assert.equal(sent.length, 0);

  const many = [["https://old.net/a", 60]];
  for (let index = 0; index < 12; index += 1) many.push([`https://new${index}.net/a`, 70 + index]);
  const first = await alertProfileLostLinks(env, OWNER, "site.com", profile(many), { now: now + DAY });
  assert.equal(first.length, 10, "capped at 10 a week");
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject ?? JSON.stringify(sent[0]), /site\.com lost 10 strong links/);
  assert.deepEqual(
    await alertProfileLostLinks(env, OWNER, "site.com", profile(many), { now: now + 2 * DAY }),
    [],
    "already-alerted links never alert again, and held-back ones wait for next week's slots"
  );

  await db.prepare(`UPDATE email_preferences SET lost_link_emails = 'off' WHERE owner_email = ?`).bind(OWNER).run();
  const later = await alertProfileLostLinks(env, OWNER, "site.com", profile([...many, ["https://fresh.net/a", 90]]), {
    now: now + 9 * DAY
  });
  assert.deepEqual(
    later.map((link) => link.domain),
    ["fresh.net", "new1.net", "new0.net"],
    "the two held back over the cap go out the next week, strongest first"
  );
  assert.equal(sent.length, 1, "email follows the Lost links switch");
  assert.deepEqual(
    await alertProfileLostLinks(env, OWNER, "site.com", profile([...many, ["https://fresh.net/a", 90]]), {
      now: now + 20 * DAY
    }),
    []
  );
});

test("a site with no lost links on its first checks still alerts its first real loss", async () => {
  const { alertProfileLostLinks } = await import("../worker/lib/profile-lost-links.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const profile = (lost) => ({
    status: "ready",
    backlinks: {
      links: [10, 20, 30, 40, 50].map((authority) => ({ source: `https://keep${authority}.net/p`, authority })),
      lostLinks: lost.map(([source, authority]) => ({ source, authority, reason: "link-removed" })),
      nofollowedLinks: []
    }
  });
  const now = Date.parse("2026-12-01T00:00:00.000Z");
  for (let week = 0; week < 4; week += 1)
    assert.deepEqual(
      await alertProfileLostLinks(env, OWNER, "clean.com", profile([]), { now: now + week * 7 * DAY }),
      []
    );
  const lost = await alertProfileLostLinks(env, OWNER, "clean.com", profile([["https://bigpaper.com/review", 90]]), {
    now: now + 28 * DAY
  });
  assert.deepEqual(
    lost.map((link) => link.page),
    ["https://bigpaper.com/review"]
  );
});

test("profile lost-link alerts read as the site's lost links in chat and push", async () => {
  const { alertParts } = await import("../worker/lib/slack.js");
  const chat = alertParts("link.lost", {
    source: "profile",
    site: { host: "site.com" },
    links: [{ domain: "news.net", page: "https://news.net/p", reason: "now-nofollow" }]
  });
  assert.equal(chat.header, "site.com lost a strong link from news.net");
  assert.match(chat.body, /news\.net: link made nofollow/);
  assert.doesNotMatch(chat.header, /you won/);
});

test("new links alert strong new ones once, capped weekly, with every channel and the email behind its switches", async () => {
  const { alertProfileNewLinks } = await import("../worker/lib/profile-lost-links.js");
  const { profileNewLinks } = await import("../shared/profile-lost-links.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  const { WEBHOOK_EVENTS, CHAT_DEFAULT_EVENTS, WEBHOOK_EVENT_SAMPLES } = await import("../shared/webhook-events.js");
  const { EVENTS } = await import("../integrations/zapier/events.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const profile = (fresh) => ({
    status: "ready",
    backlinks: {
      links: [
        ...[10, 20, 30, 40, 50].map((authority) => ({ source: `https://keep${authority}.net/p`, authority })),
        ...fresh.map(([source, authority, extra]) => ({
          source,
          target: "https://site.com/",
          anchor: "site",
          authority,
          isNew: true,
          ...extra
        }))
      ],
      lostLinks: [],
      nofollowedLinks: []
    }
  });
  const weak = profileNewLinks(profile([["https://weak.net/a", 5]]));
  assert.equal(weak.floor, 30, "the floor is the median of links that were already there");
  assert.equal(weak.links.length, 0, "below the median is not alerted");
  assert.equal(profileNewLinks(profile([["https://weak.net/a", 5]]), { all: true }).links.length, 1);
  assert.equal(
    profileNewLinks(profile([["https://vendor.net/a", null, { vendorRank: 80 }]])).links[0]?.authority,
    80,
    "a vendor-only link is ranked by its vendor rank"
  );

  const now = Date.parse("2026-12-01T00:00:00.000Z");
  assert.deepEqual(
    await alertProfileNewLinks(env, OWNER, "www.site.com", profile([["https://old.net/a", 60]]), { now }),
    [],
    "the first audit only records what's already new"
  );
  assert.equal(sent.length, 0);

  const many = [["https://old.net/a", 60]];
  for (let index = 0; index < 22; index += 1) many.push([`https://new${index}.net/a`, 70 + index]);
  const first = await alertProfileNewLinks(env, OWNER, "site.com", profile(many), { now: now + DAY });
  assert.equal(first.length, 20, "capped at 20 a week");
  assert.equal(first[0].domain, "new21.net", "strongest first");
  assert.deepEqual(Object.keys(first[0]).sort(), [
    "anchor",
    "authority",
    "domain",
    "nofollow",
    "page",
    "pages",
    "regained",
    "target"
  ]);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /site\.com got 20 new strong links/);
  assert.deepEqual(
    await alertProfileNewLinks(env, OWNER, "site.com", profile(many), { now: now + 2 * DAY }),
    [],
    "already-alerted links never alert again"
  );

  await db.prepare(`UPDATE email_preferences SET new_link_emails = 'off' WHERE owner_email = ?`).bind(OWNER).run();
  const later = await alertProfileNewLinks(env, OWNER, "site.com", profile([...many, ["https://fresh.net/a", 95]]), {
    now: now + 9 * DAY
  });
  assert.deepEqual(
    later.map((link) => link.domain),
    ["fresh.net", "new1.net", "new0.net"],
    "the two held back go out the next week"
  );
  assert.equal(sent.length, 1, "email follows the New links switch");

  await db.prepare(`UPDATE email_preferences SET new_link_scope = 'all' WHERE owner_email = ?`).bind(OWNER).run();
  const spam = await alertProfileNewLinks(env, OWNER, "site.com", profile([["https://spam.biz/x", 1]]), {
    now: now + 20 * DAY
  });
  assert.deepEqual(
    spam.map((link) => link.domain),
    ["spam.biz"],
    "Every new link drops the authority floor"
  );

  const session = signIn(db, OWNER);
  const saved = await call(env, "/api/account/email-preferences", {
    method: "POST",
    session,
    body: { newLinkEmails: true, newLinkScope: "strong" }
  });
  const view = await saved.json();
  assert.equal(saved.status, 200);
  assert.equal(view.newLinkEmails, true);
  assert.equal(view.newLinkScope, "strong");

  assert.ok(WEBHOOK_EVENTS.includes("link.gained") && CHAT_DEFAULT_EVENTS.includes("link.gained"));
  assert.ok(
    EVENTS.some((event) => event.value === "link.gained"),
    "Zapier and n8n offer the trigger"
  );
  const chat = alertParts("link.gained", WEBHOOK_EVENT_SAMPLES["link.gained"]);
  assert.equal(chat.header, "example.com got a new link from news.example");
  assert.match(chat.body, /news\.example: https:\/\/news\.example\/best-tools "example"/);
});

test("new links count once per linking site, and the scope can be set over the API and MCP", async () => {
  const { alertProfileNewLinks } = await import("../worker/lib/profile-lost-links.js");
  const { profileNewLinks } = await import("../shared/profile-lost-links.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const profile = (fresh) => ({
    status: "ready",
    backlinks: {
      links: [
        ...[10, 20, 30].map((authority) => ({ source: `https://keep${authority}.net/p`, authority })),
        ...fresh.map(([source, authority]) => ({ source, target: "https://site.com/", authority, isNew: true }))
      ]
    }
  });
  const burst = Array.from({ length: 25 }, (_, index) => [`https://www.big.net/post-${index}`, 60 + (index % 3)]);
  const picked = profileNewLinks(profile([...burst, ["https://small.org/a", 40]])).links;
  assert.deepEqual(
    picked.map((link) => [link.domain, link.pages, link.authority]),
    [
      ["big.net", 25, 62],
      ["small.org", 1, 40]
    ],
    "25 pages on one site are one alert, shown by its strongest page"
  );

  const now = Date.parse("2026-12-01T00:00:00.000Z");
  await alertProfileNewLinks(env, OWNER, "site.com", profile([["https://old.net/a", 60]]), { now });
  const first = await alertProfileNewLinks(env, OWNER, "site.com", profile([...burst, ["https://small.org/a", 40]]), {
    now: now + DAY
  });
  assert.deepEqual(
    first.map((link) => link.domain),
    ["big.net", "small.org"],
    "a burst from one site leaves room for others"
  );
  const more = Array.from({ length: 5 }, (_, index) => [`https://big.net/later-${index}`, 70]);
  assert.deepEqual(
    await alertProfileNewLinks(env, OWNER, "site.com", profile([...burst, ...more]), { now: now + 2 * DAY }),
    [],
    "more pages on a site already alerted stay quiet"
  );

  const guest = [["https://big.net/guest-post-2", 75]];
  assert.deepEqual(
    await alertProfileNewLinks(env, OWNER, "site.com", profile([...burst, ...guest]), { now: now + 20 * DAY }),
    [],
    "a new page from a site alerted under 30 days ago waits"
  );
  const second = await alertProfileNewLinks(env, OWNER, "site.com", profile([...burst, ...guest]), {
    now: now + 32 * DAY
  });
  assert.deepEqual(
    second.map((link) => [link.domain, link.page, link.regained]),
    [["big.net", "https://big.net/guest-post-2", false]],
    "a second guest post alerts once the site's last alert is 30 days old"
  );
  assert.deepEqual(
    await alertProfileNewLinks(env, OWNER, "site.com", profile([...burst, ...guest]), { now: now + 70 * DAY }),
    [],
    "pages already alerted stay quiet"
  );
  db.insert("lost_link_alerts", {
    owner_email: OWNER,
    site: "site.com",
    source_url: "https://small.org/a",
    reason: "link-removed",
    alerted: 1,
    alerted_at: iso(now + 40 * DAY),
    created_at: iso(now + 40 * DAY)
  });
  const back = await alertProfileNewLinks(env, OWNER, "site.com", profile([["https://small.org/b", 45]]), {
    now: now + 45 * DAY
  });
  assert.deepEqual(
    back.map((link) => [link.domain, link.regained]),
    [["small.org", true]],
    "a site whose link was lost and that links again is won back"
  );
  const { buildNewLinkEmail } = await import("../worker/lib/won-link-watch.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  assert.match(
    buildNewLinkEmail("site.com", back, { appOrigin: ORIGIN, unsubscribeUrl: `${ORIGIN}/u` }).text,
    /Won back: small\.org/
  );
  assert.match(alertParts("link.gained", { site: { host: "site.com" }, links: back }).body, /won back/);

  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const stamp = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "ent-links",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  const api = (path, { method = "GET", body, headers = {} } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${secret}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  const read = await (await api("/v1/link-alerts")).json();
  assert.equal(read.newLinkScope, "strong");
  const patched = await api("/v1/link-alerts", {
    method: "PATCH",
    body: { newLinkEmails: false, newLinkScope: "all" }
  });
  assert.equal(patched.status, 200);
  assert.deepEqual(await patched.json(), {
    ok: true,
    auditEmails: true,
    lostLinkEmails: true,
    newLinkEmails: false,
    lostLinkEmailsActive: true,
    newLinkEmailsActive: false,
    newLinkScope: "all"
  });
  const snake = await (await api("/v1/link-alerts", { method: "PATCH", body: { new_link_scope: "strong" } })).json();
  assert.equal(snake.newLinkScope, "strong", "snake_case names work like the rest of /v1");
  const paused = await (
    await api("/v1/link-alerts", { method: "PATCH", body: { audit_emails: false, new_link_emails: true } })
  ).json();
  assert.equal(paused.newLinkEmails, true);
  assert.equal(paused.newLinkEmailsActive, false, "link emails are not sent while audit emails are off");
  assert.match(paused.note, /Audit emails are off/);
  const resumed = await (
    await api("/v1/link-alerts", {
      method: "PATCH",
      body: { auditEmails: true, newLinkScope: "all", newLinkEmails: false }
    })
  ).json();
  assert.equal(resumed.auditEmails, true);
  assert.equal(resumed.note, undefined);
  assert.equal((await api("/v1/link-alerts", { method: "PATCH", body: {} })).status, 400);
  const spam = await alertProfileNewLinks(env, OWNER, "site.com", profile([["https://spam.biz/x", 1]]), {
    now: now + 50 * DAY
  });
  assert.deepEqual(
    spam.map((link) => link.domain),
    ["spam.biz"],
    "Every new link works with new link emails off"
  );

  const tool = async (name, args) => {
    const response = await api("/mcp", {
      method: "POST",
      headers: { accept: "application/json, text/event-stream" },
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
    });
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(JSON.parse(data || text).result.content[0].text);
  };
  assert.equal((await tool("set_link_alerts", { new_link_scope: "strong" })).newLinkScope, "strong");
  assert.equal((await tool("get_link_alerts", {})).newLinkScope, "strong");
  assert.equal((await tool("get_link_alerts", {})).newLinkEmails, false);
  const viaTool = await tool("set_link_alerts", { audit_emails: false, lost_link_emails: true });
  assert.equal(viaTool.lostLinkEmailsActive, false);
  assert.match(viaTool.note, /Audit emails are off/);
});

test("a broken-link prospect gets a pitch that names its dead link", async () => {
  const { outreachEmailPrompt } = await import("../shared/link-outreach.js");
  const opportunity = {
    domain: "news.net",
    brokenLink: {
      rival: "rival.com",
      from: "https://news.net/tools",
      deadUrl: "https://rival.com/crm-guide",
      deadTitle: "CRM guide"
    },
    pitchUrl: "https://site.com/crm"
  };
  const template = templateFor(opportunity);
  assert.equal(template.id, "broken-link");
  const body = fillTemplate(template.body, pitchVariables(opportunity, { site: "site.com", myName: "Ann" }));
  assert.match(body, /On https:\/\/news\.net\/tools you link to https:\/\/rival\.com\/crm-guide \(“CRM guide”\)/);
  assert.match(body, /We have https:\/\/site\.com\/crm/);
  assert.deepEqual(unfilledFields(body), []);
  const noMatch = fillTemplate(template.body, pitchVariables({ ...opportunity, pitchUrl: "" }, { site: "site.com" }));
  assert.ok(unfilledFields(noMatch).includes("my_page"), "no homepage fallback; the owner picks a page");
  assert.match(
    outreachEmailPrompt({ site: "site.com", prospect: "news.net", brokenLink: opportunity.brokenLink }),
    /broken-link pitch: their page https:\/\/news\.net\/tools links to https:\/\/rival\.com\/crm-guide/
  );
});
