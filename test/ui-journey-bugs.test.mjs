import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@cafe.example";
const now = () => new Date().toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function signIn(db, email) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return `sfk_beta_session=${token}`;
}

function verify(db, email, host) {
  db.insert("site_claims", {
    id: `claim-${email}-${host}`,
    owner_email: email,
    host,
    verification_token: `sfk-claim-${randomBytes(8).toString("hex")}`,
    status: "verified",
    verification_method: "dns",
    created_at: now(),
    updated_at: now(),
    verified_at: now()
  });
}

function subscribe(db, email) {
  db.insert("offer_entitlements", {
    id: `ent-${email}`,
    owner_email: email,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    subscription_id: `sub-${email}`,
    created_at: now(),
    updated_at: now()
  });
}

const call = (env, cookie, path, body, method = body ? "POST" : "GET") =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { cookie, origin: ORIGIN, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  );

test("a free user asking for weekly checks is told they come with Pro, not that they have 0 monitors", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" };
  const cookie = signIn(db, OWNER);
  verify(db, OWNER, "cafe.example");
  const response = await call(env, cookie, "/api/audit/schedules", { url: "https://cafe.example/" });
  const body = await response.json();
  assert.equal(response.status, 402, JSON.stringify(body));
  assert.equal(body.code, "PLAN_REQUIRED");
  assert.doesNotMatch(body.error, /0 active monitors/);
});

test("AI search history answers a free user without an error status, so the page logs nothing", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" };
  const cookie = signIn(db, OWNER);
  verify(db, OWNER, "cafe.example");
  const response = await call(env, cookie, "/api/sites/cafe.example/ai-search-performance");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).locked, true);
});

test("the verified owner takes over an agent desk left by an account that lost the site", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  db.insert("agent_desks", {
    target_host: "cafe.example",
    owner_email: "former@cafe.example",
    enabled: 1,
    index_json: JSON.stringify({ pages: [] }),
    indexed_at: now(),
    created_at: now(),
    updated_at: now()
  });
  db.insert("audit_reports", {
    id: "cafe-example-report-1",
    url: "https://cafe.example/",
    origin: "https://cafe.example",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({ pages: [] }),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "cafe.example"
  });
  const cookie = signIn(db, OWNER);
  subscribe(db, OWNER);
  verify(db, OWNER, "cafe.example");
  const view = await call(env, cookie, "/api/reports/cafe-example-report-1/agent-desk");
  assert.equal(view.status, 200, await view.clone().text());
  assert.equal((await view.json()).enabled, false);
  const started = await call(env, cookie, "/api/reports/cafe-example-report-1/agent-desk", {});
  assert.equal(started.status, 200, await started.clone().text());
  assert.deepEqual(db.rows("SELECT owner_email, enabled FROM agent_desks"), [{ owner_email: OWNER, enabled: 1 }]);

  verify(db, "rival@cafe.example", "cafe.example");
  const rival = signIn(db, "rival@cafe.example");
  db.sqlite
    .prepare("UPDATE audit_reports SET owner_email = ? WHERE id = ?")
    .run("rival@cafe.example", "cafe-example-report-1");
  assert.equal(
    (await call(env, rival, "/api/reports/cafe-example-report-1/agent-desk")).status,
    409,
    "a verified owner keeps it"
  );
});
