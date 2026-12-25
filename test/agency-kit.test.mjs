import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  cleanSummary,
  parseProspectList,
  pickWidgetProblems,
  projectedScore,
  proposalHtml,
  proposalItems,
  prospectNeed,
  templateSummary,
  portalFixesHtml
} from "../shared/agency-kit.js";
import { clientTranslator } from "../shared/client-locale.js";
import { buildClientReportEmail, summaryReviewMessage } from "../worker/lib/client-reports.js";
import { publishedClientSummary } from "../worker/lib/client-summary.js";
import {
  clientSummaryHandler,
  draftScheduledSummary,
  processProspect,
  startProspectsHandler,
  sweepStuckProspects
} from "../worker/routes/agency.js";
import { createTestD1 } from "./support/d1.mjs";
import { prospectRows } from "../shared/agency-prospects.js";
import { tableCsv } from "../shared/table-csv.js";

const ORIGIN = "https://seofixkit.com";
const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const OWNER = "agency@example.com";
const now = () => new Date().toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const pending = [];
const ctx = {
  waitUntil(promise) {
    pending.push(promise);
  },
  passThroughOnException() {}
};

const FULL_REPORT = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
const REPORT = {
  url: "https://client.example/",
  score: 62,
  summary: { critical: 1, warnings: 2, notices: 1, pagesScanned: 4 },
  findings: [
    { severity: "critical", title: "Missing title", why: "w", fix: "Add a title." },
    { severity: "warning", title: "Missing structured data", why: "w", fix: "Add JSON-LD." },
    { severity: "warning", title: "Slow largest contentful paint", why: "w", fix: "Shrink the hero image." }
  ],
  repairPlan: [
    { severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 12 },
    { severity: "warning", title: "Missing structured data", fix: "Add JSON-LD.", scoreGain: 5 },
    { severity: "warning", title: "Slow largest contentful paint", fix: "Shrink the hero image.", scoreGain: 5 }
  ]
};

function world({ agency = true } = {}) {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  if (agency) {
    db.insert("offer_entitlements", {
      id: "ent-1",
      owner_email: OWNER,
      offer_key: "agency_workspace",
      status: "active",
      created_at: now(),
      updated_at: now()
    });
  }
  db.insert("audit_reports", {
    id: "client-report-0001",
    url: REPORT.url,
    origin: "https://client.example",
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: later(30)
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    AI_VISIBILITY_ANTHROPIC_API_KEY: "key",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const call = async (method, path, body, headers = {}) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: `sfk_beta_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
    await Promise.allSettled(pending.splice(0));
    return response;
  };
  const cookie = `sfk_beta_session=${token}`;
  return { db, env, call, sent, cookie };
}

test("prospect lists accept CSV, URLs and bare domains, deduped and capped", () => {
  const { urls, skipped, extra } = parseProspectList(
    '﻿domain,notes\nacme.com,lead\nhttps://www.acme.com/\n"shop.example.org"\nnot a site\nbad..dots\nb.io',
    2
  );
  assert.deepEqual(
    urls.map((item) => item.host),
    ["acme.com", "shop.example.org"]
  );
  assert.equal(extra, 1);
  assert.equal(skipped, 1);
});

test("need never drops when a site gets worse", () => {
  for (let i = 0; i < 500; i += 1) {
    const base = {
      score: Math.floor(Math.random() * 101),
      critical: Math.floor(Math.random() * 10),
      warnings: Math.floor(Math.random() * 30),
      notices: Math.floor(Math.random() * 30)
    };
    const need = prospectNeed(base);
    assert.ok(need >= 0 && need <= 100);
    assert.ok(prospectNeed({ ...base, critical: base.critical + 1 }) >= need);
    assert.ok(prospectNeed({ ...base, warnings: base.warnings + 1 }) >= need);
    assert.ok(prospectNeed({ ...base, score: Math.max(0, base.score - 5) }) >= need);
  }
});

test("prospect CSV puts the neediest first and defuses spreadsheet formulas", () => {
  const csv = tableCsv(
    prospectRows([
      { host: "=cmd.example", status: "done", need: 10, critical: 0, warnings: 1, notices: 0, top: [] },
      {
        host: "b.example",
        status: "done",
        need: 90,
        critical: 3,
        warnings: 1,
        notices: 0,
        top: [{ title: "Missing title" }]
      }
    ])
  );
  const lines = csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  assert.match(lines[1], /^1,b\.example,90/);
  assert.match(lines[2], /^2,'=cmd\.example/);
});

test("templates, widget areas and proposals stay honest", () => {
  const scope = templateSummary("store", REPORT);
  assert.equal(scope.label, "Online store");
  assert.equal(scope.focusFindings, 3);
  assert.equal(templateSummary("nope", REPORT), null);
  assert.deepEqual(
    pickWidgetProblems(REPORT.repairPlan, ["Speed"]).map((item) => item.title),
    ["Slow largest contentful paint"]
  );
  assert.equal(projectedScore(62, REPORT.repairPlan), 84);
  assert.equal(projectedScore(90, REPORT.repairPlan), 100);
  assert.equal(projectedScore(10, [{ scoreGain: 5 }]), 15);
  const html = proposalHtml({
    proposal: {
      title: "<b>Plan</b>",
      host: "client.example",
      items: [],
      priceCents: 150000,
      currency: "EUR",
      bookingUrl: "javascript:alert(1)"
    },
    branding: { agencyName: "Acme Agency" }
  });
  assert.ok(html.includes("&lt;b&gt;Plan&lt;/b&gt;"));
  assert.ok(!html.includes("javascript:"));
  assert.ok(html.includes("€1,500"));
  assert.equal(cleanSummary({ headline: "" }), null);
  assert.equal(cleanSummary({ headline: "Good", wins: ["a", "b", "c", "d"] }).wins.length, 3);
});

test("the client panel counts problems to fix and fixed the way the latest report does", async () => {
  const { buildHomeDigest } = await import("../shared/home-digest.js");
  const { countToFix } = await import("../shared/fix-patterns.js");
  const { db, call } = world();
  const finding = (title, path, severity = "notice") => ({ title, severity, pageUrl: `https://client.example${path}` });
  const before = {
    id: "client-report-0001",
    findings: [
      finding("Missing title on /a", "/a", "critical"),
      finding("Missing title on /b", "/b", "critical"),
      finding("Images have no width and height", "/a"),
      finding("Missing meta description", "/c")
    ]
  };
  const after = { id: "client-report-0002", findings: before.findings.slice(0, 3) };
  const summary = { home: buildHomeDigest(after, before) };
  db.insert("audit_reports", {
    id: "client-report-0002",
    url: REPORT.url,
    origin: "https://client.example",
    score: 70,
    summary_json: JSON.stringify(summary),
    report_json: JSON.stringify({ ...REPORT, ...after }),
    created_at: later(0.01),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: later(30)
  });
  const listed = await (await call("GET", "/api/agency/clients")).json();
  const client = listed.clients.find((item) => item.host === "client.example");
  assert.equal(client.toFix, countToFix(after));
  assert.equal(client.toFix, 2);
  assert.equal(client.fixedSinceLast, summary.home.changes.fixedCount);
  assert.equal(client.fixedSinceLast, 1);
});

test("agency clients: list, archive pauses schedules, restore resumes, work log records it", async () => {
  const { db, call } = world();
  db.insert("audit_schedules", {
    id: "sch-1",
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "client.example",
    status: "active",
    next_run_at: later(7),
    created_at: now(),
    updated_at: now()
  });
  db.insert("ai_visibility_sites", {
    id: "aiv-1",
    owner_email: OWNER,
    target_host: "client.example",
    brand_json: "{}",
    status: "active",
    next_run_at: later(7),
    created_at: now(),
    updated_at: now()
  });
  db.insert("autopilot_sites", {
    owner_email: OWNER,
    site_host: "client.example",
    enabled: 1,
    created_at: now(),
    updated_at: now()
  });
  const listed = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(listed.unlocked, true);
  assert.equal(listed.clients[0].host, "client.example");
  assert.match(listed.portalUrl, /\/portal\/[a-f0-9]{16}$/);

  const archived = await call("PATCH", "/api/agency/clients/client.example", { archived: true, name: "Client Co" });
  assert.equal(archived.status, 200);
  assert.equal(db.rows(`SELECT status FROM audit_schedules WHERE id = 'sch-1'`)[0].status, "paused");
  assert.equal(db.rows(`SELECT status FROM ai_visibility_sites`)[0].status, "paused");
  assert.equal(db.rows(`SELECT enabled FROM autopilot_sites`)[0].enabled, 0);
  const restored = await (await call("PATCH", "/api/agency/clients/client.example", { archived: false })).json();
  assert.equal(restored.archived, false);
  assert.equal(restored.name, "Client Co");
  assert.equal(db.rows(`SELECT status FROM audit_schedules WHERE id = 'sch-1'`)[0].status, "active");
  assert.equal(db.rows(`SELECT status FROM ai_visibility_sites`)[0].status, "active");
  assert.equal(db.rows(`SELECT enabled FROM autopilot_sites`)[0].enabled, 1);

  await call("POST", "/api/agency/clients/client.example/log", { note: "Called the client" });
  const log = await (await call("GET", "/api/agency/clients/client.example/log")).json();
  const texts = log.entries.map((entry) => entry.text);
  assert.ok(texts.includes("Called the client"));
  assert.ok(texts.some((text) => text.startsWith("Client archived")));
  assert.ok(texts.some((text) => text.startsWith("Audit ran, score 62")));
  assert.equal((await call("PATCH", "/api/agency/clients/other.example", { archived: true })).status, 404);
});

test("agency features are locked without Agency Workspace", async () => {
  const { call } = world({ agency: false });
  const listed = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(listed.unlocked, false);
  assert.equal((await call("POST", "/api/reports/client-report-0001/proposals", { price: 100 })).status, 402);
  assert.equal((await call("GET", "/api/agency/prospects")).status, 402);
});

test("a link preview, mail scanner, HEAD or prefetch does not count as the client opening a proposal", async () => {
  const { db, call, sent } = world();
  const created = await call("POST", "/api/reports/client-report-0001/proposals", {
    title: "SEO repair plan",
    clientName: "Client Co",
    items: ["Missing title"],
    price: 500,
    currency: "usd"
  });
  const { proposal } = await created.json();
  const path = `/p/${proposal.id}`;
  const robots = [
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0.17928; Pro)",
    "WhatsApp/2.23.20.0",
    "TelegramBot (like TwitterBot)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "curl/8.5.0",
    ""
  ];
  for (const agent of robots) {
    assert.equal((await call("GET", path, null, { cookie: "", "user-agent": agent })).status, 200);
  }
  await call("HEAD", path, null, { cookie: "", "user-agent": BROWSER });
  await call("GET", path, null, { cookie: "", "user-agent": BROWSER, "sec-purpose": "prefetch;prerender" });
  await call("GET", path, null, { cookie: "", "user-agent": BROWSER, purpose: "prefetch" });
  const before = db.rows(`SELECT first_viewed_at, view_count FROM agency_proposals`)[0];
  assert.equal(before.first_viewed_at, null);
  assert.equal(before.view_count, 0);
  assert.equal(sent.filter((message) => message.subject?.includes("opened your proposal")).length, 0);
  await call("GET", path, null, { cookie: "", "user-agent": BROWSER });
  const after = db.rows(`SELECT first_viewed_at, view_count FROM agency_proposals`)[0];
  assert.ok(after.first_viewed_at);
  assert.equal(after.view_count, 1);
});

test("a proposal page shows scope and price, and tells the agency once on the client's first view", async () => {
  const { db, call, sent } = world();
  const created = await call("POST", "/api/reports/client-report-0001/proposals", {
    title: "SEO repair plan",
    clientName: "Client Co",
    items: ["Missing title", "Missing structured data"],
    price: 1200,
    currency: "usd",
    bookingUrl: "https://cal.example/acme"
  });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.items, 2);
  assert.equal(proposal.price, "$1,200");
  const opened = () => sent.filter((message) => message.subject?.includes("opened your proposal")).length;
  const viewed = await call("GET", `/p/${proposal.id}`);
  assert.equal(viewed.status, 200);
  const html = await viewed.text();
  assert.ok(html.includes("Missing structured data"));
  assert.ok(html.includes("Book a call"));
  assert.ok(html.includes(">79<"), "the score after is the report score plus the listed gains");
  const og = html.slice(0, html.indexOf("</head>"));
  assert.match(og, /<meta property="og:type" content="website" \/>/);
  assert.match(og, /<meta property="og:site_name" content="[^"]+" \/>/);
  assert.match(og, /<meta property="og:title" content="SEO repair plan for Client Co" \/>/);
  assert.match(og, /<meta property="og:description" content="SEO score \d+ → 79 · \$1,200" \/>/);
  assert.match(og, /<meta name="twitter:card" content="summary" \/>/);
  assert.equal(opened(), 0);
  assert.equal(db.rows(`SELECT first_viewed_at FROM agency_proposals`)[0].first_viewed_at, null);
  await call("GET", `/p/${proposal.id}?preview=1`, null, { cookie: "" });
  assert.equal(opened(), 0);
  await Promise.all([1, 2, 3].map(() => call("GET", `/p/${proposal.id}`, null, { cookie: "", "user-agent": BROWSER })));
  assert.equal(opened(), 1);
  const row = db.rows(`SELECT first_viewed_at, view_count FROM agency_proposals`)[0];
  assert.ok(row.first_viewed_at);
  assert.equal(row.view_count, 3);

  await call("PATCH", "/api/agency/clients/client.example", { language: "es" });
  const spanish = await (await call("GET", `/p/${proposal.id}`)).text();
  assert.match(spanish, /lang="es"/);
  assert.ok(spanish.includes("Reservar una llamada"));
  assert.ok(spanish.includes("Qué vamos a corregir"));
  assert.equal(
    (await call("POST", "/api/reports/client-report-0001/proposals", { items: ["Missing title"], price: 0 })).status,
    400
  );
  await call("DELETE", `/api/agency/proposals/${proposal.id}`);
  const withdrawn = await call("GET", `/p/${proposal.id}`);
  assert.equal(withdrawn.status, 404);
  const goneHead = (await withdrawn.text()).split("</head>")[0];
  assert.match(goneHead, /<html lang="es"[ >]/, "a withdrawn proposal stays in the client's language");
  assert.match(goneHead, /<meta property="og:title" content="Propuesta" \/>/);
  assert.match(goneHead, /<meta property="og:description" content="Esta propuesta no está disponible" \/>/);
  assert.doesNotMatch(goneHead, /Client Co|1,200|SEO repair plan/);
});

test("a proposal sent before problems were grouped shows each problem once and the score its lines add up to", async () => {
  const { db, call } = world();
  const created = await call("POST", "/api/reports/client-report-0001/proposals", {
    title: "SEO repair plan",
    items: ["Missing title"],
    price: 900
  });
  const { proposal } = await created.json();
  const items = [
    { title: "Missing meta description on home", severity: "critical", area: "Content", scoreGain: 16 },
    { title: "Missing meta description on /about", severity: "critical", area: "Content", scoreGain: 16 },
    { title: "Missing H1 on /pricing", severity: "critical", area: "Content", scoreGain: 12 }
  ];
  db.sqlite
    .prepare("UPDATE agency_proposals SET items_json = ?, score = 48, projected_score = 92 WHERE id = ?")
    .run(JSON.stringify(items), proposal.id);
  const html = await (await call("GET", `/p/${proposal.id}`)).text();
  assert.ok(html.includes("<strong>76</strong>"));
  assert.ok(!html.includes(">92<"));
  assert.equal((html.match(/Missing meta description/g) || []).length, 1);
  const listed = await (await call("GET", "/api/agency/proposals")).json();
  assert.equal(listed.proposals.find((item) => item.id === proposal.id).items, 2);
  assert.equal(db.rows("SELECT projected_score FROM agency_proposals")[0].projected_score, 92);

  db.sqlite.prepare("UPDATE agency_proposals SET projected_score = 70 WHERE id = ?").run(proposal.id);
  const lower = await (await call("GET", `/p/${proposal.id}`)).text();
  assert.ok(lower.includes("<strong>70</strong>"));
});

test("client portal: magic link, session, only the client's own reports, archive cuts access", async () => {
  const { db, env, call, sent } = world();
  db.insert("audit_reports", {
    id: "other-report-0001",
    url: "https://other.example/",
    origin: "https://other.example",
    score: 40,
    summary_json: "{}",
    report_json: JSON.stringify({ ...REPORT, url: "https://other.example/" }),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "other.example",
    expires_at: later(30)
  });
  const added = await (
    await call("POST", "/api/agency/clients/client.example/portal-users", { email: "Boss@Client.example" })
  ).json();
  const base = new URL(added.portalUrl).pathname;
  assert.ok(sent.some((message) => message.to === "boss@client.example"));

  const portal = (method, path, { cookie = "", form } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(cookie ? { cookie } : {}),
          ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {})
        },
        body: form ? new URLSearchParams(form).toString() : undefined
      }),
      env,
      ctx
    );
  assert.match(await (await portal("GET", base)).text(), /Email me a sign-in link/);
  await portal("POST", `${base}/login`, { form: { email: "stranger@example.com" } });
  const typo = await portal("POST", `${base}/login`, { form: { email: 'boss@client"<x>' } });
  assert.equal(typo.status, 400);
  assert.match(await typo.text(), /value="boss@client&quot;&lt;x&gt;"/);
  const before = sent.length;
  await portal("POST", `${base}/login`, { form: { email: "boss@client.example" } });
  assert.equal(sent.length, before + 1);
  const link = sent.at(-1).text.match(/https?:\/\/\S+\/verify\/[a-f0-9]+/)[0];
  const scanned = await portal("GET", new URL(link).pathname);
  assert.equal(scanned.status, 200, "opening the link only shows a sign-in button, so mail scanners can't use it up");
  assert.equal(scanned.headers.get("set-cookie"), null);
  const verified = await portal("POST", new URL(link).pathname);
  assert.equal(verified.status, 303);
  const cookie = verified.headers.get("set-cookie").split(";")[0];
  assert.equal((await portal("POST", new URL(link).pathname)).status, 401);

  const home = await (await portal("GET", base, { cookie })).text();
  assert.ok(home.includes("client.example"));
  assert.ok(!home.includes("other.example"));
  assert.equal((await portal("GET", `${base}/reports/client-report-0001`, { cookie })).status, 200);
  assert.equal((await portal("GET", `${base}/reports/other-report-0001`, { cookie })).status, 404);

  await call("PATCH", "/api/agency/clients/client.example", { archived: true });
  assert.match(await (await portal("GET", base, { cookie })).text(), /Email me a sign-in link/);
});

test("bulk prospects run one-page checks and rank by need", async () => {
  const { db, env, call, cookie } = world();
  const audits = { "https://a.example/": { score: 90, c: 0 }, "https://b.example/": { score: 30, c: 4 } };
  const audit = async (url) => ({
    ...REPORT,
    url,
    origin: new URL(url).origin,
    score: audits[url].score,
    summary: { critical: audits[url].c, warnings: 1, notices: 0, pagesScanned: 1 }
  });
  const process = (e, id, options) => processProspect(e, id, { ...options, audit, isPrivate: async () => false });
  const start = startProspectsHandler({ process });
  const response = await start(
    new Request(`${ORIGIN}/api/agency/prospects`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ list: "a.example\nb.example\nb.example" })
    }),
    env,
    {},
    ORIGIN,
    ctx
  );
  assert.equal(response.status, 202);
  assert.equal((await response.json()).queued, 2);
  const ranked = await (await call("GET", "/api/agency/prospects")).json();
  assert.deepEqual(
    ranked.prospects.map((item) => item.host),
    ["b.example", "a.example"]
  );
  assert.ok(ranked.prospects[0].need > ranked.prospects[1].need);
  assert.ok(ranked.prospects[0].reportId);
  assert.equal(db.rows(`SELECT id FROM agency_prospects WHERE status = 'done'`).length, 2);
  const clients = await (await call("GET", "/api/agency/clients")).json();
  assert.deepEqual(
    clients.clients.map((client) => client.host),
    ["client.example"]
  );
  assert.equal((await call("GET", "/api/agency/prospects.csv")).status, 404);
});

test("client summaries are written in the chosen language and shown on the client link", async () => {
  const { env, call, cookie } = world();
  const prompts = [];
  const fetcher = async (_url, init) => {
    prompts.push(JSON.parse(init.body).messages[0].content);
    return Response.json({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            headline: "Buenas noticias",
            wins: ["Rápido"],
            problems: ["Falta el título"],
            nextSteps: ["Añadir título"],
            labels: { eyebrow: "Resumen", wins: "Logros", problems: "Problemas", nextSteps: "Próximos pasos" }
          })
        }
      ]
    });
  };
  const run = (language) =>
    clientSummaryHandler({ fetcher })(
      new Request(`${ORIGIN}/api/reports/client-report-0001/client-summary`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ language })
      }),
      env,
      { id: "client-report-0001" }
    );
  assert.equal((await run("xx")).status, 400);
  const written = await (await run("es")).json();
  assert.equal(written.summary.headline, "Buenas noticias");
  assert.match(prompts[0], /in Español/);
  assert.match(prompts[0], /"score":62/);
  const stored = await (await call("GET", "/api/reports/client-report-0001/client-summary?language=es")).json();
  assert.equal(stored.summary.labels.nextSteps, "Próximos pasos");
  assert.equal(stored.published, false);
  const share = await (await call("POST", "/api/reports/client-report-0001/share", { clientName: "Client Co" })).json();
  const draftPage = await (await call("GET", `/r/${share.share.id}`)).text();
  assert.ok(!draftPage.includes("Buenas noticias"), "a draft summary stays off the client link");
  env.WAITLIST_DB.insert("agency_work_log", {
    owner_email: OWNER,
    host: "client.example",
    kind: "note",
    note: "Rewrote the homepage title",
    created_at: now()
  });
  const edit = await call("PUT", "/api/reports/client-report-0001/client-summary", {
    language: "es",
    headline: "Muy buenas noticias",
    wins: ["Rápido", "Rewrote the homepage title"],
    note: "Hablamos el lunes.\nSaludos",
    published: true
  });
  assert.equal(edit.status, 200);
  const edited = await edit.json();
  assert.equal(edited.published, true);
  assert.deepEqual(edited.summary.problems, ["Falta el título"]);
  assert.equal(edited.recentWork[0].text, "Rewrote the homepage title");
  const page = await (await call("GET", `/r/${share.share.id}`)).text();
  assert.ok(page.includes("Muy buenas noticias"));
  assert.ok(page.includes("Próximos pasos"));
  assert.ok(page.includes("Hablamos el lunes.<br>Saludos"));
  await run("es");
  const again = await (await call("GET", "/api/reports/client-report-0001/client-summary?language=es")).json();
  assert.equal(again.published, false, "writing it again goes back to a draft");
  assert.ok(!(await (await call("GET", `/r/${share.share.id}`)).text()).includes("Buenas noticias"));
  const blank = await call("PUT", "/api/reports/client-report-0001/client-summary", { language: "es", headline: " " });
  assert.equal(blank.status, 400);
});

test("scheduled reports draft a summary for review, or send it in the client email", async () => {
  const { db, env, sent } = world();
  const fetcher = async () =>
    Response.json({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            headline: "Your site got faster",
            wins: ["Pages load in half the time"],
            problems: ["One page has no title"],
            nextSteps: ["Add the title"],
            labels: { eyebrow: "Summary", wins: "Wins", problems: "Problems", nextSteps: "Next steps" }
          })
        }
      ]
    });
  const schedule = { id: "sched-1", owner_email: OWNER, target_host: "client.example", client_summary_mode: "review" };
  const report = { ...REPORT, id: "client-report-0001" };
  assert.equal(
    await draftScheduledSummary(env, { schedule: { ...schedule, client_summary_mode: "off" }, report, fetcher }),
    null
  );
  const review = await draftScheduledSummary(env, { schedule, report, fetcher });
  assert.equal(review.published, false);
  assert.equal(await publishedClientSummary(env, report.id, "en"), null);
  const message = summaryReviewMessage({
    clientName: "Client Co",
    host: "client.example",
    headline: review.summary.headline,
    reviewUrl: `${ORIGIN}/beta/reports/${report.id}#client-summary`
  });
  assert.match(message.subject, /Client Co/);
  assert.match(message.text, /Your site got faster/);
  const auto = await draftScheduledSummary(env, {
    schedule: { ...schedule, client_summary_mode: "publish" },
    report,
    fetcher
  });
  assert.equal(auto.published, true);
  const published = await publishedClientSummary(env, report.id, "en");
  assert.equal(published.headline, "Your site got faster");
  const email = buildClientReportEmail({
    report,
    branding: { agencyName: "Acme SEO" },
    clientName: "Client Co",
    shareUrl: `${ORIGIN}/r/x`,
    pdfUrl: `${ORIGIN}/r/x.pdf`,
    unsubscribeUrl: `${ORIGIN}/u`,
    summary: published
  });
  assert.match(email.html, /Your site got faster/);
  assert.match(email.text, /- Pages load in half the time/);
  assert.ok(!email.text.includes("One page has no title"), "the email keeps to wins and next steps");
  assert.equal(sent.length, 0);
  assert.equal(db.rows("SELECT * FROM report_client_summaries").length, 1);
});

test("a Fix Pack bought before 5 December keeps branding and the widget, but not the newer Agency Workspace tools", async () => {
  const { db, call } = world({ agency: false });
  db.insert("fix_requests", {
    id: "fr-old",
    report_id: "client-report-0001",
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "client.example",
    status: "delivered",
    paid_at: "2026-11-20T10:00:00Z",
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z"
  });
  const branding = await (await call("GET", "/api/branding")).json();
  assert.equal(branding.unlocked, true);
  const clients = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(clients.unlocked, false);
  const prospects = await call("GET", "/api/agency/prospects");
  assert.equal(prospects.status, 402);
  assert.match((await prospects.json()).error, /Agency Workspace/);
});

test("prospect checks stuck in the queue are retried, then failed, and stop counting against the daily limit", async () => {
  const { db, env } = world();
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const row = (id, status, created, updated) =>
    db.insert("agency_prospects", {
      id,
      owner_email: OWNER,
      batch_id: "b1",
      url: `https://${id}.example/`,
      host: `${id}.example`,
      status,
      created_at: ago(created),
      updated_at: ago(updated)
    });
  row("fresh", "queued", 2, 2);
  row("stalled", "running", 20, 15);
  row("lost", "queued", 120, 110);
  const sent = [];
  env.AUDIT_QUEUE = { sendBatch: async (messages) => sent.push(...messages) };
  assert.deepEqual(await sweepStuckProspects(env), { failed: 1, requeued: 1 });
  assert.deepEqual(
    sent.map((message) => message.body.id),
    ["stalled"]
  );
  const status = Object.fromEntries(
    db.rows(`SELECT id, status FROM agency_prospects`).map((item) => [item.id, item.status])
  );
  assert.deepEqual(status, { fresh: "queued", stalled: "queued", lost: "failed" });
  assert.deepEqual(await sweepStuckProspects(env), { failed: 0, requeued: 0 });
});

test("expired client links don't count toward the per-report link cap", async () => {
  const { db, call } = world();
  const past = new Date(Date.now() - 86_400_000).toISOString();
  for (let index = 0; index < 25; index += 1) {
    db.insert("report_share_links", {
      id: `expired-link-${index}`,
      report_id: "client-report-0001",
      owner_email: OWNER,
      status: "active",
      expires_at: past,
      created_at: past,
      updated_at: past
    });
  }
  const response = await call("POST", "/api/reports/client-report-0001/share", { clientName: "Client Co" });
  assert.equal(response.status, 200, await response.clone().text());
});

test("review mode holds the client email until the agency approves and sends it, or the 3-day rule runs", async () => {
  const { db, env, call, sent } = world();
  const { mergeRecipients } = await import("../worker/lib/client-reports.js");
  const { holdClientReport, releaseHeldClientReports } = await import("../worker/lib/client-send.js");
  const schedule = {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "client.example",
    status: "active",
    interval_days: 7,
    max_pages: 10,
    next_run_at: later(7),
    client_emails_json: JSON.stringify(mergeRecipients([], ["owner@client.example"])),
    client_name: "Client Co",
    client_summary_mode: "review",
    created_at: now(),
    updated_at: now()
  };
  db.insert("audit_schedules", schedule);
  const sendNow = await call("POST", "/api/reports/client-report-0001/send-to-clients", {});
  assert.equal(sendNow.status, 200);
  assert.equal(sent.length, 1, "send now goes to the schedule's client");
  const again = await call("POST", "/api/reports/client-report-0001/send-to-clients", {});
  assert.equal(again.status, 409, "a second press right away doesn't email the client twice");
  assert.equal((await again.json()).code, "CLIENT_REPORT_JUST_SENT");
  assert.equal(sent.length, 1);
  db.rows("UPDATE client_report_sends SET sent_at = ?", new Date(Date.now() - 11 * 60_000).toISOString());
  sent.length = 0;

  await holdClientReport(env, schedule, "client-report-0001", now());
  const clients = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(clients.clients[0].awaitingApproval.reportId, "client-report-0001");
  db.insert("report_client_summaries", {
    report_id: "client-report-0001",
    language: "en",
    owner_email: OWNER,
    status: "ready",
    result_json: JSON.stringify({ headline: "Faster site", wins: ["Pages load fast"], problems: [], nextSteps: [] }),
    created_at: now(),
    updated_at: now()
  });
  const held = await (await call("GET", "/api/reports/client-report-0001/client-summary?language=en")).json();
  assert.equal(held.clientEmail.held, true);
  assert.deepEqual(held.clientEmail.recipients, ["owner@client.example"]);
  assert.equal(sent.length, 0, "nothing goes out while held");

  const approved = await (
    await call("PUT", "/api/reports/client-report-0001/client-summary", { language: "en", published: true, send: true })
  ).json();
  assert.equal(approved.sent.count, 1);
  assert.equal(approved.sent.summaryIncluded, true);
  assert.equal(approved.clientEmail.held, false);
  assert.equal(sent.length, 1);
  assert.match(sent[0].html || "", /Faster site/);
  assert.equal(db.rows("SELECT pending_client_report_id FROM audit_schedules")[0].pending_client_report_id, null);

  sent.length = 0;
  await holdClientReport(env, schedule, "client-report-0001", new Date(Date.now() - 73 * 3_600_000).toISOString());
  db.rows("UPDATE audit_schedules SET client_summary_fallback = 'skip'");
  assert.deepEqual(await releaseHeldClientReports(env), { checked: 1, sent: 0 });
  assert.equal(sent.length, 0, "skip drops the held report");
  await holdClientReport(env, schedule, "client-report-0001", new Date(Date.now() - 73 * 3_600_000).toISOString());
  db.rows("UPDATE audit_schedules SET client_summary_fallback = 'send'");
  assert.deepEqual(await releaseHeldClientReports(env), { checked: 1, sent: 0 });
  assert.equal(sent.length, 0, "the 3-day rule never re-sends a report the client already has");
  db.rows("DELETE FROM client_report_sends");
  await holdClientReport(env, schedule, "client-report-0001", new Date(Date.now() - 73 * 3_600_000).toISOString());
  assert.deepEqual(await releaseHeldClientReports(env), { checked: 1, sent: 1 });
  assert.equal(sent.length, 1);
  assert.deepEqual(await releaseHeldClientReports(env), { checked: 0, sent: 0 });
});

for (const [label, served] of [
  ["the summary draft fails", false],
  ["the site was unreachable", true]
]) {
  test(`review mode still holds the client email when ${label}, and tells the agency why`, async () => {
    const { db, env, sent } = world();
    const { mergeRecipients } = await import("../worker/lib/client-reports.js");
    const { processAuditJob } = await import("../worker/routes/audits.js");
    const scheduleId = crypto.randomUUID();
    db.insert("audit_schedules", {
      id: scheduleId,
      owner_email: OWNER,
      target_url: REPORT.url,
      target_host: "client.example",
      status: "active",
      interval_days: 7,
      max_pages: 10,
      next_run_at: now(),
      client_emails_json: JSON.stringify(mergeRecipients([], ["owner@client.example"])),
      client_name: "Client Co",
      client_summary_mode: "review",
      client_summary_fallback: "skip",
      created_at: now(),
      updated_at: now()
    });
    const jobId = crypto.randomUUID();
    db.insert("audit_jobs", {
      id: jobId,
      owner_email: OWNER,
      owner_session_hash: "s",
      access_mode: "self-serve",
      target_url: REPORT.url,
      target_host: "client.example",
      status: "queued",
      max_pages: 1,
      schedule_id: scheduleId,
      created_at: now(),
      updated_at: now(),
      expires_at: later(30)
    });
    const report = { ...structuredClone(FULL_REPORT), url: REPORT.url };
    if (served) report.servedError = { code: "blocked", kind: "bot-wall", status: 403, title: "Blocked" };
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "overloaded" } }), { status: 529 });
    try {
      await processAuditJob(env, jobId, { runAudit: async () => report, privateAddressResolver: async () => false });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId)[0].status, "completed");
    assert.deepEqual(
      sent.filter((message) => [message.to].flat().includes("owner@client.example")),
      [],
      "the client gets nothing before the agency approves"
    );
    const [schedule] = db.rows("SELECT pending_client_report_id FROM audit_schedules WHERE id = ?", scheduleId);
    assert.ok(schedule.pending_client_report_id, "the report is held for approval");
    const review = sent.find((message) => [message.to].flat().includes(OWNER));
    assert.ok(review, "the agency is asked to approve");
    assert.match(review.subject, /Approve the report for Client Co/);
    assert.match(review.text, served ? /couldn’t reach the site/ : /summary for your client didn’t finish/);
    assert.match(review.text, /we won’t send this one/);
  });
}

test("agency clients carry a 12-week score line from every scored audit, like Sites, and none from a single audit", async () => {
  const { db, call } = world();
  const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const seed = (id, host, score, days, extra = {}) =>
    db.insert("audit_reports", {
      id,
      url: `https://${host}/`,
      origin: `https://${host}`,
      score,
      summary_json: "{}",
      report_json: "{}",
      created_at: ago(days),
      updated_at: ago(days),
      owner_email: OWNER,
      owner_session_hash: "s",
      target_host: host,
      expires_at: later(30),
      ...extra
    });
  seed("trend-1", "trend.example", 60, 1);
  seed("trend-2", "trend.example", 58, 3);
  seed("trend-3", "trend.example", 55, 9);
  seed("trend-4", "trend.example", 40, 20, { served_error: 1 });
  seed("trend-5", "trend.example", 50, 30);
  seed("trend-6", "trend.example", 10, 200);
  seed("thin-1", "thin.example", 70, 2);
  seed("thin-2", "thin.example", 65, 10);
  seed("one-1", "one.example", 80, 2);
  const listed = await (await call("GET", "/api/agency/clients")).json();
  const trend = listed.clients.find((client) => client.host === "trend.example");
  assert.deepEqual(
    trend.scoreHistory.map((point) => point.score),
    [50, 55, 58, 60]
  );
  assert.equal(trend.scoreChange, 2, "Change is since the previous audit, the same figure as Home's this week");
  assert.deepEqual(
    listed.clients.find((client) => client.host === "thin.example").scoreHistory.map((point) => point.score),
    [65, 70],
    "two audits draw a line, as Sites does"
  );
  assert.deepEqual(listed.clients.find((client) => client.host === "one.example").scoreHistory, []);
});

test("report domains say they're off until the server can route them", async () => {
  const { env, call } = world();
  let listed = await (await call("GET", "/api/report-domains")).json();
  assert.equal(listed.enabled, false);
  const added = await call("POST", "/api/report-domains", { domain: "reports.northlight.example" });
  assert.equal(added.status, 503);
  env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET = "reports.seofixkit.com";
  listed = await (await call("GET", "/api/report-domains")).json();
  assert.equal(listed.enabled, true);
});

test("a proposal counts one problem on several pages once, and its score is the report's score plus the listed gains", async () => {
  const { proposalPlan, proposalScore } = await import("../shared/proposal-scope.js");
  const report = {
    score: 48,
    findings: [
      { severity: "critical", title: "Missing meta description on home", pageUrl: "https://x/" },
      { severity: "critical", title: "Missing H1 on /pricing", pageUrl: "https://x/pricing" },
      { severity: "critical", title: "Missing meta description on /about", pageUrl: "https://x/about" }
    ],
    repairPlan: [
      { severity: "critical", title: "Missing meta description on home", scoreGain: 16 },
      { severity: "critical", title: "Missing H1 on /pricing", scoreGain: 12 },
      { severity: "critical", title: "Missing meta description on /about", scoreGain: 16 }
    ]
  };
  const plan = proposalPlan(report);
  assert.deepEqual(
    plan.map((item) => [item.title, item.pages, item.scoreGain]),
    [
      ["Missing meta description", 2, 16],
      ["Missing H1 on /pricing", 1, 12]
    ]
  );
  const items = proposalItems(report, ["Missing meta description on /about", "Missing H1 on /pricing"]);
  assert.equal(items.length, 2);
  assert.equal(proposalScore(report, items), 48 + 16 + 12);
  assert.equal(proposalScore(report, items.slice(0, 1)), 48 + 16);
  assert.equal(proposalScore({ ...report, score: 90 }, items), 100);
});

test("a proposal and the repair queue keep only fixes on the report's own site", async () => {
  const { proposalPlan, proposalScore } = await import("../shared/proposal-scope.js");
  const { deriveRepairQueueItems } = await import("../shared/repair-queue.js");
  const { sentProposalScope } = await import("../shared/agency-kit.js");
  const report = {
    url: "https://orbitbikes.example/",
    score: 53,
    repairPlan: [
      {
        severity: "warning",
        title: "Missing H1 on /bikes",
        pageUrl: "https://www.orbitbikes.example/bikes"
      },
      {
        severity: "warning",
        title: "Missing title on /shop",
        pageUrl: "https://shop.orbitbikes.example/"
      },
      {
        severity: "warning",
        title: "Hero image is lazy-loaded on /guides/oak-shelf-1",
        pageUrl: "https://fernway-supply.example/guides/oak-shelf-1"
      },
      { severity: "notice", title: "Refresh the buying guide" }
    ],
    findings: [
      { id: "f1", severity: "warning", title: "Missing H1 on /bikes", pageUrl: "https://www.orbitbikes.example/bikes" },
      { id: "f3", severity: "warning", title: "Missing title on /shop", pageUrl: "https://shop.orbitbikes.example/" },
      {
        id: "f2",
        severity: "warning",
        title: "Hero image is lazy-loaded on /guides/oak-shelf-1",
        pageUrl: "https://fernway-supply.example/guides/oak-shelf-1"
      }
    ]
  };
  assert.deepEqual(
    proposalPlan(report).map((item) => item.title),
    ["Missing H1 on /bikes", "Missing title on /shop"]
  );
  const items = proposalItems(report, []);
  assert.equal(items.length, 2);
  assert.equal(items[0].pageUrl, "https://www.orbitbikes.example/bikes");
  assert.equal(proposalScore(report, proposalItems(report, ["Hero image is lazy-loaded on /guides/oak-shelf-1"])), 53);
  assert.equal(proposalScore(report, items), 53 + 5 + 5);

  const stored = [
    ...items,
    {
      title: "Blog posts noindex on /blog/oak-shelf-1",
      severity: "warning",
      scoreGain: 9,
      pageUrl: "https://fernway-supply.example/blog/oak-shelf-1"
    }
  ];
  const scope = sentProposalScope(stored, 53, 98, "orbitbikes.example");
  assert.deepEqual(
    scope.items.map((item) => item.title),
    ["Missing H1 on /bikes", "Missing title on /shop"]
  );
  assert.equal(scope.projectedScore, 63);
  assert.equal(sentProposalScope(stored, null, null, "orbitbikes.example").items.length, 2);
  const html = proposalHtml({
    proposal: {
      title: "Plan",
      host: "orbitbikes.example",
      items: scope.items,
      score: 53,
      projectedScore: scope.projectedScore
    }
  });
  assert.doesNotMatch(html, /oak-shelf|Blog posts|Hero image/);

  const queue = deriveRepairQueueItems(report, [
    { id: "q1", issue_id: "old", title: "Blog posts noindex", page_url: "https://fernway-supply.example/blog/x" }
  ]);
  assert.ok(queue.length > 0);
  assert.ok(
    queue.every((item) => !item.pageUrl || item.pageUrl.includes("orbitbikes.example")),
    JSON.stringify(queue)
  );
  assert.ok(!queue.some((item) => /Hero image|noindex/.test(item.title)));
});

test("the new-look client panel counts what the report counts, worded as change since the last check", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../src/pages/beta/agency/", import.meta.url);
  const parts = readdirSync(dir).map((name) => new URL(name, dir));
  const source = [new URL("../src/pages/beta/AgencyPage.jsx", import.meta.url), ...parts]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  assert.match(source, /plural\(client\.toFix, "problem"\)\} to fix/);
  assert.match(source, /fixed since the last check/);
  assert.doesNotMatch(source, /page problem"\)\} found since/);
  assert.doesNotMatch(source, /since the audit before/);
  assert.doesNotMatch(source, /fixes you sent/);
});

test("the client proposal page and the report's To fix list show the same fixes, score and areas", async () => {
  const { withScoreGains } = await import("../shared/audit-engine.js");
  const { scoreFindings, countToFix } = await import("../shared/fix-patterns.js");
  const { fixFirst, openFindings, problemGroups } = await import("../shared/fix-order.js");
  const { ISSUE_CATEGORIES, issueCategory } = await import("../shared/issue-list.js");
  const page = (path) => `https://orbit.example${path}`;
  const findings = [
    {
      severity: "critical",
      title: "Canonical tag points to the staging site on /collections/ash-shelf-2",
      pageUrl: page("/collections/ash-shelf-2")
    },
    { severity: "warning", title: "Product schema has no price", pageUrl: page("/products/a") },
    { severity: "warning", title: "Product schema has no price", pageUrl: page("/products/b") },
    { severity: "notice", title: "Two or more pages share a title", pageUrl: page("/blog/a") },
    { severity: "notice", title: "Images have no width and height", pageUrl: page("/products/a") },
    { severity: "notice", title: "Images have no width and height", pageUrl: page("/products/b") },
    { severity: "notice", title: "Missing meta description", pageUrl: page("/guides/a") }
  ];
  const score = scoreFindings(findings);
  const repairPlan = withScoreGains(
    [
      ...findings.map((finding) => ({ ...finding, fix: `Fix: ${finding.title}` })),
      {
        severity: "warning",
        title: "Pages are losing search clicks and need a refresh",
        pageUrl: page("/blog/old"),
        source: "search-console-content-refresh",
        scoreGain: 9
      }
    ],
    findings,
    score
  );
  const report = { url: page("/"), score, findings, repairPlan };
  const { db, call } = world();
  db.insert("audit_reports", {
    id: "orbit-report-0001",
    url: report.url,
    origin: "https://orbit.example",
    score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "orbit.example",
    expires_at: later(30)
  });
  const issues = openFindings(report);
  const groups = problemGroups(issues);
  const label = (finding) => ISSUE_CATEGORIES.find((item) => item.key === issueCategory(finding)).label;
  const gainOf = (key) =>
    Number(repairPlan.find((item) => item.title === groups.find((group) => group.key === key).finding.title).scoreGain);
  const firstKeys = fixFirst(report, issues).map((fix) => groups.find((group) => fix.title.startsWith(group.key)).key);
  const reportAfter = score + firstKeys.reduce((sum, key) => sum + gainOf(key), 0);

  const proposalPage = async (items) => {
    const created = await call("POST", "/api/reports/orbit-report-0001/proposals", { items, price: 900 });
    assert.equal(created.status, 201);
    const { proposal } = await created.json();
    const html = await (await call("GET", `/p/${proposal.id}`)).text();
    const scope = html.slice(
      html.indexOf('<ol class="scope">'),
      html.indexOf("</ol>", html.indexOf('<ol class="scope">'))
    );
    return {
      titles: [...scope.matchAll(/<li><strong>([^<]+)<\/strong>/g)].map((match) => match[1]),
      areas: [...scope.matchAll(/<\/strong><span>([^<]+) · /g)].map((match) => match[1]),
      after: Number(html.match(/<b class="cl-after">(\d+)<\/b>/)[1])
    };
  };

  const all = await proposalPage([]);
  assert.equal(all.titles.length, countToFix(report));
  assert.ok(
    all.titles.includes("Canonical tag points to the staging site"),
    "a one-page fix is titled like the report's row, without its path"
  );
  assert.ok(!all.titles.includes("Pages are losing search clicks and need a refresh"));
  assert.deepEqual(
    all.areas,
    all.titles.map((title) => label(groups.find((group) => title.startsWith(group.key)).finding))
  );
  assert.equal(all.areas[all.titles.indexOf("Images have no width and height")], "Images");
  assert.equal(all.areas[all.titles.indexOf("Missing meta description")], "Content");
  assert.equal(all.after, Math.min(100, score + groups.reduce((sum, group) => sum + gainOf(group.key), 0)));

  const first = await proposalPage(firstKeys);
  assert.equal(first.titles.length, firstKeys.length);
  assert.equal(first.after, reportAfter);

  const { proposalDefaultPicks, proposalPlan } = await import("../shared/proposal-scope.js");
  const plan = proposalPlan(report);
  const picks = proposalDefaultPicks(plan);
  const withGain = firstKeys.filter((key) => gainOf(key) > 0);
  assert.deepEqual(
    plan.filter((item) => picks.includes(item.title)).map((item) => item.key),
    withGain,
    "the proposal starts with the fixes the report's score path counts"
  );
});

test("sharing a report starts from the client name the agency already uses for that site", async () => {
  const { db, call } = world();
  const named = async () => (await (await call("GET", "/api/reports/client-report-0001/shares")).json()).clientName;
  assert.equal(await named(), "");
  db.insert("agency_proposals", {
    id: "proposal-old",
    owner_email: OWNER,
    report_id: "client-report-0001",
    host: "client.example",
    client_name: "Client Company",
    title: "Fix plan",
    items_json: "[]",
    created_at: now(),
    updated_at: now()
  });
  assert.equal(await named(), "Client Company");
  db.insert("agency_clients", {
    owner_email: OWNER,
    host: "client.example",
    name: "Client Co",
    created_at: now(),
    updated_at: now()
  });
  assert.equal(await named(), "Client Co", "the name set on Clients wins over an older proposal's");
});

test("a client link paused by a lapsed plan names the agency, and the agency sees why", async () => {
  const { db, env, call } = world();
  env.SEOFIXKIT_TEASER_REPORTS = "true";
  const saved = await call("POST", "/api/branding", { agencyName: "Northlight Digital" });
  assert.equal(saved.status, 200, await saved.text());
  const share = await (await call("POST", "/api/reports/client-report-0001/share", { clientName: "Client Co" })).json();
  let list = await call("GET", "/api/reports/client-report-0001/shares");
  assert.equal(list.status, 200);
  await db
    .prepare("UPDATE offer_entitlements SET status = 'cancelled', revoked_at = ?")
    .bind(new Date(Date.now() - 60 * 86_400_000).toISOString())
    .run();
  const page = await call("GET", `/r/${share.share.id}`);
  assert.equal(page.status, 403);
  const html = await page.text();
  assert.match(html, /Ask Northlight Digital for a new link\./);
  assert.doesNotMatch(html, /SEO Fix Kit plan/);
  const pdf = await call("GET", `/r/${share.share.id}.pdf`);
  assert.equal(pdf.status, 403);
  assert.match((await pdf.json()).error, /Ask Northlight Digital for a new link\./);
  list = await call("GET", "/api/reports/client-report-0001/shares");
  assert.equal(list.status, 402);
  assert.equal((await list.json()).code, "PLAN_REQUIRED");
});

test("an expired or unknown client link keeps the agency's branding and hides the client's site and score", async () => {
  const { db, env, call } = world();
  await call("POST", "/api/branding", { agencyName: "Northlight Digital" });
  const share = await (await call("POST", "/api/reports/client-report-0001/share", { clientName: "Client Co" })).json();
  db.sqlite.prepare("UPDATE report_share_links SET expires_at = ?").run(new Date(Date.now() - 1000).toISOString());
  const expired = await call("GET", `/r/${share.share.id}`);
  assert.equal(expired.status, 404);
  const html = await expired.text();
  assert.match(html, /<meta property="og:site_name" content="Northlight Digital" \/>/);
  assert.doesNotMatch(html, /SEO Fix Kit/);
  assert.doesNotMatch(html, /client\.example|Client Co|>62</);
  assert.match(html, /Ask Northlight Digital for a new link\./, "a dead link names the agency under its logo");
  assert.doesNotMatch(html, /Ask the sender/);
  db.sqlite.prepare("UPDATE report_share_links SET expires_at = NULL, status = 'active'").run();
  db.sqlite.prepare("UPDATE audit_reports SET expires_at = ?").run(new Date(Date.now() - 1000).toISOString());
  const deleted = await call("GET", `/r/${share.share.id}`);
  assert.equal(deleted.status, 404);
  assert.match(await deleted.text(), /This report no longer exists\. Ask Northlight Digital for a new link\./);

  db.insert("report_domains", {
    id: "dom-1",
    owner_email: OWNER,
    domain: "reports.northlight.example",
    verification_token: "t",
    status: "verified",
    created_at: now(),
    updated_at: now(),
    verified_at: now()
  });
  for (const path of ["/r/00000000-0000-4000-8000-000000000000", "/r/not-a-link"]) {
    const unknown = await app.fetch(new Request(`https://reports.northlight.example${path}`), env, ctx);
    assert.equal(unknown.status, 404);
    const page = await unknown.text();
    assert.match(page, /og:site_name" content="Northlight Digital"/, path);
    assert.doesNotMatch(page, /SEO Fix Kit/, path);
    assert.match(page, /Ask Northlight Digital for a new link\./, path);
  }
  const stranger = await (
    await app.fetch(new Request(`${ORIGIN}/r/00000000-0000-4000-8000-000000000000`), env, ctx)
  ).text();
  assert.match(stranger, /og:site_name" content="SEO Fix Kit"/);
  assert.match(stranger, /Ask the sender for a new link\./, "an unbranded dead link keeps the sender");
});

test("a proposal carries a dated next step: the client page shows it, and the agency is reminded in the app once it passes unanswered", async () => {
  const { db, call, sent } = world();
  const { followUpDue, defaultNextStepOn, cleanNextStepOn } = await import("../shared/proposal-follow-up.js");
  const { shownNextStepOn } = await import("../shared/proposal-shown-day.js");
  const today = new Date().toISOString().slice(0, 10);

  const plain = await (
    await call("POST", "/api/reports/client-report-0001/proposals", { items: ["Missing title"], price: 500 })
  ).json();
  assert.equal(plain.proposal.nextStepOn, defaultNextStepOn());
  assert.equal(plain.proposal.nextStep, "");
  assert.equal(plain.proposal.followUpDue, false);
  const plainHtml = await (await call("GET", `/p/${plain.proposal.id}`, null, { cookie: "" })).text();
  assert.ok(plainHtml.includes("Next step"));
  assert.ok(plainHtml.includes("Reply to say yes or ask questions"));

  const named = await (
    await call("POST", "/api/reports/client-report-0001/proposals", {
      items: ["Missing title"],
      price: 500,
      bookingUrl: "https://cal.example/acme",
      nextStep: "Sign the scope on our call",
      nextStepOn: defaultNextStepOn(Date.now() + 86_400_000)
    })
  ).json();
  const namedHtml = await (await call("GET", `/p/${named.proposal.id}`, null, { cookie: "" })).text();
  assert.ok(namedHtml.includes("Sign the scope on our call"));
  assert.match(namedHtml, /By [^<]*20\d\d/);

  const past = await call("POST", "/api/reports/client-report-0001/proposals", {
    items: ["Missing title"],
    price: 500,
    nextStepOn: "2001-01-01"
  });
  assert.equal(past.status, 400);
  assert.equal(cleanNextStepOn("not a date"), defaultNextStepOn());
  assert.equal(cleanNextStepOn("2026-02-30"), defaultNextStepOn());

  db.sqlite.prepare(`UPDATE agency_proposals SET next_step_on = '2001-01-01' WHERE id = ?`).run(plain.proposal.id);
  let list = await (await call("GET", "/api/agency/proposals")).json();
  assert.equal(list.followUps, 1);
  assert.equal(list.proposals.find((row) => row.id === plain.proposal.id).followUpDue, true);
  assert.equal(list.proposals.find((row) => row.id === named.proposal.id).followUpDue, false);
  const emailsBefore = sent.length;

  assert.equal(
    (await call("PUT", `/api/agency/proposals/${plain.proposal.id}/answer`, { answer: "maybe" })).status,
    400
  );
  const answered = await (
    await call("PUT", `/api/agency/proposals/${plain.proposal.id}/answer`, { answer: "yes" })
  ).json();
  assert.equal(answered.proposal.answer, "yes");
  assert.ok(answered.proposal.answeredAt);
  list = await (await call("GET", "/api/agency/proposals")).json();
  assert.equal(list.followUps, 0);
  const answeredHtml = await (await call("GET", `/p/${plain.proposal.id}`, null, { cookie: "" })).text();
  assert.ok(!answeredHtml.includes(`class="notice next-step"`));
  assert.ok(
    !sent.slice(emailsBefore).some((message) => !String(message.to).includes(OWNER)),
    "never emails the client"
  );

  await call("PUT", `/api/agency/proposals/${plain.proposal.id}/answer`, { answer: "" });
  assert.equal((await (await call("GET", "/api/agency/proposals")).json()).followUps, 1);
  assert.equal((await call("PUT", "/api/agency/proposals/nope/answer", { answer: "no" })).status, 404);

  assert.equal(followUpDue({ next_step_on: "2001-01-01", answer: "" }), true);
  assert.equal(followUpDue({ next_step_on: today, answer: "" }), false);
  assert.equal(followUpDue({ next_step_on: "2001-01-01", answer: "no" }), false);
  assert.equal(followUpDue({ next_step_on: "" }), false);

  const created = "2026-12-20T10:00:00.000Z";
  assert.equal(
    shownNextStepOn({ nextStepOn: "2001-01-01", createdAt: created }),
    "",
    "a date before the proposal is not shown"
  );
  assert.equal(shownNextStepOn({ nextStepOn: "2026-13-45", createdAt: created }), "");
  assert.equal(shownNextStepOn({ nextStepOn: "", createdAt: created }), "");
  assert.equal(shownNextStepOn({ nextStepOn: "2026-12-20", createdAt: created }), "2026-12-20");
  assert.equal(shownNextStepOn({ next_step_on: "2027-01-08", created_at: created }), "2027-01-08");
});

test("portal fixes show a translated severity badge and translated labels, and the eyebrow drops in the new look", () => {
  const fixes = [{ id: "a1", title: "Add a title", severity: "critical", page: "/services", change: "Write one." }];
  const english = portalFixesHtml({ fixes, action: "/x", csrf: "c" });
  assert.match(english, /<span class="badge badge-critical">critical<\/span> \/services/);
  assert.doesNotMatch(english, /critical · /);
  assert.match(english, /<p class="eyebrow cl-old">Your approval<\/p><h2>Fixes waiting for you<\/h2>/);
  const german = portalFixesHtml({ fixes, action: "/x", csrf: "c", notice: "approved", t: clientTranslator("de") });
  assert.match(german, /<span class="badge badge-critical">kritisch<\/span>/);
  assert.match(german, /<p class="eyebrow cl-old">Ihre Freigabe<\/p><h2>Korrekturen, die auf Sie warten<\/h2>/);
  assert.match(german, />Freigeben<\/button>/);
  assert.match(german, /<summary>Ablehnen<\/summary>/);
  assert.match(german, />Notiz für Ihre Agentur \(optional\)<\/label>/);
  assert.match(german, />Korrektur ablehnen<\/button>/);
  assert.match(german, /Ihre Agentur weiß jetzt, dass Sie die Korrektur freigegeben haben\./);
  assert.doesNotMatch(german, /Approve|Reject|Your approval|Note for your agency/);
  assert.equal(portalFixesHtml({ fixes: [], action: "/x", csrf: "c", notice: "bogus" }), "");
});

test("every area a proposal can show has a name in each client language", async () => {
  const { ISSUE_CATEGORIES } = await import("../shared/issue-list.js");
  const { CLIENT_LANGUAGES, clientText, hasClientStrings } = await import("../shared/client-locale.js");
  for (const language of Object.keys(CLIENT_LANGUAGES).filter((code) => hasClientStrings(code))) {
    for (const { label } of ISSUE_CATEGORIES) {
      const name = clientText(language, `area_${label}`);
      assert.ok(name && !name.startsWith("area_"), `${language}: ${label}`);
    }
  }
  assert.equal(clientText("de", "area_Images"), "Bilder");
  assert.equal(clientText("fr", "area_Content"), "Contenu");
});

test("portal fixes name the home page instead of a bare slash, and the reject button sits beside approve", () => {
  const fixes = [{ id: "h1", title: "Add a title", severity: "high", page: "/" }];
  const german = portalFixesHtml({ fixes, action: "/x", csrf: "c", t: clientTranslator("de") });
  assert.match(german, /<span class="badge badge-high">[^<]+<\/span> Startseite<\/span>/);
  assert.doesNotMatch(german, /<\/span> \/<\/span>/);
  assert.match(portalFixesHtml({ fixes, action: "/x", csrf: "c" }), /<\/span> Home page<\/span>/);
  assert.match(german, /\.portal-fix-actions details \{ flex: 0 1 auto; \}/);
  assert.match(german, /\.portal-fix-actions details\[open\] \{ flex: 1 1 220px; \}/);
  assert.match(
    german,
    /@media \(max-width: 480px\) \{ \.portal-fix-actions details\[open\] \{ flex-basis: 100%; \} \}/
  );
  assert.doesNotMatch(german, /flex: 1 1 260px/);
});

test("the repair queue lists a fix once when the repair plan names the same problem and page as a finding", async () => {
  const { deriveRepairQueueItems } = await import("../shared/repair-queue.js");
  const page = (path) => `https://orbit.example${path}`;
  const report = {
    url: "https://orbit.example/",
    findings: [
      {
        id: "c1",
        severity: "critical",
        title: "Canonical tag points to the staging site on /collections/oak",
        pageUrl: page("/collections/oak"),
        pageLabel: "/collections/oak"
      },
      {
        id: "c2",
        severity: "critical",
        title: "Canonical tag points to the staging site on /collections/ash",
        pageUrl: page("/collections/ash"),
        pageLabel: "/collections/ash"
      },
      { id: "m1", severity: "notice", title: "Missing meta description on home", pageUrl: page("/"), pageLabel: "home" }
    ],
    repairPlan: [
      {
        severity: "critical",
        title: "Canonical tag points to the staging site on /collections/oak",
        pageUrl: page("/collections/oak"),
        acceptance: "The canonical points at the live URL.",
        scoreGain: 16
      },
      { severity: "notice", title: "Missing meta description", scoreGain: 3 }
    ]
  };
  const saved = [
    {
      id: "q-old",
      issue_id: "repair-1-canonical-tag-points-to-the-staging-site",
      title: "Canonical tag points to the staging site on /collections/oak",
      page_url: page("/collections/oak"),
      source_kind: "repair_plan",
      status: "open"
    }
  ];
  const queue = deriveRepairQueueItems(report, saved);
  assert.deepEqual(
    queue.map((item) => item.issueId),
    ["c1", "m1", "c2"]
  );
  assert.equal(queue[0].acceptance, "The canonical points at the live URL.");
});

test("the repair queue puts each problem's first page in To fix order before the rest of its pages", async () => {
  const { buildBusyReport } = await import("../e2e/fixtures/busy-report.mjs");
  const { deriveRepairQueueItems } = await import("../shared/repair-queue.js");
  const { toFixList } = await import("../shared/fix-order.js");
  const { issuePatternKey } = await import("../shared/fix-patterns.js");
  const report = buildBusyReport();
  const order = toFixList(report).map((item) => String(item.key));
  const firstTwelve = deriveRepairQueueItems(report)
    .slice(0, 12)
    .map((item) => issuePatternKey(item.title));
  assert.deepEqual(firstTwelve.slice(0, order.length), order);
  assert.ok(firstTwelve.includes("Hero image is lazy-loaded, so it paints late"));
  assert.equal(new Set(deriveRepairQueueItems(report).map((item) => item.title)).size, 100);
});

test("the repair queue follows the To fix order and keeps every problem when one problem has 100+ pages", async () => {
  const { deriveRepairQueueItems, REPAIR_QUEUE_ITEM_LIMIT } = await import("../shared/repair-queue.js");
  const page = (path) => `https://orbit.example${path}`;
  const finding = (id, severity, title, path) => ({ id, severity, title: `${title} on ${path}`, pageUrl: page(path) });
  const report = {
    url: "https://orbit.example/",
    findings: [
      ...Array.from({ length: 120 }, (_, index) =>
        finding(`price-${index}`, "warning", "Product schema has no price", `/products/p-${index}`)
      ),
      ...Array.from({ length: 3 }, (_, index) =>
        finding(`alt-${index}`, "notice", "Images missing alt attributes", `/blog/b-${index}`)
      ),
      finding("canonical", "critical", "Canonical tag points to the staging site", "/collections/a")
    ],
    repairPlan: [
      {
        severity: "critical",
        title: "Canonical tag points to the staging site on /collections/a",
        pageUrl: "https://elsewhere.example/collections/a",
        scoreGain: 16
      }
    ]
  };
  const queue = deriveRepairQueueItems(report);
  assert.equal(queue.length, REPAIR_QUEUE_ITEM_LIMIT);
  assert.equal(queue[0].issueId, "canonical");
  assert.match(queue[1].title, /^Product schema has no price/);
  assert.match(queue[2].title, /^Images missing alt attributes/);
  assert.match(queue.at(-1).title, /^Product schema has no price/);
  assert.deepEqual(
    queue.map((item) => item.priority),
    queue.map((_, index) => index + 1)
  );
});

test("two overlapping releases of a held report email the client once", async () => {
  const { db, env, sent } = world();
  const { mergeRecipients } = await import("../worker/lib/client-reports.js");
  const { holdClientReport, releaseHeldClientReports } = await import("../worker/lib/client-send.js");
  const schedule = {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "client.example",
    status: "active",
    interval_days: 7,
    max_pages: 10,
    next_run_at: later(7),
    client_emails_json: JSON.stringify(mergeRecipients([], ["owner@client.example"])),
    client_name: "Client Co",
    client_summary_mode: "review",
    created_at: now(),
    updated_at: now()
  };
  db.insert("audit_schedules", schedule);
  await holdClientReport(env, schedule, "client-report-0001", new Date(Date.now() - 73 * 3_600_000).toISOString());
  const runs = await Promise.all([releaseHeldClientReports(env), releaseHeldClientReports(env)]);
  assert.equal(runs[0].sent + runs[1].sent, 1);
  assert.deepEqual(
    sent.map((message) => message.to),
    ["owner@client.example"]
  );
});

test("portal invites are capped a day, skip clients who opted out, and a quick re-add sends no new invite", async () => {
  const { db, call, sent } = world();
  const { PORTAL_INVITES_PER_ADDRESS_PER_DAY, PORTAL_INVITES_PER_DAY } = await import("../worker/routes/agency.js");
  const invitesTo = (email) => sent.filter((message) => message.to === email).length;
  const add = async (email) =>
    (await call("POST", "/api/agency/clients/client.example/portal-users", { email })).json();
  const removeAll = () => db.rows("UPDATE client_portal_users SET revoked_at = ? WHERE revoked_at IS NULL", now());

  const first = await add("boss@client.example");
  assert.equal(first.invited, true);
  assert.equal(invitesTo("boss@client.example"), 1);
  for (let cycle = 0; cycle < 5; cycle += 1) {
    removeAll();
    const again = await add("boss@client.example");
    assert.equal(again.restored, true, "a login removed less than a day ago comes back without an email");
    assert.equal(again.invited, undefined);
  }
  assert.equal(invitesTo("boss@client.example"), 1, "add and remove cycles don't mail the same person again");

  db.rows("UPDATE client_portal_users SET revoked_at = ?", new Date(Date.now() - 2 * 86_400_000).toISOString());
  for (let cycle = 0; cycle < 5; cycle += 1) {
    await add("boss@client.example");
    db.rows("UPDATE client_portal_users SET revoked_at = ?", new Date(Date.now() - 2 * 86_400_000).toISOString());
  }
  assert.equal(
    invitesTo("boss@client.example"),
    PORTAL_INVITES_PER_ADDRESS_PER_DAY,
    "one address gets 3 invites a day"
  );

  db.insert("client_report_suppressions", { owner_email: OWNER, email: "gone@client.example", created_at: now() });
  const opted = await add("gone@client.example");
  assert.equal(opted.invited, false, "a client who unsubscribed from this agency gets no invite");
  assert.equal(invitesTo("gone@client.example"), 0);

  sent.length = 0;
  let refused = 0;
  for (let index = 0; index < PORTAL_INVITES_PER_DAY + 5; index += 1) {
    const result = await add(`person${index}@client.example`);
    if (result.invited === false) refused += 1;
  }
  assert.ok(sent.length < PORTAL_INVITES_PER_DAY, `the workspace's daily cap holds (${sent.length} sent)`);
  assert.ok(refused >= 5);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM client_portal_users WHERE revoked_at IS NULL")[0].n > 50, true);
});

test("failed client emails are recorded with their workspace and show in admin alerts and the agency page", async () => {
  const { db, env, call } = world();
  const { clientEmailAlerts, clientEmailHealth } = await import("../worker/lib/client-email-health.js");
  env.EMAIL = {
    send: async () => {
      throw Object.assign(new Error("Sender domain not onboarded"), { code: "E_SENDER_DOMAIN_NOT_AVAILABLE" });
    }
  };
  const added = await (
    await call("POST", "/api/agency/clients/client.example/portal-users", { email: "boss@client.example" })
  ).json();
  assert.equal(added.invited, false);
  const base = new URL(added.portalUrl).pathname;
  const login = await app.fetch(
    new Request(`${ORIGIN}${base}/login`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email: "boss@client.example" }).toString()
    }),
    env,
    ctx
  );
  assert.equal(login.status, 200);

  const failed = db.rows("SELECT tag, status, error, owner_hash FROM email_sends WHERE status = 'failed'");
  assert.deepEqual(failed.map((row) => row.tag).sort(), ["client-portal-invite", "client-portal-login"]);
  assert.ok(failed.every((row) => row.error === "E_SENDER_DOMAIN_NOT_AVAILABLE"));
  assert.ok(failed.every((row) => row.owner_hash === createHash("sha256").update(OWNER).digest("hex")));
  assert.equal(failed.length, 2, "a permanent error is not retried");
  const logged = db.rows("SELECT path FROM server_errors").map((row) => row.path);
  assert.ok(logged.includes("client-email:client-portal-login"));
  assert.ok(logged.includes("client-email:client-portal-invite"));

  const health = await clientEmailHealth(env);
  assert.equal(health.failed24h, 2);
  assert.equal(health.failedWorkspaces24h, 1);
  assert.equal(health.loginFailed24h, 1);
  const alerts = await clientEmailAlerts(env);
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["client-email-failures"]
  );

  const clients = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(clients.clientEmailFailures.count, 2);
  assert.equal(clients.clientEmailFailures.signIns, 1);
  assert.equal(clients.clientEmailFailures.invites, 1);
});

test("a shared report counts as opened only on a real visit by someone other than the agency", async () => {
  const { db, call } = world();
  const created = await call("POST", "/api/reports/client-report-0001/share", { clientName: "Client Co" });
  const share = await created.json();
  const path = `/r/${share.share.id}`;
  const viewed = () => db.rows(`SELECT last_viewed_at FROM report_share_links`)[0].last_viewed_at;
  const opened = async () =>
    (await (await call("GET", "/api/agency/clients/client.example/log")).json()).entries.some(
      (entry) => entry.text === "Client opened the shared report"
    );
  assert.equal((await call("GET", path, null, { cookie: "", "user-agent": "Slackbot-LinkExpanding 1.0" })).status, 200);
  await call("GET", path, null, { cookie: "", "user-agent": "Mozilla/5.0 (compatible; Mimecast/1.0)" });
  await call("HEAD", path, null, { cookie: "", "user-agent": BROWSER });
  await call("GET", path, null, { cookie: "", "user-agent": BROWSER, "sec-purpose": "prefetch" });
  await call("GET", path, null, { "user-agent": BROWSER });
  assert.equal(viewed(), null);
  assert.equal(await opened(), false);
  await call("GET", path, null, { cookie: "", "user-agent": BROWSER });
  assert.ok(viewed());
  assert.equal(await opened(), true);
});

test("the client summary review email only uses email colours the layout defines", () => {
  for (const held of [false, true]) {
    const message = summaryReviewMessage({
      clientName: "Acme",
      host: "acme.example",
      headline: "Two fixes this week",
      reviewUrl: "https://seofixkit.com/r/1",
      held
    });
    assert.doesNotMatch(message.html, /color:(?!#|rgb)[a-z]/i);
  }
});
