import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { nextCheckLine } from "../src/lib/home-summary.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const env = { WAITLIST_DB: db, ASSETS: { fetch: async () => new Response("") } };
  const call = async (method, path) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { cookie: `sfk_beta_session=${token}`, origin: "https://seofixkit.com" }
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200, `${method} ${path}`);
    return response.json();
  };
  const site = (host, index, audited = "2026-12-01T08:00:00.000Z") => {
    const createdAt = `2026-11-${String(index + 1).padStart(2, "0")}T08:00:00.000Z`;
    db.insert("site_claims", {
      id: `claim-${host}`,
      owner_email: OWNER,
      host,
      verification_token: `token-${host}`,
      status: "verified",
      created_at: createdAt,
      updated_at: createdAt
    });
    db.insert("audit_schedules", {
      id: `schedule-${String(index).padStart(2, "0")}`,
      owner_email: OWNER,
      owner_session_hash: "test",
      access_mode: "self-serve",
      target_url: `https://${host}/`,
      target_host: host,
      max_pages: 10,
      interval_days: 7,
      status: "active",
      next_run_at: "2027-01-02T08:00:00.000Z",
      created_at: createdAt,
      updated_at: createdAt
    });
    score(host, audited);
  };
  const score = (host, createdAt) =>
    db.insert("score_history", {
      report_id: `report-${host}-${createdAt}`,
      owner_email: OWNER,
      target_host: host,
      url: `https://${host}/`,
      score: 70,
      total_findings: 2,
      pages_scanned: 10,
      created_at: createdAt
    });
  return { db, call, site, score };
}

test("a removed site leaves the account's sites, keeps its history, and returns when audited again", async () => {
  const { db, call, site, score } = world();
  site("goner.example", 0);
  site("keeper.example", 1);

  await call("DELETE", "/api/sites/goner.example");
  const after = await call("GET", "/api/account/summary");
  assert.deepEqual(
    after.progress.map((row) => row.host),
    ["keeper.example"]
  );
  assert.equal(db.rows("SELECT id FROM score_history WHERE target_host = 'goner.example'").length, 1);

  score("goner.example", new Date(Date.now() + 60_000).toISOString());
  const again = await call("GET", "/api/account/summary");
  assert.ok(again.progress.some((row) => row.host === "goner.example"));
});

test("a weekly check past the plan's limit is marked paused and has no next check date", async () => {
  const { call, site } = world();
  const free = (await call("GET", "/api/account/summary")).monitoring.limit;
  for (let index = 0; index < free + 2; index += 1) site(`site-${index}.example`, index);

  const account = await call("GET", "/api/account/summary");
  assert.deepEqual(
    account.schedules
      .filter((schedule) => schedule.overLimit)
      .map((schedule) => schedule.targetHost)
      .sort(),
    [`site-${free}.example`, `site-${free + 1}.example`]
  );
  const paused = account.progress.filter((row) => row.paused);
  assert.equal(paused.length, 2);
  assert.ok(paused.every((row) => row.nextCheckAt === ""));
  assert.ok(account.progress.filter((row) => !row.paused).every((row) => row.nextCheckAt));
});

test("the next check line does not say all sites when some are paused over the plan's limit", () => {
  const sites = [
    { host: "a.example", nextCheckAt: "2027-01-02" },
    { host: "b.example", nextCheckAt: "2027-01-02" },
    { host: "c.example", nextCheckAt: "" }
  ];
  assert.equal(
    nextCheckLine(sites, () => "2 Jan", 1),
    "Next check 2 Jan for 2 sites · 1 site paused, over your plan’s limit"
  );
});
