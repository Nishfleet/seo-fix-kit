import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { betaAccessStatus } from "../worker/lib/auth.js";
import { hostInClause } from "../worker/lib/team-sites.js";
import { createTestD1 } from "./support/d1.mjs";

test("a teammate with hundreds of sites stays under D1's 100-parameter limit", () => {
  const hosts = Array.from({ length: 200 }, (_, index) => `site${index}.com`);
  const scope = hostInClause({ allowedHosts: hosts }, "target_host");
  assert.equal(scope.binds.length, 1);
  assert.equal(JSON.parse(scope.binds[0]).length, 400);
  assert.match(scope.sql, /json_each\(\?\)/);
});

test("a signed-in request only writes last-seen once every few minutes", async () => {
  const db = createTestD1();
  const token = "t".repeat(40);
  const seen = new Date(Date.now() - 60_000).toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: "owner@acme.dev",
    created_at: seen,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: seen,
    access_mode: "self-serve"
  });
  let writes = 0;
  db.beforeStatement = (sql) => {
    if (/UPDATE beta_sessions SET last_seen_at/.test(sql)) writes += 1;
  };
  const request = () =>
    new Request("https://seofixkit.com/api/account", { headers: { cookie: `sfk_beta_session=${token}` } });
  const env = { WAITLIST_DB: db };
  assert.equal((await betaAccessStatus(request(), env)).ok, true);
  assert.equal((await betaAccessStatus(request(), env)).ok, true);
  assert.equal(writes, 0);
  db.sqlite.prepare("UPDATE beta_sessions SET last_seen_at = ?").run(new Date(Date.now() - 10 * 60_000).toISOString());
  assert.equal((await betaAccessStatus(request(), env)).ok, true);
  assert.equal(writes, 1);
});
