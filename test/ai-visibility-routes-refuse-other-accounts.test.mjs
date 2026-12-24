import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const MEMBER = "member@example.com";
const at = new Date().toISOString();
const NOT_TRACKED = "That site isn't tracked on this account.";
globalThis.fetch = async () => new Response("{}", { status: 503 });
const ids = { own: crypto.randomUUID(), shared: crypto.randomUUID(), other: crypto.randomUUID() };

const SITE_ROUTES = [
  ["GET", ""],
  ["GET", "/ideas"],
  ["GET", "/follow-ups"],
  ["POST", "/follow-ups/track", { question: "Is it waterproof?", engine: "openai" }],
  ["GET", "/topics"],
  ["GET", "/consensus"],
  ["GET", "/sentiment"],
  ["GET", "/cited-sources"],
  ["GET", "/answers.csv"],
  ["POST", "/prompt-volumes", { prompts: ["Best trail shoes"] }],
  ["PATCH", "", { paused: true }],
  ["POST", "/run", {}],
  ["DELETE", ""]
];
const API_ONLY_SITE_ROUTES = [["GET", "/trend"]];
const OPEN_ROUTES = [
  ["GET", "/api/ai-visibility"],
  ["POST", "/api/ai-visibility/sites", { host: "fresh.example" }],
  ["POST", "/api/ai-visibility/mentions", { host: "fresh.example" }],
  ["GET", "/v1/ai-visibility/sites"],
  ["POST", "/v1/ai-visibility/sites", { host: "fresh.example" }],
  ["POST", "/v1/ai-visibility/explore", { prompt: "Best trail shoes" }],
  ["POST", "/v1/ai-visibility/mentions", { host: "fresh.example" }]
];

const siteRoutes = (prefix) => [
  ...SITE_ROUTES.map(([method, tail, body]) => ({ method, tail, body, prefix })),
  ...(prefix === "/v1" ? API_ONLY_SITE_ROUTES.map(([method, tail]) => ({ method, tail, prefix })) : [])
];

function world() {
  const db = createTestD1();
  const sent = [];
  for (const owner of [OWNER, OTHER])
    db.insert("offer_entitlements", {
      id: `e-${owner}`,
      owner_email: owner,
      offer_key: "proof_monitoring",
      provider: "dodo",
      status: "active",
      created_at: at,
      updated_at: at
    });
  for (const [id, owner, host] of [
    [ids.own, OWNER, "owner-only.example"],
    [ids.shared, OWNER, "shared.example"],
    [ids.other, OTHER, "other.example"]
  ])
    db.insert("ai_visibility_sites", {
      id,
      owner_email: owner,
      target_host: host,
      brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
      competitors_json: "[]",
      prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
      engines_json: JSON.stringify(["openai"]),
      next_run_at: at,
      created_at: at,
      updated_at: at
    });
  db.insert("team_members", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    member_email: MEMBER,
    role: "editor",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("team_member_hosts", { owner_email: OWNER, member_email: MEMBER, host: "shared.example", created_at: at });
  const env = {
    WAITLIST_DB: db,
    DATAFORSEO_LOGIN: "login",
    DATAFORSEO_PASSWORD: "password",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `m${sent.length}` };
      }
    }
  };
  return { db, env, sent };
}

async function call(env, method, path, { body, cookie, bearer } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.41", "user-agent": "authz-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const response = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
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

async function signIn(env, sent, email) {
  await call(env, "POST", "/api/access/request", { body: { email } });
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

function apiKey(db, owner) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "authz",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  return secret;
}

const label = (route, id) => `${route.method} ${route.prefix}/ai-visibility/sites/${id}${route.tail}`;
const path = (route, id) => `${route.prefix}/ai-visibility/sites/${id}${route.tail}`;

test("every AI visibility route refuses signed-out callers", async () => {
  const { env } = world();
  const routes = [
    ...siteRoutes("/api").map((route) => [route.method, path(route, ids.own), route.body]),
    ...siteRoutes("/v1").map((route) => [route.method, path(route, ids.own), route.body]),
    ...OPEN_ROUTES
  ];
  for (const [method, url, body] of routes) {
    const { status } = await call(env, method, url, { body });
    assert.equal(status, 401, `${method} ${url}`);
  }
});

test("another account's site reads as not found on every AI visibility route, by session and by API key", async () => {
  const { db, env, sent } = world();
  const other = { cookie: await signIn(env, sent, OTHER) };
  const otherKey = { bearer: apiKey(db, OTHER) };
  for (const [prefix, auth] of [
    ["/api", other],
    ["/v1", otherKey]
  ])
    for (const route of siteRoutes(prefix)) {
      const { status, json } = await call(env, route.method, path(route, ids.own), { body: route.body, ...auth });
      assert.deepEqual([status, json?.error], [404, NOT_TRACKED], label(route, "<owner's site>"));
    }
  for (const [prefix, auth] of [
    ["/api", other],
    ["/v1", otherKey]
  ]) {
    const list = await call(env, "GET", prefix === "/api" ? "/api/ai-visibility" : "/v1/ai-visibility/sites", auth);
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.json.sites.map((site) => site.id),
      [ids.other],
      `${prefix} lists only the caller's own sites`
    );
  }
  assert.equal(db.rows("SELECT id FROM ai_visibility_sites").length, 3, "nothing was deleted");
});

test("a teammate limited to some sites is refused the workspace's other sites", async () => {
  const { db, env, sent } = world();
  const member = { cookie: await signIn(env, sent, MEMBER) };
  for (const route of siteRoutes("/api")) {
    const { status } = await call(env, route.method, path(route, ids.own), { body: route.body, ...member });
    assert.equal(status, 403, label(route, "<site outside the teammate's list>"));
  }
  for (const [method, url, body] of [
    ["POST", "/api/ai-visibility/sites", { host: "owner-only.example" }],
    ["POST", "/api/ai-visibility/mentions", { host: "owner-only.example" }]
  ]) {
    const { status } = await call(env, method, url, { body, ...member });
    assert.equal(status, 403, `${method} ${url} for a host outside the list`);
  }
  const list = await call(env, "GET", "/api/ai-visibility", member);
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.json.sites.map((site) => site.id),
    [ids.shared]
  );
  assert.equal(db.rows("SELECT id FROM ai_visibility_sites").length, 3, "nothing was deleted");
});

test("the same calls go through for the owner and for a teammate on a site in their list", async () => {
  const { env, sent } = world();
  const owner = { cookie: await signIn(env, sent, OWNER) };
  const member = { cookie: await signIn(env, sent, MEMBER) };
  for (const [who, auth, id] of [
    ["owner", owner, ids.own],
    ["teammate", member, ids.shared]
  ])
    for (const route of siteRoutes("/api").filter((item) => item.method !== "DELETE")) {
      const { status, json } = await call(env, route.method, path(route, id), { body: route.body, ...auth });
      assert.ok(
        ![401, 403].includes(status) && json?.error !== NOT_TRACKED,
        `${who}: ${label(route, id)} answered ${status} ${json?.error || ""}`
      );
    }
});
