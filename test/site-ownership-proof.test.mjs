import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { HOST_UNBOUND_PROVIDERS, auditAuthorizationStatus } from "../worker/lib/auth.js";
import { createTestD1 } from "./support/d1.mjs";

const access = { ownerEmail: "owner@example.com", accessMode: "beta" };
const now = "2026-12-06T00:00:00.000Z";

function connect(db, provider, host = "victim.example") {
  db.insert("fix_connections", {
    id: `c-${provider}`,
    owner_email: access.ownerEmail,
    provider,
    site_host: host,
    meta_json: "{}",
    credentials_sealed: "sealed",
    created_at: now,
    updated_at: now
  });
}

test("headless CMS connections are not proof that the account owns a host", async () => {
  for (const provider of HOST_UNBOUND_PROVIDERS) {
    const db = createTestD1();
    connect(db, provider);
    const result = await auditAuthorizationStatus({ WAITLIST_DB: db }, access, "https://victim.example/");
    assert.equal(result.ok, false, provider);
    assert.equal(result.code, "SITE_VERIFICATION_REQUIRED", provider);
    const claim = await db.prepare("SELECT status FROM site_claims WHERE host = ?").bind("victim.example").first();
    assert.equal(claim, null, provider);
  }
});

test("host-checked CMS connections still verify the site", async () => {
  for (const provider of ["wordpress", "shopify", "ghost", "wix"]) {
    const db = createTestD1();
    connect(db, provider);
    const result = await auditAuthorizationStatus({ WAITLIST_DB: db }, access, "https://www.victim.example/");
    assert.equal(result.ok, true, provider);
    assert.ok(result.site, provider);
  }
});

test("migration resets claims that rested on headless CMS connections", () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0011_site_claims.sql", import.meta.url), "utf8"));
  const add = sqlite.prepare(
    `INSERT INTO site_claims (id, owner_email, host, verification_token, status, verification_method, created_at,
      updated_at, verified_at) VALUES (?, 'a@example.com', ?, 't', 'verified', ?, ?, ?, ?)`
  );
  add.run("1", "a.example", "cms-contentful", now, now, now);
  add.run("2", "b.example", "cms-wordpress", now, now, now);
  add.run("3", "c.example", "dns", now, now, now);
  sqlite.exec(readFileSync(new URL("../migrations/0178_unbound_cms_claims.sql", import.meta.url), "utf8"));
  const rows = sqlite.prepare("SELECT id, status, verified_at FROM site_claims ORDER BY id").all();
  assert.deepEqual(
    rows.map((row) => [row.id, row.status, row.verified_at]),
    [
      ["1", "pending", null],
      ["2", "verified", now],
      ["3", "verified", now]
    ]
  );
});
