import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import {
  AI_FIX_LIMITS,
  descriptionPixels,
  opsFromDrafts,
  pagesNeedingMeta,
  titlePixels,
  validDescription,
  validTitle
} from "../shared/ai-page-fixes.js";
import { edgeWorkerScript } from "../shared/fix-apply/edge.js";
import { readHeadFields, validateOp } from "../shared/fix-apply/ops.js";
import { saveConnection } from "../worker/lib/fix-connections.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const REPORT = "acme-ai-report";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0)
);

const page = (url, title, description, images = []) => ({
  url,
  finalUrl: url,
  ok: true,
  status: 200,
  static: {
    title,
    description,
    h1s: [title.split(" | ")[0]],
    headings: [{ level: "h2", text: "Who we are" }],
    leadText: "Acme Widgets builds sturdy steel widgets for workshops and factories across Europe since 1998.",
    bodyText: "Acme Widgets builds sturdy steel widgets. By Jane Doe, Head of Engineering.",
    lang: "en",
    schemaTypes: [],
    images
  }
});

const REPORT_JSON = {
  url: `${SITE}/`,
  pages: [
    page(`${SITE}/`, "Steel widgets for workshops | Acme Widgets", "Sturdy steel widgets for workshops."),
    page(`${SITE}/about`, "About | Acme Widgets", "", [{ src: `${SITE}/img/team.jpg`, hasAlt: false }])
  ]
};

function fakeAnthropic(calls) {
  return async (init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const content = body.messages[0].content;
    const hasImage = content.some((block) => block.type === "image");
    const asking = body.output_config.format.schema.required.includes("answer");
    const payload = asking
      ? {
          answer: "Start with the missing meta description on /about.\n\nThen add alt text to the team photo.",
          findings: ["Made-up finding"]
        }
      : hasImage
        ? {
            images: [
              {
                src: `${SITE}/img/team.jpg`,
                alt: "Image of the Acme engineering team in the workshop",
                decorative: false
              }
            ]
          }
        : {
            pages: JSON.parse(content.at(-1).text.split("\n").at(-1)).map((fact) => ({
              url: fact.url,
              title: fact.url.endsWith("/about") ? "About Acme Widgets, steel widget makers | Acme" : "x",
              description:
                "Meet the team behind Acme Widgets: steel widgets for workshops and factories, built in Europe since 1998.",
              opening:
                "Acme Widgets makes sturdy steel widgets for workshops and factories, and has built them in Europe since 1998.",
              about: { name: "Steel widgets", type: "Product" },
              mentions: [{ name: "Europe", type: "Place" }],
              author_name: "Jane Doe",
              author_role: "Head of Engineering"
            }))
          };
    return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(payload) }] });
  };
}

function installFetch(wp, calls) {
  const anthropic = fakeAnthropic(calls);
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(url).hostname;
    if (host === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (host === "api.anthropic.com") return anthropic(init);
    if (url === `${SITE}/img/team.jpg`) return new Response(PNG, { headers: { "content-type": "image/png" } });
    if (host === "acme-widgets.example") return wp.handle(url, init);
    throw new Error(`Unexpected fetch to ${url}`);
  };
  return () => {
    globalThis.fetch = original;
  };
}

test("AI fixes: paid only, drafts within limits, approve, preview and apply alt text and meta in WordPress, then undo", async (t) => {
  const wp = fakeWordPress();
  const calls = [];
  t.after(installFetch(wp, calls));
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    AI_VISIBILITY_ANTHROPIC_API_KEY: "sk-test"
  };
  db.insert("audit_reports", {
    id: REPORT,
    url: REPORT_JSON.url,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT_JSON),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  const call = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: body ? "POST" : "GET",
        headers: { cookie: `sfk_beta_session=${token}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );

  const locked = await (await call(`/api/reports/${REPORT}/ai-fixes`)).json();
  assert.equal(locked.unlocked, false);
  assert.equal(locked.imagesNeedingAlt, 1);
  assert.equal((await call(`/api/reports/${REPORT}/ai-fixes/generate`, {})).status, 402);
  assert.equal(calls.length, 0, "no model call before payment");

  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    paid_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  const generated = await call(`/api/reports/${REPORT}/ai-fixes/generate`, {});
  assert.equal(generated.status, 200, await generated.clone().text());
  const { drafts } = await generated.json();
  assert.equal(calls.length, 2, "one page batch and one image batch");
  assert.equal(calls[1].messages[0].content[0].source.type, "base64");
  const byKind = (kind, url = `${SITE}/about`) => drafts.find((draft) => draft.kind === kind && draft.pageUrl === url);
  assert.equal(byKind("title").value, "About Acme Widgets, steel widget makers | Acme");
  assert.equal(byKind("title", `${SITE}/`), undefined, "a too-short title is dropped");
  assert.equal(byKind("alt").value, "The Acme engineering team in the workshop");
  const schema = JSON.parse(byKind("schema").value);
  assert.equal(schema.about.name, "Steel widgets");
  assert.equal(schema.author.name, "Jane Doe");
  assert.ok(byKind("opening"));
  const spend = db.rows("SELECT * FROM vendor_spend WHERE owner_email = 'owner@example.com'");
  assert.equal(spend[0].calls, 2);

  const approve = drafts.filter((draft) => ["title", "alt"].includes(draft.kind)).map((draft) => draft.id);
  const reviewed = await (
    await call(`/api/reports/${REPORT}/ai-fixes/review`, { ids: approve, status: "approved" })
  ).json();
  assert.equal(reviewed.drafts.filter((draft) => draft.status === "approved").length, 2);

  const connectionId = await saveConnection(env, {
    ownerEmail: OWNER,
    provider: "wordpress",
    siteHost: "acme-widgets.example",
    accountLabel: "editor",
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  });
  const overview = await (await call(`/api/reports/${REPORT}/cms-fixes`)).json();
  const altOp = overview.candidates.find((op) => op.key === `alt:${SITE}/img/team.jpg`);
  assert.equal(altOp.value, "The Acme engineering team in the workshop");
  const preview = await (await call(`/api/reports/${REPORT}/cms-fixes/preview`, { connectionId })).json();
  const altRow = preview.rows.find((row) => row.key === altOp.key);
  assert.equal(altRow.before, null);
  assert.equal(altRow.label, "image alt text");

  const ops = preview.rows.map((row) => ({
    pageUrl: row.pageUrl,
    key: row.key,
    value: row.after,
    issueIds: row.issueIds
  }));
  const applied = await call(`/api/reports/${REPORT}/cms-fixes/apply`, { connectionId, ops });
  assert.equal(applied.status, 201, await applied.clone().text());
  const { application } = await applied.json();
  assert.equal(wp.posts[12].images[`${SITE}/img/team.jpg`], "The Acme engineering team in the workshop");
  assert.equal(wp.posts[12].fields.title, "About Acme Widgets, steel widget makers | Acme");

  const verify = await (await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/verify`, {})).json();
  assert.ok(verify.application.verify.results.find((row) => row.key === altOp.key).ok);

  const undone = await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/rollback`, {});
  assert.equal(undone.status, 200);
  assert.equal(wp.posts[12].images[`${SITE}/img/team.jpg`], null);

  const asked = await call(`/api/reports/${REPORT}/assistant`, { question: "What should I fix first?" });
  assert.equal(asked.status, 200, await asked.clone().text());
  const answer = await asked.json();
  assert.match(answer.answer, /meta description on \/about\.\n\nThen/);
  assert.deepEqual(answer.findings, [], "finding titles the report doesn't hold are dropped");
  const prompt = calls.at(-1).messages[0].content[0].text;
  assert.ok(prompt.includes(`${SITE}/about`) && prompt.endsWith("Question: What should I fix first?"));
  assert.equal((await call(`/api/reports/${REPORT}/assistant`, { question: "x" })).status, 400);
});

test("AI fixes: limits hold for any model output, and alt ops round-trip through the edge worker", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 260 }), fc.string({ maxLength: 260 }), (title, description) => {
      const t = validTitle(title);
      if (t) assert.ok(titlePixels(t) <= AI_FIX_LIMITS.titlePx && t.length >= AI_FIX_LIMITS.titleMinChars);
      const d = validDescription(description);
      if (d) assert.ok(descriptionPixels(d) <= AI_FIX_LIMITS.descriptionPx && d.length <= 160);
    })
  );
  assert.equal(validTitle("WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"), "", "wide letters overflow 580px");
  assert.ok(titlePixels("iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii") < AI_FIX_LIMITS.titlePx);
  assert.ok(
    pagesNeedingMeta(REPORT_JSON).some(
      (row) => row.url === `${SITE}/about` && row.reasons.includes("no meta description")
    )
  );

  const src = `${SITE}/img/team.jpg`;
  const decorative = validateOp({ pageUrl: `${SITE}/about`, key: `alt:${src}`, value: "" }, "acme-widgets.example");
  assert.equal(decorative.ok, true, "empty alt marks a decorative image");
  assert.equal(validateOp({ pageUrl: `${SITE}/about`, key: "alt:javascript:alert(1)", value: "x" }).ok, false);
  const ops = opsFromDrafts(
    [
      { status: "approved", kind: "alt", pageUrl: `${SITE}/about`, target: src, value: "Team photo" },
      { status: "approved", kind: "schema", pageUrl: `${SITE}/about`, target: "", value: '{"@type":"WebPage"}' },
      { status: "draft", kind: "title", pageUrl: `${SITE}/about`, target: "", value: "Not approved" }
    ],
    [{ pageUrl: `${SITE}/about`, key: "jsonLd", value: '{"@context":"https://schema.org","@type":"FAQPage"}' }]
  );
  assert.equal(ops.length, 2);
  assert.deepEqual(
    JSON.parse(ops[0].value)["@graph"].map((node) => node["@type"]),
    ["FAQPage", "WebPage"]
  );
  assert.match(edgeWorkerScript(ops, { siteHost: "acme-widgets.example" }), /img\[src\]/);
  const live = readHeadFields(
    `<html><head></head><body><img src="/img/team.jpg" alt="Team photo"></body></html>`,
    `${SITE}/about`
  );
  assert.equal(live.imageAlts[src], "Team photo");
});

test("AI fixes answer with the paused message once today's AI budget is used up, and the plan allowance is not charged", async (t) => {
  const wp = fakeWordPress();
  const calls = [];
  t.after(installFetch(wp, calls));
  const db = createTestD1();
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "sk-test", AI_SPEND_DAILY_USD: "0" };
  db.insert("audit_reports", {
    id: REPORT,
    url: REPORT_JSON.url,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT_JSON),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    paid_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  const response = await app.fetch(
    new Request(`${ORIGIN}/api/reports/${REPORT}/ai-fixes/generate`, {
      method: "POST",
      headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
      body: "{}"
    }),
    env,
    ctx
  );
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, "AI_BUDGET_PAUSED");
  assert.match(body.error, /paused until midnight UTC/);
  assert.equal(calls.length, 0, "no model call once the day's AI budget is used up");
  const charged = db.rows(`SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = '${OWNER}'`);
  assert.equal(charged[0].usd, 0, "the customer's monthly allowance is refunded");
});
