import assert from "node:assert/strict";
import test from "node:test";
import { call, connectApp, signedInWorld } from "./support/oauth-connect.mjs";

async function apiKey(w) {
  const made = await call(w.env, "/api/developer/tokens", {
    method: "POST",
    cookie: w.session,
    body: { label: "CI" }
  });
  assert.equal(made.status, 200, await made.clone().text());
  return (await made.json()).tokenSecret;
}

const status = async (env, path, token) => (await call(env, path, { bearer: token })).status;

async function connected(w) {
  return {
    key: await apiKey(w),
    assistant: await connectApp(w),
    extension: await connectApp(w, { extension: true })
  };
}

test("sign out everywhere also ends API keys, AI assistant tokens, their refresh tokens and the extension", async () => {
  const w = signedInWorld();
  const { key, assistant, extension } = await connected(w);
  assert.notEqual(await status(w.env, "/v1/projects", key), 401);
  assert.notEqual(await status(w.env, "/v1/projects", assistant.access_token), 401);
  assert.notEqual(
    await status(w.env, "/api/extension/page?url=https%3A%2F%2Fa.example%2F", extension.access_token),
    401
  );

  const ended = await call(w.env, "/api/account/sessions/revoke-all", { method: "POST", cookie: w.session, body: {} });
  assert.equal(ended.status, 200);
  const body = await ended.json();
  assert.equal(body.appsDisconnected, 2);
  assert.equal(body.apiKeysRevoked, 1);

  assert.equal(await status(w.env, "/v1/projects", key), 401);
  assert.equal(await status(w.env, "/v1/projects", assistant.access_token), 401);
  assert.equal(await status(w.env, "/api/extension/page?url=https%3A%2F%2Fa.example%2F", extension.access_token), 401);
  const renewed = await call(w.env, "/oauth/token", {
    method: "POST",
    form: { grant_type: "refresh_token", refresh_token: assistant.refresh_token }
  });
  assert.equal(renewed.status, 400);
  const [event] = w.db.rows("SELECT action, target FROM workspace_audit_log WHERE action = 'session.revoked_all'");
  assert.match(event.target, /2 connected apps, 1 API keys/);
});

test("sign out everywhere can keep API keys when asked, and signing out other devices leaves tokens alone", async () => {
  const w = signedInWorld();
  const { key, assistant } = await connected(w);
  const others = await call(w.env, "/api/account/sessions/revoke-all", {
    method: "POST",
    cookie: w.session,
    body: { includeThisDevice: false }
  });
  assert.equal(others.status, 200);
  assert.notEqual(await status(w.env, "/v1/projects", assistant.access_token), 401);

  const ended = await call(w.env, "/api/account/sessions/revoke-all", {
    method: "POST",
    cookie: w.session,
    body: { keepApiKeys: true }
  });
  assert.equal((await ended.json()).apiKeysRevoked, 0);
  assert.notEqual(await status(w.env, "/v1/projects", key), 401);
  assert.equal(await status(w.env, "/v1/projects", assistant.access_token), 401);
});
