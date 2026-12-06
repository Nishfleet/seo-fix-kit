import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { ipAllowed, normalizeAllowlist, parseCidr } from "../shared/ip-allowlist.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OFFICE = "203.0.113.9";
const HOME = "198.51.100.7";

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

async function call(env, path, { method = "GET", body, cookie, ip = OFFICE, bearer } = {}) {
  const headers = { "cf-connecting-ip": ip };
  if (cookie) headers.cookie = cookie;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

test("allowlist entries parse as IPv4 and IPv6 ranges and match addresses", () => {
  assert.equal(parseCidr("203.0.113.77/24").cidr, "203.0.113.0/24", "host bits are cleared");
  assert.equal(parseCidr("2001:DB8:0:0:0:0:0:1").cidr, "2001:db8::1");
  assert.ok(parseCidr("10.0.0.1/33").error);
  assert.ok(parseCidr("010.0.0.1").error, "leading zeros are refused so 010 isn't read as octal");
  assert.ok(ipAllowed(OFFICE, ["203.0.113.0/24"]));
  assert.ok(!ipAllowed(HOME, ["203.0.113.0/24"]));
  assert.ok(ipAllowed(`::ffff:${OFFICE}`, ["203.0.113.0/24"]), "IPv4-mapped IPv6 counts as IPv4");
  assert.ok(ipAllowed("2001:db8:1::5", ["2001:db8::/32"]));
  assert.ok(!ipAllowed("2001:db9::5", ["2001:db8::/32"]));
  assert.ok(!ipAllowed("", ["0.0.0.0/0"]), "a request with no address never matches");
  assert.ok(ipAllowed(HOME, []), "an empty list allows everyone");
  const typed = normalizeAllowlist(`203.0.113.0/24 # office\n203.0.113.5/24, nonsense`);
  assert.deepEqual(typed.cidrs, ["203.0.113.0/24"]);
  assert.equal(typed.errors.length, 1);
});

test("the owner's allowlist covers sessions, API keys and teammates, and can't lock the owner out by accident", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const owner = await session(env.WAITLIST_DB, "owner@example.com");

  const empty = await call(env, "/api/account/ip-allowlist", { cookie: owner });
  assert.deepEqual([empty.status, empty.json.cidrs, empty.json.currentIp], [200, [], OFFICE]);

  const key = await call(env, "/api/developer/tokens", { method: "POST", body: { label: "CI" }, cookie: owner });
  assert.equal(key.status, 200);
  const bearer = key.json.tokenSecret;

  const mate = await session(env.WAITLIST_DB, "mate@example.com");
  const now = new Date().toISOString();
  env.WAITLIST_DB.insert("team_members", {
    id: crypto.randomUUID(),
    owner_email: "owner@example.com",
    member_email: "mate@example.com",
    role: "editor",
    status: "active",
    created_at: now,
    updated_at: now
  });
  assert.equal(
    (
      await call(env, "/api/team/workspace", {
        method: "POST",
        body: { owner: "owner@example.com" },
        cookie: mate,
        ip: HOME
      })
    ).status,
    200
  );

  const invalid = await call(env, "/api/account/ip-allowlist", {
    method: "PUT",
    body: { cidrs: ["10.0.0.0/40"] },
    cookie: owner
  });
  assert.equal(invalid.status, 400);

  const lockout = await call(env, "/api/account/ip-allowlist", {
    method: "PUT",
    body: { cidrs: [`${HOME}/32`] },
    cookie: owner
  });
  assert.equal(lockout.status, 409);
  assert.equal(lockout.json.code, "IP_LOCKOUT");
  assert.equal((await call(env, "/api/account/ip-allowlist", { cookie: owner })).json.cidrs.length, 0, "nothing saved");

  const saved = await call(env, "/api/account/ip-allowlist", {
    method: "PUT",
    body: { cidrs: ["203.0.113.0/24"] },
    cookie: owner
  });
  assert.deepEqual([saved.status, saved.json.cidrs, saved.json.currentAllowed], [200, ["203.0.113.0/24"], true]);
  assert.equal((await call(env, "/api/account/security", { cookie: owner })).json.allowedNetworks, 1);

  assert.equal((await call(env, "/api/beta/session", { cookie: owner })).status, 200);
  const away = await call(env, "/api/beta/session", { cookie: owner, ip: HOME });
  assert.deepEqual([away.status, away.json.code], [403, "IP_BLOCKED"]);
  assert.match(away.json.error, new RegExp(HOME.replaceAll(".", "\\.")));

  assert.equal((await call(env, "/v1/projects", { bearer })).status, 200);
  const keyAway = await call(env, "/v1/projects", { bearer, ip: HOME });
  assert.deepEqual([keyAway.status, keyAway.json.code], [403, "IP_BLOCKED"]);

  const mateAway = await call(env, "/api/beta/session", { cookie: mate, ip: HOME });
  assert.equal(mateAway.status, 200, "the teammate keeps their own workspace");
  assert.equal(mateAway.json.ownerEmail, "mate@example.com");
  const list = await call(env, "/api/team/workspaces", { cookie: mate, ip: HOME });
  assert.equal(list.json.workspaces.find((item) => item.owner === "owner@example.com").blocked, true);
  const back = await call(env, "/api/team/workspace", {
    method: "POST",
    body: { owner: "owner@example.com" },
    cookie: mate,
    ip: HOME
  });
  assert.deepEqual([back.status, back.json.code], [403, "IP_BLOCKED"]);
  assert.equal(
    (await call(env, "/api/team/workspace", { method: "POST", body: { owner: "owner@example.com" }, cookie: mate }))
      .status,
    200
  );
  assert.equal((await call(env, "/api/beta/session", { cookie: mate })).json.ownerEmail, "owner@example.com");

  const confirmed = await call(env, "/api/account/ip-allowlist", {
    method: "PUT",
    body: { cidrs: [`${HOME}/32`], confirmLockout: true },
    cookie: owner
  });
  assert.deepEqual([confirmed.status, confirmed.json.currentAllowed], [200, false]);
  assert.equal((await call(env, "/api/beta/session", { cookie: owner })).status, 403);
  assert.equal((await call(env, "/api/beta/session", { cookie: owner, ip: HOME })).status, 200);

  const cleared = await call(env, "/api/account/ip-allowlist", {
    method: "PUT",
    body: { cidrs: [] },
    cookie: owner,
    ip: HOME
  });
  assert.deepEqual(cleared.json.cidrs, []);
  assert.equal((await call(env, "/v1/projects", { bearer, ip: "192.0.2.1" })).status, 200);

  const log = await call(env, "/api/account/audit-log", { cookie: owner });
  const changes = log.json.events.filter((event) => event.action === "ip_allowlist.changed");
  assert.deepEqual(changes.map((event) => event.target).sort(), ["1 allowed range", "1 allowed range", "Any network"]);
});
