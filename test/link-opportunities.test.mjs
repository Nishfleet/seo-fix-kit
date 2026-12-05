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
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;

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
    next_run_at: stamp,
    created_at: stamp,
    updated_at: stamp
  });
  for (const [index, provider, hosts] of [
    [0, "openai", ["compare.io", "www.reddit.com"]],
    [1, "perplexity", ["compare.io", "linker.org"]]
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
    "friend.org already links, linker.org sends visits, reddit cannot be pitched"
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
