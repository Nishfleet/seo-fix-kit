import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { WORDPRESS_PASSWORD_RETRY_MS, loadConnection, saveConnection } from "../worker/lib/fix-connections.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const REPORT = "acme-report-0001";
const APP_ID = "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function installFetch(handle) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(url).hostname;
    if (host === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (host === "acme-widgets.example") return handle(url, init);
    throw new Error(`Unexpected fetch to ${url}`);
  };
  return () => {
    globalThis.fetch = original;
  };
}

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  db.insert("audit_reports", {
    id: REPORT,
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: new URL(report.url).hostname,
    expires_at: iso(-29)
  });
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(session).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  const call = (path, { method = "GET", body, cookie = "" } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          cookie: [`sfk_beta_session=${session}`, cookie].filter(Boolean).join("; ")
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, call };
}

async function connectThroughWordPress(call) {
  const start = await call("/api/fix-connections/wordpress/start", {
    method: "POST",
    body: { reportId: REPORT, siteUrl: SITE }
  });
  assert.equal(start.status, 200);
  const cookie = (start.headers.get("set-cookie") || "").match(/sfk_cms_connect=[^;]+/)[0];
  const success = new URL(new URL((await start.json()).authorizeUrl).searchParams.get("success_url"));
  success.searchParams.set("site_url", SITE);
  success.searchParams.set("user_login", "editor");
  success.searchParams.set("password", "abcd efgh ijkl");
  return call(success.pathname + success.search, { cookie });
}

const refusing =
  (wp, method, path) =>
  (url, init = {}) =>
    (init.method || "GET") === method && new URL(url).pathname === path
      ? Promise.resolve(Response.json({ code: "rest_forbidden", message: "Blocked" }, { status: 403 }))
      : wp.handle(url, init);

test("WordPress connect stores a password of its own and revokes the one WordPress handed back", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp.handle));
  const { db, env, call } = world();

  const done = await connectThroughWordPress(call);
  assert.equal(done.headers.get("location"), `/beta/reports/${REPORT}?cms=wordpress`);
  assert.deepEqual(
    wp.appPasswords.map((item) => [item.uuid, item.app_id]),
    [["minted-1", APP_ID]]
  );
  const [row] = db.rows("SELECT * FROM fix_connections");
  assert.ok(JSON.parse(row.meta_json).passwordReplacedAt);
  const connection = await loadConnection(env, OWNER, row.id);
  assert.notEqual(connection.credentials.appPassword, "abcd efgh ijkl");
  assert.equal(connection.credentials.appPassword, wp.passwordOf("minted-1"));
  assert.equal(connection.credentials.uuid, "minted-1");
});

test("WordPress connect saves nothing and says so when WordPress refuses to issue a new password", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(refusing(wp, "POST", "/wp-json/wp/v2/users/me/application-passwords")));
  const { db, call } = world();

  const done = await connectThroughWordPress(call);
  const location = new URL(done.headers.get("location"), ORIGIN);
  assert.match(location.searchParams.get("cms_error"), /nothing was saved/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 0);
  assert.equal(wp.appPasswords.length, 0, "the password WordPress handed back is revoked too");
});

test("WordPress connect saves nothing when the handed-back password can't be revoked, and tells the owner to remove it", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(refusing(wp, "DELETE", "/wp-json/wp/v2/users/me/application-passwords/received-1")));
  const { db, call } = world();

  const done = await connectThroughWordPress(call);
  const location = new URL(done.headers.get("location"), ORIGIN);
  assert.match(location.searchParams.get("cms_error"), /Remove the “SEO Fix Kit” app password/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 0);
  assert.deepEqual(
    wp.appPasswords.map((item) => item.uuid),
    ["received-1"],
    "the replacement is cleaned up"
  );
});

test("WordPress connect by a user who can't edit every page revokes the handed-back password", async (t) => {
  const wp = fakeWordPress();
  const handle = (url, init = {}) =>
    new URL(url).pathname === "/wp-json/wp/v2/users/me" && init.headers?.authorization
      ? Promise.resolve(Response.json({ id: 3, capabilities: { edit_posts: true } }))
      : wp.handle(url, init);
  t.after(installFetch(handle));
  const { db, call } = world();

  const done = await connectThroughWordPress(call);
  assert.match(new URL(done.headers.get("location"), ORIGIN).searchParams.get("cms_error"), /Editor or Administrator/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 0);
  assert.equal(wp.appPasswords.length, 0);
});

async function legacyConnection(env) {
  return saveConnection(env, {
    ownerEmail: OWNER,
    provider: "wordpress",
    siteHost: "acme-widgets.example",
    accountLabel: "editor",
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  });
}

test("a WordPress connection saved with the handed-back password gets its own password on next use", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp.handle));
  const { db, env } = world();
  const id = await legacyConnection(env);

  const connection = await loadConnection(env, OWNER, id);
  assert.equal(connection.credentials.uuid, "minted-1");
  assert.equal(connection.credentials.appPassword, wp.passwordOf("minted-1"));
  assert.equal(connection.credentials.revokeUuid, undefined);
  assert.deepEqual(
    wp.appPasswords.map((item) => item.uuid),
    ["minted-1"]
  );
  assert.ok(JSON.parse(db.rows("SELECT meta_json FROM fix_connections")[0].meta_json).passwordReplacedAt);

  const again = await loadConnection(env, OWNER, id);
  assert.equal(again.credentials.appPassword, connection.credentials.appPassword, "it is replaced only once");
  assert.equal(wp.appPasswords.length, 1);
});

test("a WordPress site that refuses a new password keeps its connection working and is retried a day later", async (t) => {
  const wp = fakeWordPress();
  let blocked = true;
  const handle = (url, init = {}) =>
    blocked ? refusing(wp, "POST", "/wp-json/wp/v2/users/me/application-passwords")(url, init) : wp.handle(url, init);
  t.after(installFetch(handle));
  const { env } = world();
  const id = await legacyConnection(env);

  const kept = await loadConnection(env, OWNER, id);
  assert.equal(kept.credentials.appPassword, "abcd efgh ijkl", "nothing is lost when WordPress says no");
  const posts = () => wp.calls.filter((call) => call.method === "POST").length;
  blocked = false;
  const before = posts();
  await loadConnection(env, OWNER, id);
  assert.equal(posts(), before, "no retry within the day");

  const next = await loadConnection(env, OWNER, id, Date.now() + WORDPRESS_PASSWORD_RETRY_MS + 1000);
  assert.equal(next.credentials.uuid, "minted-1");
  assert.deepEqual(
    wp.appPasswords.map((item) => item.uuid),
    ["minted-1"]
  );
});

test("a replaced WordPress password that couldn't be revoked yet is revoked on a later use", async (t) => {
  const wp = fakeWordPress();
  let blocked = true;
  const handle = (url, init = {}) =>
    blocked
      ? refusing(wp, "DELETE", "/wp-json/wp/v2/users/me/application-passwords/received-1")(url, init)
      : wp.handle(url, init);
  t.after(installFetch(handle));
  const { env } = world();
  const id = await legacyConnection(env);

  const first = await loadConnection(env, OWNER, id);
  assert.equal(first.credentials.uuid, "minted-1", "the new password is kept");
  assert.equal(first.credentials.revokeUuid, "received-1");
  blocked = false;
  const later = await loadConnection(env, OWNER, id, Date.now() + WORDPRESS_PASSWORD_RETRY_MS + 1000);
  assert.equal(later.credentials.revokeUuid, undefined);
  assert.deepEqual(
    wp.appPasswords.map((item) => item.uuid),
    ["minted-1"]
  );
});
