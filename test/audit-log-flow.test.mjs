import assert from "node:assert/strict";
import test from "node:test";
import worker, { app } from "../worker/index.js";
import { AUDIT_ACTIONS, AUDITED_ROUTES } from "../worker/lib/audit-log.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const ADMIN_TOKEN = "admin-token-for-audit-log-tests";

function makeEnv() {
  const env = { WAITLIST_DB: createTestD1(), ADMIN_EXPORT_TOKEN: ADMIN_TOKEN };
  return { env, db: env.WAITLIST_DB };
}

async function session(db, email) {
  const token = `session-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: email,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return `__Host-sfk_session=${token}`;
}

async function call(env, path, { method = "GET", body, cookie, headers = {} } = {}) {
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.9", "cf-ipcountry": "IN", ...headers } };
  if (cookie) init.headers.cookie = cookie;
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const bytes = new Uint8Array(await response.clone().arrayBuffer());
  const text = await response.text();
  const json = (() => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  })();
  return { status: response.status, headers: response.headers, bytes, text, json };
}

test("every audited route exists and every action has a label", () => {
  const routes = new Set(app.routes.map((entry) => `${entry.method} ${entry.path}`));
  for (const [key, [action]] of AUDITED_ROUTES) {
    assert.ok(AUDIT_ACTIONS[action], `${action} has a label`);
    assert.ok(routes.has(key), `${key} is a real route`);
  }
});

test("workspace changes land in the owner's activity log, and only theirs", async () => {
  const { env } = makeEnv();
  const owner = await session(env.WAITLIST_DB, "owner@example.com");
  const other = await session(env.WAITLIST_DB, "other@example.com");

  const created = await call(env, "/api/developer/tokens", {
    method: "POST",
    body: { label: "=HYPERLINK(1)" },
    cookie: owner
  });
  assert.equal(created.status, 200);
  const revoked = await call(env, `/api/developer/tokens/${created.json.token.id}`, {
    method: "DELETE",
    cookie: owner
  });
  assert.equal(revoked.status, 200);
  assert.equal(
    (await call(env, `/api/developer/tokens/${created.json.token.id}`, { method: "DELETE", cookie: other })).status,
    404
  );
  await call(env, "/api/account/export", { cookie: owner });

  const log = await call(env, "/api/account/audit-log", { cookie: owner });
  assert.deepEqual(
    log.json.events.map((event) => [event.action, event.label]),
    [
      ["account.data_exported", "Account data downloaded"],
      ["api_key.revoked", "API key revoked"],
      ["api_key.created", "API key created"]
    ]
  );
  assert.equal(log.json.events[2].target, "=HYPERLINK(1)");
  assert.equal(log.json.events[2].country, "IN");
  assert.deepEqual((await call(env, "/api/account/audit-log", { cookie: other })).json.events, []);

  const csv = await call(env, "/api/account/audit-log?format=csv", { cookie: owner });
  assert.match(csv.headers.get("content-disposition"), /attachment; filename="seofixkit-activity-/);
  assert.deepEqual([...csv.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(csv.text, /^Time \(UTC\),Who,What,Action code,Item,Country\r\n/);
  assert.match(csv.text, /,'=HYPERLINK\(1\),IN\r\n/, "formula cells are neutralised");

  assert.equal((await call(env, "/api/account/audit-log")).status, 401);
});

test("a data request finds and erases a person who never made an account", async () => {
  const { env, db } = makeEnv();
  const now = new Date().toISOString();
  db.insert("support_messages", { id: "m1", email: "visitor@example.com", message: "Hi", created_at: now });
  db.insert("widget_leads", {
    widget_id: "w1",
    owner_email: "agency@example.com",
    email: "visitor@example.com",
    url: "https://visitor.example/",
    created_at: now
  });
  db.insert("widget_leads", {
    widget_id: "w1",
    owner_email: "agency@example.com",
    email: "someone@example.com",
    url: "https://someone.example/",
    created_at: now
  });
  const admin = { authorization: `Bearer ${ADMIN_TOKEN}` };

  assert.equal((await call(env, "/admin/data-requests?email=visitor@example.com")).status, 401);
  const exported = await call(env, "/admin/data-requests?email=Visitor@Example.com", { headers: admin });
  assert.equal(exported.status, 200);
  assert.deepEqual(Object.keys(exported.json.tables).sort(), ["support_messages", "widget_leads"]);
  assert.equal(exported.json.tables.widget_leads.length, 1);

  const mismatch = await call(env, "/admin/data-requests/erase", {
    method: "POST",
    body: { email: "visitor@example.com", confirmEmail: "other@example.com" },
    headers: admin
  });
  assert.equal(mismatch.status, 400);
  const erased = await call(env, "/admin/data-requests/erase", {
    method: "POST",
    body: { email: "visitor@example.com", confirmEmail: "visitor@example.com" },
    headers: admin
  });
  assert.equal(erased.status, 200, erased.text);
  assert.equal(erased.json.account, false);
  assert.deepEqual(db.rows("SELECT email FROM widget_leads"), [{ email: "someone@example.com" }]);
  assert.equal(db.rows("SELECT * FROM support_messages").length, 0);
});

test("deleting the account deletes its activity log", async () => {
  const { env, db } = makeEnv();
  const owner = await session(db, "owner@example.com");
  await call(env, "/api/developer/tokens", { method: "POST", body: { label: "CI" }, cookie: owner });
  assert.equal(db.rows("SELECT * FROM workspace_audit_log").length, 1);
  const deleted = await call(env, "/api/account/delete", {
    method: "POST",
    body: { confirmEmail: "owner@example.com" },
    cookie: owner
  });
  assert.equal(deleted.status, 200, deleted.text);
  assert.equal(db.rows("SELECT * FROM workspace_audit_log").length, 0);
});
