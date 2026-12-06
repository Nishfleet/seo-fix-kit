import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import zapier from "../integrations/zapier/app.js";
import { OPENAPI } from "../shared/openapi.js";
import { app } from "../worker/index.js";
import { saveMailConnection } from "../worker/lib/outreach-mail.js";
import { createTestD1 } from "./support/d1.mjs";

const require = createRequire(import.meta.url);
const { SeoFixKit } = require("../integrations/n8n/index.js");

const OWNER = "owner@bean.example";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const stamp = () => new Date().toISOString();
const LINK = "https://search.google.com/local/writereview?placeid=ChIJabcdefghij";

function zapierRun(key, inputData, answer = {}) {
  const calls = [];
  const z = {
    request: async (options) => {
      calls.push(options);
      return { status: 200, data: { ok: true, ...answer } };
    }
  };
  const operation = (zapier.creates[key] || zapier.searches[key]).operation;
  return operation.perform(z, { inputData }).then((result) => ({ result, calls }));
}

function n8nRun(params, answer = {}) {
  const calls = [];
  const context = {
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, _item, fallback) => (name in params ? params[name] : fallback),
    continueOnFail: () => false,
    helpers: {
      httpRequestWithAuthentication(_credential, options) {
        calls.push(options);
        return Promise.resolve({ ok: true, ...answer });
      }
    }
  };
  return new SeoFixKit().execute.call(context).then(([rows]) => ({ rows: rows.map((row) => row.json), calls }));
}

test("Zapier and n8n offer the same actions beyond audits, each on a documented endpoint", async () => {
  const zapKeys = [...Object.keys(zapier.creates), ...Object.keys(zapier.searches)];
  for (const key of [
    "check_page",
    "add_site",
    "check_prospects",
    "send_review_requests",
    "create_client_link",
    "email_client_report",
    "record_outreach",
    "add_chart_note",
    "submit_urls_to_bing",
    "ask_audit",
    "get_issues"
  ])
    assert.ok(zapKeys.includes(key), key);
  const operations = new SeoFixKit().description.properties[0].options.map((option) => option.value);
  assert.equal(operations.length, 14);

  const paths = Object.keys(OPENAPI.paths).map((path) => path.replace(/\{[^}]+\}/g, "X"));
  const { calls } = await zapierRun("send_review_requests", {
    audit_id: "a1",
    customers: ["Sam, sam@x.example", "Ada, ada@y.example"],
    channel: "email"
  });
  assert.equal(calls[0].url, "https://seofixkit.com/v1/audits/a1/review-requests");
  assert.deepEqual(calls[0].json, { customers: "Sam, sam@x.example\nAda, ada@y.example", channel: "email" });
  assert.ok(paths.includes("/v1/audits/X/review-requests"));

  for (const [key, input] of [
    ["check_page", { url: "https://example.com/" }],
    ["add_site", { host: "example.com" }],
    ["check_prospects", { urls: ["a.example", "b.example"] }],
    ["create_client_link", { audit_id: "a1", client_name: "Acme" }],
    ["email_client_report", { audit_id: "a1" }],
    ["record_outreach", { audit_id: "a1", domain: "blog.example", status: "won" }],
    ["add_chart_note", { host: "example.com", day: "2026-12-01T00:00:00Z", text: "Launch" }],
    ["submit_urls_to_bing", { urls: ["https://example.com/a"] }],
    ["ask_audit", { audit_id: "a1", question: "What first?" }],
    ["get_issues", { audit_id: "a1" }]
  ]) {
    const run = await zapierRun(key, input, { issues: [] });
    const path = new URL(run.calls[0].url).pathname.replace(/\/a1\//, "/X/").replace(/\/example\.com\//, "/X/");
    assert.ok(paths.includes(path), `${key} calls ${path}, which isn't documented`);
  }

  const note = await zapierRun(
    "add_chart_note",
    { host: "example.com", day: "2026-12-01T00:00:00Z", text: "Launch" },
    { site: "example.com", note: { id: "n1", day: "2026-12-01", text: "Launch" } }
  );
  assert.deepEqual(note.calls[0].json, { day: "2026-12-01", text: "Launch" });
  assert.equal(note.result.site, "example.com");

  const n8n = await n8nRun(
    {
      operation: "recordOutreach",
      auditId: "a1",
      domain: "blog.example",
      status: "won",
      linkUrl: "https://blog.example/x"
    },
    { outreach: { domain: "blog.example", status: "won" } }
  );
  assert.equal(n8n.calls[0].method, "PUT");
  assert.equal(n8n.calls[0].url, "https://seofixkit.com/v1/audits/a1/outreach");
  assert.deepEqual(n8n.rows, [{ domain: "blog.example", status: "won" }]);
  const bing = await n8nRun({ operation: "submitUrlsToBing", urls: "https://example.com/a\n\nhttps://example.com/b" });
  assert.deepEqual(bing.calls[0].body, { urls: ["https://example.com/a", "https://example.com/b"] });
});

test("review requests can be sent with an API key, on a paid plan only", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "zap",
    scopes_json: "[]",
    status: "active",
    created_at: stamp(),
    updated_at: stamp()
  });
  db.insert("audit_reports", {
    id: "bean-example-report1",
    url: "https://bean.example/",
    origin: "https://bean.example",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({
      url: "https://bean.example/",
      score: 70,
      findings: [],
      reviewRequest: { link: LINK, businessName: "Bean Cafe", templates: {} }
    }),
    created_at: stamp(),
    updated_at: stamp(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "bean.example",
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString()
  });
  const send = () =>
    app.fetch(
      new Request("https://seofixkit.com/v1/audits/bean-example-report1/review-requests", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ customers: "Sam, sam@x.example" })
      }),
      env,
      ctx
    );
  const locked = await send();
  assert.ok([402, 403].includes(locked.status), `expected a plan lock, got ${locked.status} ${await locked.text()}`);

  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp(),
    updated_at: stamp()
  });
  const noMailbox = await send();
  assert.equal(noMailbox.status, 409);
  assert.match((await noMailbox.json()).error, /Connect Gmail or Outlook/);

  await saveMailConnection(env, OWNER, "google", { refreshToken: "refresh", email: "me@bean.example" });
  const sent = await send();
  assert.equal(sent.status, 200);
  const body = await sent.json();
  assert.equal(body.queued.queued, 1);
  assert.equal(body.totals.queued, 1);
});
