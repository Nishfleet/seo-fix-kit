import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@acme.dev";

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.41", "user-agent": "workspace-connection-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  const json = (() => {
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  })();
  return { status: response.status, json };
}

async function session(env, sent, email) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/access/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.41" },
      body: JSON.stringify({ token })
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  return response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session="))
    .split(";")[0];
}

async function workspace() {
  const sent = [];
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: "k".repeat(48),
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}` };
      }
    }
  };
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: "plan",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: now,
    updated_at: now
  });
  db.insert("google_connections", {
    owner_email: OWNER,
    google_email: "owner@gmail.example",
    refresh_token_enc: "sealed",
    status: "active",
    created_at: now,
    updated_at: now
  });
  for (const host of ["alpha.dev", "bravo.dev"]) {
    db.insert("site_claims", {
      id: crypto.randomUUID(),
      owner_email: OWNER,
      host,
      verification_token: crypto.randomUUID(),
      status: "verified",
      created_at: now,
      updated_at: now
    });
    db.insert("google_site_links", {
      owner_email: OWNER,
      target_host: host,
      gsc_site_url: `sc-domain:${host}`,
      updated_at: now
    });
  }
  const member = async (email, hosts) => {
    db.insert("team_members", {
      id: crypto.randomUUID(),
      owner_email: OWNER,
      member_email: email,
      role: "admin",
      status: "active",
      created_at: now,
      updated_at: now
    });
    for (const host of hosts)
      db.insert("team_member_hosts", { owner_email: OWNER, member_email: email, host, created_at: now });
    return session(env, sent, email);
  };
  return {
    env,
    db,
    siteAdmin: await member("site-admin@acme.dev", ["alpha.dev"]),
    fullAdmin: await member("full-admin@acme.dev", [])
  };
}

const WORKSPACE_WRITES = [
  ["POST", "/api/google/connect"],
  ["DELETE", "/api/google"],
  ["PUT", "/api/bing-webmaster"],
  ["DELETE", "/api/bing-webmaster"],
  ["POST", "/api/github/connect"],
  ["DELETE", "/api/github"]
];

test("a site-scoped admin gets 403 on Google, Bing and GitHub connect and disconnect", async () => {
  const { env, db, siteAdmin } = await workspace();
  for (const [method, path] of WORKSPACE_WRITES) {
    const response = await call(env, path, { method, cookie: siteAdmin, body: {} });
    assert.equal(response.status, 403, `${method} ${path}`);
    assert.equal(response.json?.code, "TEAM_WORKSPACE_CONNECTION", `${method} ${path}`);
  }
  assert.equal(db.rows("SELECT status FROM google_connections")[0].status, "active", "the owner's Google stays");
});

test("an admin for every site can still change the workspace connections", async () => {
  const { env, fullAdmin } = await workspace();
  for (const [method, path] of WORKSPACE_WRITES) {
    const response = await call(env, path, { method, cookie: fullAdmin, body: {} });
    assert.notEqual(response.json?.code, "TEAM_WORKSPACE_CONNECTION", `${method} ${path}`);
  }
});

test("a site-scoped admin sees Google site links only for their own sites", async () => {
  const { env, siteAdmin, fullAdmin } = await workspace();
  const scoped = await call(env, "/api/google", { cookie: siteAdmin });
  assert.equal(scoped.status, 200, JSON.stringify(scoped.json));
  assert.deepEqual(
    scoped.json.siteLinks.map((link) => link.host),
    ["alpha.dev"]
  );
  const full = await call(env, "/api/google", { cookie: fullAdmin });
  assert.deepEqual(
    full.json.siteLinks.map((link) => link.host),
    ["alpha.dev", "bravo.dev"]
  );
});
