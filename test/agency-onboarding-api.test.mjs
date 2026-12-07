import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { HELP_ARTICLES } from "../shared/help-articles.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const now = () => new Date().toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

function world() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const report = {
    url: "https://acme.example/",
    score: 70,
    summary: {},
    findings: [{ severity: "critical", title: "Missing title", why: "w", fix: "Add a title." }],
    repairPlan: [{ severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 8 }]
  };
  db.insert("audit_reports", {
    id: "acme-report-0001",
    url: report.url,
    origin: "https://acme.example",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme.example",
    expires_at: later(30)
  });
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const call = (path, { method = "GET", body } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, call, sent };
}

async function mcp(call, name, args) {
  const response = await call("/mcp", {
    method: "POST",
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

test("an agent onboards a client end to end: portal login, intake link, then revokes links and proposals", async () => {
  const { call, sent } = world();
  const preview = await mcp(call, "invite_portal_user", { host: "acme.example", email: "owner@acme.example" });
  assert.equal(preview.json.confirm_needed, true);
  assert.equal(sent.length, 0, "no invite without confirm");
  const invited = await mcp(call, "invite_portal_user", {
    host: "acme.example",
    email: "owner@acme.example",
    confirm: true
  });
  assert.equal(invited.isError, false);
  assert.equal(sent.length, 1);
  const users = await (await call("/v1/agency/clients/acme.example/portal-users")).json();
  assert.deepEqual(
    users.users.map((user) => user.email),
    ["owner@acme.example"]
  );
  const removed = await call("/v1/agency/clients/acme.example/portal-users?email=owner%40acme.example", {
    method: "DELETE"
  });
  assert.equal(removed.status, 200);
  assert.equal(
    (await call("/v1/agency/clients/acme.example/portal-users?email=owner%40acme.example", { method: "DELETE" }))
      .status,
    404
  );

  const intake = await (
    await call("/v1/agency/intake-links", { method: "POST", body: { host: "acme.example" } })
  ).json();
  assert.match(intake.url, /\/intake\/[0-9a-f]+$/);
  const again = await mcp(call, "create_intake_link", { host: "acme.example" });
  assert.equal(again.json.url, intake.url, "the same link comes back");
  assert.equal((await call("/v1/agency/intake-links", { method: "POST", body: { host: "nope.example" } })).status, 404);

  const share = await (await call("/v1/audits/acme-report-0001/share", { method: "POST", body: {} })).json();
  const revoked = await mcp(call, "revoke_share", { audit_id: "acme-report-0001", share_id: share.share.id });
  assert.equal(revoked.json.status, "revoked");
  assert.equal((await call(`/r/${share.share.id}`)).status, 404);
  assert.equal(
    (await call(`/v1/audits/acme-report-0001/shares/${share.share.id}`, { method: "DELETE" })).status,
    404,
    "a revoked link can't be revoked twice"
  );

  const proposal = await (
    await call("/v1/audits/acme-report-0001/proposals", {
      method: "POST",
      body: { items: ["Missing title"], price: 500 }
    })
  ).json();
  const withdrawn = await mcp(call, "revoke_proposal", { proposal_id: proposal.proposal.id });
  assert.equal(withdrawn.json.status, "revoked");
  assert.equal((await call(`/v1/agency/proposals/${proposal.proposal.id}`, { method: "DELETE" })).status, 404);
  assert.equal((await call(`/p/${proposal.proposal.id}`)).status, 404);
});

test("agency help covers client reporting and winning clients", () => {
  const slugs = new Map(HELP_ARTICLES.map((article) => [article.slug, article]));
  for (const slug of ["client-reporting", "win-clients"]) {
    assert.equal(slugs.get(slug)?.category, "agency", slug);
    for (const related of slugs.get(slug).related) assert.ok(slugs.has(related), `${slug} links ${related}`);
  }
  assert.match(JSON.stringify(slugs.get("client-reporting")), /portal/i);
  assert.match(JSON.stringify(slugs.get("win-clients")), /proposal/i);
});
