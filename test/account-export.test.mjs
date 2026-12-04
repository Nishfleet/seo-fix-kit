import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "owner@example.com";
const now = () => new Date().toISOString();

test("a signed-in customer downloads only their own rows, with secrets withheld", async () => {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  const report = (id, owner) =>
    db.insert("audit_reports", {
      id,
      url: "https://a.example/",
      origin: "https://a.example",
      score: 80,
      summary_json: "{}",
      report_json: "{}",
      created_at: now(),
      updated_at: now(),
      owner_email: owner,
      owner_session_hash: "s",
      target_host: "a.example"
    });
  report("mine-1", OWNER);
  report("theirs-1", "other@example.com");
  db.insert("waitlist_leads", { email: OWNER, created_at: now(), updated_at: now() });

  const env = { WAITLIST_DB: db };
  const anonymous = await app.fetch(new Request("https://seofixkit.com/api/account/export"), env, ctx);
  assert.equal(anonymous.status, 401);

  const response = await app.fetch(
    new Request("https://seofixkit.com/api/account/export", { headers: { cookie: `sfk_beta_session=${token}` } }),
    env,
    ctx
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition"), /attachment; filename="seofixkit-account-/);
  const body = await response.json();
  assert.equal(body.account, OWNER);
  assert.deepEqual(
    body.tables.audit_reports.map((row) => row.id),
    ["mine-1"]
  );
  assert.equal(body.tables.waitlist_leads.length, 1);
  assert.equal(body.tables.beta_sessions[0].token_hash, "[withheld]");
  assert.doesNotMatch(JSON.stringify(body), /other@example\.com|theirs-1/);
});
