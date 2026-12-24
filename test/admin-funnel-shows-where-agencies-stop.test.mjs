import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();

const funnel = (db, days = 7) =>
  app.fetch(
    new Request(`https://seofixkit.com/admin/funnel?windowDays=${days}`, {
      headers: {
        authorization: "Bearer admin-token",
        origin: "https://seofixkit.com",
        "cf-connecting-ip": "203.0.113.9"
      }
    }),
    { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token" },
    ctx
  );

function ask(db, email, { at = ago(1), message = "Free fix request: acme-dental.com", signedIn = true } = {}) {
  db.seed("support_messages", {
    id: `m-${email}-${at}`,
    email,
    owner_email: signedIn ? email : null,
    message,
    page_path: "/agencies",
    created_at: at
  });
}

function apply(db, owner, { verified = false, rerun = "" } = {}) {
  const id = `app-${owner}`;
  if (rerun)
    db.seed("audit_jobs", {
      id: `job-${owner}`,
      owner_email: owner,
      target_url: "https://acme.example/",
      status: rerun,
      created_at: ago(1),
      updated_at: ago(1)
    });
  db.seed("fix_applications", {
    id,
    owner_email: owner,
    report_id: "r1",
    connection_id: `c-${owner}`,
    provider: "wordpress",
    site_host: "acme.example",
    status: "applied",
    changes_json: "[]",
    created_at: ago(1),
    updated_at: ago(1),
    applied_at: ago(1),
    verified_at: verified ? ago(0.5) : null,
    rerun_job_id: rerun ? `job-${owner}` : null
  });
}

test("the admin funnel follows agencies from a free fix request to paying, so we can see where they stop", async () => {
  const db = createTestD1();
  for (const owner of ["a@agency.test", "b@agency.test", "c@agency.test", "d@agency.test", "e@agency.test"])
    ask(db, owner);
  ask(db, "a@agency.test", { at: ago(2) });
  ask(db, "F@Agency.test", { signedIn: false });
  ask(db, "old@agency.test", { at: ago(30) });
  ask(db, "chat@agency.test", { message: "Hi, how do I connect WordPress?" });

  for (const owner of ["a@agency.test", "b@agency.test", "c@agency.test", "d@agency.test"]) {
    db.seed("report_grants", {
      id: `g-${owner}`,
      owner_email: owner,
      report_id: "r1",
      granted_by: "admin",
      granted_at: ago(1)
    });
  }
  db.seed("report_grants", {
    id: "g-undone",
    owner_email: "e@agency.test",
    report_id: "r1",
    granted_by: "admin",
    granted_at: ago(1),
    revoked_by: "admin",
    revoked_at: ago(0.5)
  });
  for (const owner of ["a@agency.test", "b@agency.test", "c@agency.test"]) {
    db.seed("fix_connections", {
      id: `c-${owner}`,
      owner_email: owner,
      provider: "wordpress",
      site_host: "acme.example",
      credentials_sealed: "x",
      created_at: ago(1),
      updated_at: ago(1)
    });
  }
  db.seed("fix_connections", {
    id: "c-shopify",
    owner_email: "d@agency.test",
    provider: "shopify",
    site_host: "d.example",
    credentials_sealed: "x",
    created_at: ago(1),
    updated_at: ago(1)
  });
  apply(db, "a@agency.test", { verified: true, rerun: "completed" });
  apply(db, "b@agency.test", { verified: true, rerun: "running" });
  db.seed("offer_entitlements", {
    id: "e1",
    owner_email: "a@agency.test",
    offer_key: "agency_workspace",
    status: "active",
    provider: "dodo",
    created_at: ago(0.2),
    updated_at: ago(0.2)
  });
  db.seed("offer_entitlements", {
    id: "e2",
    owner_email: "c@agency.test",
    offer_key: "agency_workspace",
    status: "active",
    provider: "admin",
    created_at: ago(0.2),
    updated_at: ago(0.2)
  });

  const response = await funnel(db);
  assert.equal(response.status, 200);
  const { agencies } = await response.json();
  assert.deepEqual(agencies.order, [
    "requested",
    "unlocked",
    "wordpressConnected",
    "fixApplied",
    "rerunConfirmed",
    "paid"
  ]);
  assert.deepEqual(agencies.steps, {
    requested: 6,
    unlocked: 4,
    wordpressConnected: 3,
    fixApplied: 2,
    rerunConfirmed: 1,
    paid: 1
  });
  assert.equal(agencies.ofRequested.unlocked, 66.7);
  assert.equal(agencies.ofRequested.requested, 100);
  assert.ok(agencies.definitions.requested.includes("Free fix request"));

  const wider = await (await funnel(db, 90)).json();
  assert.equal(wider.agencies.steps.requested, 7, "a request from 30 days ago counts in a 90-day window");

  const empty = await (await funnel(createTestD1())).json();
  assert.equal(empty.agencies.steps.requested, 0);
  assert.ok(
    Object.values(empty.agencies.ofRequested).every((value) => value === null),
    "no requests means no rate, not 0%"
  );
});
