import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { effectiveApiScopes, requiredApiScope } from "../shared/api-scopes.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const MEMBER = "editor@acme.dev";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const later = () => new Date(Date.now() + 86_400_000).toISOString();
const now = () => new Date().toISOString();

function world(extraEnv = {}) {
  const db = createTestD1();
  return { db, env: { WAITLIST_DB: db, ...extraEnv } };
}

async function call(w, path, { method = "GET", body, session, bearer, headers = {}, form } = {}) {
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.7", ...headers } };
  if (session) init.headers.cookie = `sfk_beta_session=${session}`;
  if (bearer) init.headers.authorization = `Bearer ${bearer}`;
  if (form) {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.headers.origin = ORIGIN;
    init.body = form;
  } else if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, init), w.env, ctx);
  await Promise.all(pending);
  return response;
}

function signIn(w, email, { workspaceOwner = null, method = "email-link" } = {}) {
  const token = randomBytes(32).toString("hex");
  w.db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: email,
    workspace_owner: workspaceOwner,
    created_at: now(),
    expires_at: later(),
    last_seen_at: now(),
    access_mode: "self-serve",
    sign_in_method: method
  });
  return token;
}

function seedKey(w, email, scopes, extra = {}) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  w.db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: email,
    token_hash: sha256(secret),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: JSON.stringify(scopes),
    status: "active",
    created_at: now(),
    updated_at: now(),
    ...extra
  });
  return secret;
}

test("app sign-in keys only reach what the consent page lists", () => {
  const oauth = effectiveApiScopes(["audits:read", "audits:write", "projects:write", "fixes:write", "mcp:oauth"]);
  const allowed = (method, path) => oauth.includes(requiredApiScope(method, path));
  assert.equal(allowed("GET", "/v1/audits"), true);
  assert.equal(allowed("POST", "/v1/audits"), true);
  assert.equal(allowed("POST", "/v1/page-check"), true);
  assert.equal(allowed("POST", "/v1/audits/a1/ask"), true);
  assert.equal(allowed("PATCH", "/v1/audits/a1/repair-queue"), false);
  assert.equal(allowed("POST", "/v1/audits/a1/ads-changes"), false);
  assert.equal(allowed("POST", "/v1/audits/a1/ad-drafts"), false);
  assert.equal(allowed("DELETE", "/v1/audits/a1"), false);
  assert.equal(allowed("POST", "/v1/webhooks"), false);
  assert.equal(allowed("PATCH", "/v1/sites/acme.dev/settings"), false);
  assert.equal(allowed("POST", "/v1/bing/submit-urls"), false);
  assert.equal(allowed("POST", "/v1/some-new-route"), false, "unknown routes need a full key");
  for (const legacy of [[], ["audits:read", "audits:write", "projects:read", "projects:write"]])
    assert.ok(effectiveApiScopes(legacy).includes("fixes:write"), "older full keys keep working");
});

test("an app key is refused on a route outside its scopes", async () => {
  const w = world();
  const key = seedKey(w, OWNER, ["audits:read", "audits:write", "projects:read", "mcp:oauth"]);
  const refused = await call(w, "/v1/webhooks", { method: "POST", bearer: key, body: { url: "https://x.example" } });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).code, "API_KEY_SCOPE");
  assert.notEqual((await call(w, "/v1/projects", { bearer: key })).status, 403);
});

test("a teammate who connects an app gets a key on their own account, never the owner's", async () => {
  const w = world();
  w.db.insert("team_members", {
    id: "m1",
    owner_email: OWNER,
    member_email: MEMBER,
    role: "editor",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const registered = await call(w, "/oauth/register", {
    method: "POST",
    body: { client_name: "Owner's Claude", redirect_uris: ["http://localhost:40001/callback"] }
  });
  const { client_id } = await registered.json();
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: "http://localhost:40001/callback",
    state: "s",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256"
  });
  const session = signIn(w, MEMBER, { workspaceOwner: OWNER });
  const consent = await call(w, `/oauth/authorize?${query}`, { session });
  assert.match(await consent.text(), new RegExp(`Signed in as <strong>${MEMBER}</strong>`));
  const approved = await call(w, "/oauth/authorize", { method: "POST", session, form: query.toString() });
  assert.equal(approved.status, 303);
  const code = new URL(approved.headers.get("location")).searchParams.get("code");

  const noClient = await call(w, "/oauth/token", {
    method: "POST",
    body: { grant_type: "authorization_code", code, code_verifier: verifier }
  });
  assert.equal(noClient.status, 401);
  assert.equal((await noClient.json()).error, "invalid_client");

  const granted = await call(w, "/oauth/token", {
    method: "POST",
    body: { grant_type: "authorization_code", code, code_verifier: verifier, client_id }
  });
  assert.equal(granted.status, 200);
  assert.deepEqual(
    w.db.rows("SELECT owner_email FROM api_tokens WHERE status = 'active'").map((row) => row.owner_email),
    [MEMBER]
  );
});

test("Require SSO signs out other sign-ins and stops keys made without SSO", async () => {
  const w = world({
    GOOGLE_SSO_CLIENT_ID: "google-client",
    GOOGLE_SSO_CLIENT_SECRET: "google-secret"
  });
  w.db.insert("offer_entitlements", {
    id: "ent-agency",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: now(),
    updated_at: now()
  });
  w.db.insert("sso_domains", {
    domain: "acme.dev",
    owner_email: OWNER,
    require_sso: 1,
    verify_token: "t",
    verified_at: now(),
    created_at: now(),
    updated_at: now()
  });
  for (const method of ["email-link", "passkey", "invite-code", "shopify"]) {
    const response = await call(w, "/api/beta/session", { session: signIn(w, MEMBER, { method }) });
    assert.equal(response.status, 401, method);
    assert.equal((await response.json()).code, "SSO_REQUIRED", method);
  }
  assert.equal((await call(w, "/api/beta/session", { session: signIn(w, MEMBER, { method: "sso" }) })).status, 200);
  assert.equal(
    (await call(w, "/api/beta/session", { session: signIn(w, "someone@gmail.com", { method: "email-link" }) })).status,
    200
  );

  const plain = await call(w, "/v1/projects", { bearer: seedKey(w, OWNER, []) });
  assert.equal(plain.status, 403);
  assert.equal((await plain.json()).code, "SSO_REQUIRED");
  const viaSso = await call(w, "/v1/projects", { bearer: seedKey(w, OWNER, [], { created_via_sso: 1 }) });
  assert.notEqual(viaSso.status, 403);
});

test("a public score badge needs a verified site", async () => {
  const w = world();
  const session = signIn(w, OWNER);
  w.db.seed("audit_reports", { id: "rep-1", owner_email: OWNER, target_host: "acme.dev", report_json: "{}" });
  const refused = await call(w, "/api/reports/rep-1/badge", { method: "POST", session, body: {} });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).code, "SITE_NOT_VERIFIED");
  w.db.seed("site_claims", { id: "c1", owner_email: OWNER, host: "www.acme.dev", status: "verified" });
  const made = await call(w, "/api/reports/rep-1/badge", { method: "POST", session, body: {} });
  assert.equal(made.status, 200);
  const svg = (await made.json()).badge.imageUrl;
  assert.equal((await call(w, new URL(svg).pathname)).status, 200);
  w.db.sqlite.exec("UPDATE site_claims SET status = 'pending'");
  assert.equal((await call(w, new URL(svg).pathname)).status, 404, "a badge stops when the site is no longer verified");
});

test("a signed webhook's secret can be replaced on its own, and its URL is never shown in full", async () => {
  const w = world({ SEOFIXKIT_API_WEBHOOK_SECRET: "seed-for-tests" });
  const session = signIn(w, OWNER);
  w.db.seed("api_webhooks", {
    id: "wh1",
    owner_email: OWNER,
    url: "https://hooks.example.com/in/secret-path-1234",
    events_json: "[]",
    status: "active"
  });
  w.db.seed("api_webhooks", {
    id: "wh2",
    owner_email: OWNER,
    url: "https://hooks.example.com/in/other-5678",
    events_json: "[]",
    status: "active"
  });
  const listed = await (await call(w, "/api/developer", { session })).json();
  const urls = (listed.webhooks || []).map((hook) => hook.url);
  assert.ok(urls.length === 2 && urls.every((url) => !url.includes("secret-path")), JSON.stringify(urls));
  const first = await (
    await call(w, "/api/developer/webhooks/wh1/rotate", { method: "POST", session, body: {} })
  ).json();
  const second = await (
    await call(w, "/api/developer/webhooks/wh1/rotate", { method: "POST", session, body: {} })
  ).json();
  assert.match(first.signingSecret, /^whsec_/);
  assert.notEqual(first.signingSecret, second.signingSecret);
  assert.deepEqual(w.db.rows("SELECT id, secret_version FROM api_webhooks ORDER BY id"), [
    { id: "wh1", secret_version: 2 },
    { id: "wh2", secret_version: 0 }
  ]);
});

test("feed links can be turned off", async () => {
  const w = world();
  const session = signIn(w, OWNER);
  w.db.seed("audit_reports", {
    id: "report-feed-0001",
    owner_email: OWNER,
    target_host: "acme.dev",
    report_json: "{}",
    expires_at: later()
  });
  w.db.seed("site_claims", { id: "c2", owner_email: OWNER, host: "acme.dev", status: "verified" });
  const created = await call(w, "/api/reports/report-feed-0001/feed", { method: "POST", session, body: {} });
  assert.equal(created.status, 200);
  const { issuesUrl } = await created.json();
  const live = await call(w, new URL(issuesUrl).pathname);
  assert.equal(live.status, 200, await live.clone().text());
  assert.equal((await call(w, "/api/reports/report-feed-0001/feed", { method: "DELETE", session })).status, 200);
  assert.equal((await call(w, new URL(issuesUrl).pathname)).status, 404);
});
