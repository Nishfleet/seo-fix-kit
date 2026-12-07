import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const now = () => new Date().toISOString();
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

const REPORT = {
  url: "https://acme.example/",
  score: 70,
  summary: { critical: 1, warnings: 1, notices: 0, pagesScanned: 3 },
  findings: [{ severity: "critical", title: "Missing title", why: "w", fix: "Add a title." }],
  repairPlan: [{ severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 8 }]
};

function seedKey(db, owner) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  return secret;
}

function report(db, id, host, score, createdAt) {
  db.insert("audit_reports", {
    id,
    url: `https://${host}/`,
    origin: `https://${host}`,
    score,
    summary_json: "{}",
    report_json: JSON.stringify({ ...REPORT, url: `https://${host}/`, score }),
    created_at: createdAt,
    updated_at: createdAt,
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: host,
    expires_at: later(30)
  });
}

function world({ agency = true } = {}) {
  const db = createTestD1();
  if (agency)
    db.insert("offer_entitlements", {
      id: "ent-1",
      owner_email: OWNER,
      offer_key: "agency_workspace",
      status: "active",
      created_at: now(),
      updated_at: now()
    });
  report(db, "acme-report-old", "acme.example", 60, ago(7));
  report(db, "acme-report-new", "acme.example", 70, ago(1));
  report(db, "bolt-report-new", "bolt.example", 50, ago(1));
  const hooks = [];
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "key" };
  const key = seedKey(db, OWNER);
  const call = (path, { method = "GET", body, bearer = key, headers = {} } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${bearer}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, key, call, hooks };
}

async function mcp(call, name, args) {
  const response = await call("/mcp", {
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
  const result = JSON.parse(data || text).result;
  return { ...result, json: JSON.parse(result.content[0].text) };
}

test("agency clients, comparisons, notes and client links work over /v1 with an API key", async () => {
  const { call, db } = world();
  const list = await (await call("/v1/agency/clients")).json();
  const byHost = Object.fromEntries(
    list.clients.map((client) => [client.host, [client.lastScore, client.previousScore, client.scoreChange]])
  );
  assert.deepEqual(byHost, { "acme.example": [70, 60, 10], "bolt.example": [50, null, null] });
  const compared = await (await call("/v1/agency/clients?hosts=acme.example,nope.example")).json();
  assert.deepEqual(
    compared.clients.map((client) => client.host),
    ["acme.example"]
  );
  assert.deepEqual(compared.missing, ["nope.example"]);
  const tooMany = Array.from({ length: 11 }, (_, index) => `c${index}.example`).join(",");
  assert.equal((await call(`/v1/agency/clients?hosts=${tooMany}`)).status, 400);

  const renamed = await call("/v1/agency/clients/acme.example", { method: "PATCH", body: { name: "Acme Widgets" } });
  assert.equal(renamed.status, 200);
  const noted = await (
    await call("/v1/agency/clients/acme.example/log", { method: "POST", body: { note: "Rewrote service pages" } })
  ).json();
  assert.ok(noted.entries.some((entry) => entry.text === "Rewrote service pages"));
  assert.equal(
    (await call("/v1/agency/clients/unknown.example/log", { method: "POST", body: { note: "x" } })).status,
    404
  );

  const share = await call("/v1/audits/acme-report-new/share", {
    method: "POST",
    body: { client_name: "Acme Widgets", expires_days: 30 }
  });
  assert.equal(share.status, 200);
  const shared = await share.json();
  assert.match(shared.share.shareUrl, /\/r\//);
  const links = await (await call("/v1/audits/acme-report-new/shares")).json();
  assert.equal(links.shares.length, 1);

  const proposal = await call("/v1/audits/acme-report-new/proposals", {
    method: "POST",
    body: { items: ["Missing title"], price: 900, currency: "GBP", client_name: "Acme" }
  });
  assert.equal(proposal.status, 201);
  const proposals = await (await call("/v1/agency/proposals")).json();
  assert.match(proposals.proposals[0].price, /£|GBP/);
  assert.equal(db.rows("SELECT * FROM agency_proposals")[0].client_name, "Acme");
});

test("agency /v1 routes need an API key and Agency Workspace", async () => {
  const { call } = world({ agency: false });
  assert.equal((await call("/v1/agency/clients")).status, 402);
  assert.equal((await call("/v1/agency/clients", { bearer: "sfk_live_wrong" })).status, 401);
  assert.equal((await call("/v1/audits/acme-report-new/client-summary")).status, 402);
});

test("client report recipients and summary mode are set per client, and need a scheduled check", async () => {
  const { call, db } = world();
  const missing = await call("/v1/agency/clients/acme.example/report", { method: "PUT", body: { emails: ["a@b.co"] } });
  assert.equal(missing.status, 404);
  db.insert("audit_schedules", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    target_url: "https://acme.example/",
    target_host: "acme.example",
    status: "active",
    interval_days: 7,
    max_pages: 10,
    next_run_at: later(7),
    created_at: now(),
    updated_at: now()
  });
  const saved = await (
    await call("/v1/agency/clients/acme.example/report", {
      method: "PUT",
      body: { emails: ["owner@acme.example"], client_name: "Acme", summary_mode: "review" }
    })
  ).json();
  assert.deepEqual(saved.clientEmails, ["owner@acme.example"]);
  assert.equal(saved.summaryMode, "review");
  const kept = await (
    await call("/v1/agency/clients/acme.example/report", { method: "PUT", body: { summary_mode: "publish" } })
  ).json();
  assert.deepEqual(kept.clientEmails, ["owner@acme.example"], "leaving emails out keeps them");
  assert.equal(kept.clientName, "Acme");
  assert.equal(db.rows("SELECT client_summary_mode FROM audit_schedules")[0].client_summary_mode, "publish");
});

test("MCP agency tools draft, edit and publish a client summary only with confirm", async (t) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith("https://api.anthropic.com/"))
      return Response.json({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              headline: "Good month",
              wins: ["Faster pages"],
              problems: ["No title"],
              nextSteps: ["Add a title"],
              labels: { eyebrow: "Summary", wins: "Wins", problems: "Problems", nextSteps: "Next steps" }
            })
          }
        ]
      });
    return realFetch(input, init);
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const { call } = world();
  const draft = await mcp(call, "draft_client_summary", { audit_id: "acme-report-new" });
  assert.equal(draft.isError, false);
  assert.equal(draft.json.published, false);
  const edited = await mcp(call, "publish_client_summary", {
    audit_id: "acme-report-new",
    headline: "A good month",
    next_steps: ["Add a title", "Book a call"]
  });
  assert.equal(edited.json.published, false, "no confirm keeps it a draft");
  assert.deepEqual(edited.json.summary.nextSteps, ["Add a title", "Book a call"]);
  const published = await mcp(call, "publish_client_summary", { audit_id: "acme-report-new", confirm: true });
  assert.equal(published.json.published, true);
  const read = await mcp(call, "get_client_summary", { audit_id: "acme-report-new" });
  assert.equal(read.json.summary.headline, "A good month");
  const compared = await mcp(call, "compare_clients", { hosts: ["acme.example", "bolt.example"] });
  assert.equal(compared.json.clients.length, 2);
  const listed = await mcp(call, "list_clients", {});
  assert.ok(listed.json.clients.some((client) => client.lastAuditId === "acme-report-new"));
});

test("proposal views, portal comments and sent client reports post webhooks", async () => {
  const { WEBHOOK_EVENTS } = await import("../shared/webhook-events.js");
  for (const event of ["client_report.sent", "proposal.viewed", "portal.comment"])
    assert.ok(WEBHOOK_EVENTS.includes(event), event);
  const { alertParts } = await import("../worker/lib/slack.js");
  const viewed = alertParts("proposal.viewed", { client_name: "Acme", title: "SEO plan" });
  assert.equal(viewed.header, "Acme opened your proposal");
  const comment = alertParts("portal.comment", {
    client_email: "owner@acme.example",
    site: { host: "acme.example" },
    issue_title: "Missing title",
    body: "Can you do this first?",
    report_id: "r1"
  });
  assert.match(comment.action.url, /\/beta\/reports\/r1#repair$/);
  const sent = alertParts("client_report.sent", { client_name: "Acme", score: 70, sent_to: ["a@acme.example"] });
  assert.equal(sent.header, "Report sent to Acme");
});
