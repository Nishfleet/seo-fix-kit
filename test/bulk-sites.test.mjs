import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { parseSiteList } from "../worker/lib/site-claims.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");
const later = () => new Date(Date.now() + 86_400_000).toISOString();

function world() {
  const db = createTestD1();
  return { db, env: { WAITLIST_DB: db } };
}

function signIn({ db }, accessMode = "self-serve") {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: later(),
    last_seen_at: now,
    access_mode: accessMode
  });
  return token;
}

function apiKey({ db }) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: sha256(secret),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: now,
    updated_at: now
  });
  return secret;
}

async function post(w, path, body, { session, bearer } = {}) {
  const headers = { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" };
  if (session) headers.cookie = `sfk_beta_session=${session}`;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, { method: "POST", headers, body: JSON.stringify(body) }),
    w.env,
    ctx
  );
  return { status: response.status, body: await response.json() };
}

test("a pasted CSV keeps the first column and drops a header row", () => {
  assert.deepEqual(
    parseSiteList('Domain,Client\nexample.com,Acme\n"https://shop.example.org/x"\n\n  b.example.net  '),
    ["example.com", "https://shop.example.org/x", "b.example.net"]
  );
  assert.deepEqual(parseSiteList("", ["a.example.com", " "]), ["a.example.com"]);
});

test("a first line without a dot is kept and reported unless it is a header word", () => {
  for (const header of ["domain", "URL", "Website", "site", "Host", "Domains", "Website URL", "domain_name"])
    assert.deepEqual(parseSiteList(`${header}\nexample.com`), ["example.com"], header);
  for (const typo of ["acme", "not a domain", "localhost"])
    assert.deepEqual(parseSiteList(`${typo}\nexample.com`), [typo, "example.com"], typo);
});

test("bulk add validates like a single add, dedupes, and stops at the plan's site limit", async () => {
  const w = world();
  const session = signIn(w);
  const single = await post(w, "/api/sites/claim", { host: "https://Old.Example.com/page" }, { session });
  assert.equal(single.status, 200);
  assert.equal(single.body.site.host, "old.example.com");

  const text = [
    "website",
    "old.example.com",
    "one.example.com",
    "https://ONE.example.com/about",
    "localhost",
    "192.168.0.1",
    "two.example.com",
    "three.example.com",
    "four.example.com",
    "five.example.com"
  ].join("\n");
  const { status, body } = await post(w, "/api/sites/claim-bulk", { text }, { session });
  assert.equal(status, 200);
  assert.deepEqual(
    body.results.map((row) => [row.host || row.input, row.status]),
    [
      ["old.example.com", "existing"],
      ["one.example.com", "added"],
      ["one.example.com", "duplicate"],
      ["localhost", "invalid"],
      ["192.168.0.1", "invalid"],
      ["two.example.com", "added"],
      ["three.example.com", "added"],
      ["four.example.com", "added"],
      ["five.example.com", "over_limit"]
    ]
  );
  assert.match(body.results[4].reason, /Private and local addresses/);
  assert.match(body.results[8].reason, /allows 5 sites/);
  assert.deepEqual(body.summary, { added: 4, existing: 1, duplicate: 1, invalid: 2, overLimit: 1 });
  assert.deepEqual(body.limit, { sites: 5, used: 5, remaining: 0 });
  assert.match(body.results[1].site.metaTag, /seofixkit/);
  assert.equal(w.db.rows("SELECT host FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL", OWNER).length, 5);

  const overSingle = await post(w, "/api/sites/claim", { host: "six.example.com" }, { session });
  assert.equal(overSingle.status, 402, "a single add keeps the same plan limit as bulk add");
  assert.equal(overSingle.body.code, "SITE_LIMIT");
  assert.match(overSingle.body.error, /allows 5 sites/);
  const existingSingle = await post(w, "/api/sites/claim", { host: "one.example.com" }, { session });
  assert.equal(existingSingle.status, 200, "re-adding a site you already have still works at the limit");

  const empty = await post(w, "/api/sites/claim-bulk", { text: "domain\n\n" }, { session });
  assert.equal(empty.status, 400);
  const tooMany = await post(w, "/api/sites/claim-bulk", { hosts: Array(201).fill("x.example.com") }, { session });
  assert.equal(tooMany.status, 400);
  assert.equal((await post(w, "/api/sites/claim-bulk", { text: "a.example.com" })).status, 401);
});

test("agency workspace gets its larger site limit and the REST API returns project rows", async () => {
  const w = world();
  const now = new Date().toISOString();
  w.db.insert("offer_entitlements", {
    id: "agency",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: now,
    updated_at: now
  });
  const bearer = apiKey(w);
  const hosts = Array.from({ length: 27 }, (_, index) => `site${index}.example.com`);
  const { status, body } = await post(w, "/v1/projects/bulk", { hosts }, { bearer });
  assert.equal(status, 200);
  assert.equal(body.summary.added, 25);
  assert.equal(body.summary.over_limit, 2);
  assert.equal(body.results[0].project.verification.dnsName, "_seofixkit.site0.example.com");
  assert.equal(body.results[26].project, null);

  const again = await post(w, "/v1/projects", { host: "site0.example.com" }, { bearer });
  assert.equal(again.status, 200);
  assert.equal(again.body.project.host, "site0.example.com");
  const overSingle = await post(w, "/v1/projects", { host: "site99.example.com" }, { bearer });
  assert.equal(overSingle.status, 402);
  assert.match(overSingle.body.error, /allows 25 sites/);
});

test("an API key reads and changes a site's weekly check, segments, uptime and verification", async () => {
  const w = world();
  const now = new Date().toISOString();
  w.db.insert("offer_entitlements", {
    id: "agency",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: now,
    updated_at: now
  });
  const bearer = apiKey(w);
  const call = async (method, path, body) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body)
      }),
      w.env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, body: await response.json() };
  };
  await post(w, "/v1/projects/bulk", { hosts: ["verified.example.com", "pending.example.com"] }, { bearer });
  w.db.sqlite
    .prepare("UPDATE site_claims SET status = 'verified', verification_method = 'dns', verified_at = ? WHERE host = ?")
    .run(now, "verified.example.com");

  assert.equal((await call("GET", "/v1/sites/nobody.example.com/settings")).status, 404);
  const before = await call("GET", "/v1/sites/verified.example.com/settings");
  assert.equal(before.status, 200);
  assert.equal(before.body.verification.status, "verified");
  assert.equal(before.body.weekly_check.enabled, false);
  assert.equal(before.body.uptime.monitored, false);
  assert.equal(before.body.segments.custom, false);

  const on = await call("PATCH", "/v1/sites/verified.example.com/settings", {
    weekly_check: { enabled: true, interval_days: 14, max_pages: 100 },
    segments: [{ name: "Blog", pattern: "/blog/" }]
  });
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.deepEqual(
    [on.body.weekly_check.enabled, on.body.weekly_check.interval_days, on.body.weekly_check.max_pages],
    [true, 14, 100]
  );
  assert.equal(on.body.uptime.monitored, true);
  assert.deepEqual(on.body.segments, { custom: true, segments: [{ name: "Blog", pattern: "/blog/" }] });
  assert.equal(on.body.monitoring.active, 1);

  const again = await call("PATCH", "/v1/sites/verified.example.com/settings", { weekly_check: { enabled: true } });
  assert.equal(again.body.weekly_check.interval_days, 14, "turning it on again keeps the cadence");
  assert.equal(
    w.db.rows("SELECT id FROM audit_schedules WHERE owner_email = ? AND status = 'active'", OWNER).length,
    1,
    "no duplicate schedule"
  );

  const pending = await call("PATCH", "/v1/sites/pending.example.com/settings", {
    weekly_check: { enabled: true, max_pages: 500 }
  });
  assert.equal(pending.status, 200);
  assert.equal(pending.body.verification.status, "pending");
  assert.ok(pending.body.weekly_check.max_pages <= 10, "an unverified site gets a Quick check only");

  const off = await call("PATCH", "/v1/sites/verified.example.com/settings", { weekly_check: { enabled: false } });
  assert.equal(off.body.weekly_check.enabled, false);
  assert.ok(off.body.weekly_check.paused_at);
  const back = await call("PATCH", "/v1/sites/verified.example.com/settings", { weekly_check: { enabled: true } });
  assert.equal(back.body.weekly_check.interval_days, 14, "a paused check comes back with its old settings");
  assert.equal(w.db.rows("SELECT id FROM audit_schedules WHERE target_host = ?", "verified.example.com").length, 1);

  assert.equal((await call("PATCH", "/v1/sites/verified.example.com/settings", {})).status, 400);
  assert.equal(
    (await call("PATCH", "/v1/sites/verified.example.com/settings", { weekly_check: { interval_days: 3 } })).status,
    400
  );
  const badSegments = await call("PATCH", "/v1/sites/verified.example.com/settings", {
    segments: [{ name: "Blog", pattern: "https://example.com/blog" }]
  });
  assert.equal(badSegments.status, 400);
  assert.equal(badSegments.body.field, "segments");
});
