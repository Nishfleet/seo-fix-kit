import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { app } from "../../worker/index.js";
import { createTestD1 } from "./d1.mjs";
import { fakeWordPress } from "./fake-wordpress.mjs";

export const ORIGIN = "https://seofixkit.com";
export const OWNER = "owner@example.com";
export const SITE = "https://acme-widgets.example";
export const REPORT = "acme-report-0001";
export const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function installFetch(wp, stale, limited = { on: false }) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (url.hostname !== "acme-widgets.example") throw new Error(`Unexpected fetch to ${url}`);
    if (limited.onVerify && url.searchParams.has("sfk_verify")) limited.on = true;
    if (limited.afterWrites !== undefined && init.method === "POST" && url.pathname.startsWith("/wp-json/"))
      if ((limited.writes = (limited.writes || 0) + 1) > limited.afterWrites) limited.on = true;
    if (limited.on && url.pathname.startsWith("/wp-json/"))
      return Response.json({ code: "rate_limited" }, { status: 429, headers: { "retry-after": "0.25" } });
    if (url.searchParams.has("sfk_verify") && stale.has(url.pathname))
      return new Response(
        `<html><head><title>Cached</title><meta name="description" content="Old about text"></head></html>`,
        {
          headers: { "content-type": "text/html" }
        }
      );
    return wp.handle(url.href, init);
  };
  return () => {
    globalThis.fetch = original;
  };
}

export async function autopilotSite(t, { limitOnVerify = false, limitAfterWrites, askFirst } = {}) {
  const wp = fakeWordPress();
  const stale = new Set(["/about"]);
  const limited = { on: false, onVerify: limitOnVerify, afterWrites: limitAfterWrites };
  t.after(installFetch(wp, stale, limited));
  const db = createTestD1();
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  const report = JSON.parse(fs.readFileSync(new URL("../../e2e/fixtures/report.json", import.meta.url), "utf8"));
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
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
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
          cookie: [`sfk_beta_session=${token}`, cookie].filter(Boolean).join("; ")
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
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
  const start = await call("/api/fix-connections/wordpress/start", {
    method: "POST",
    body: { reportId: REPORT, siteUrl: SITE }
  });
  const cookie = (start.headers.get("set-cookie") || "").match(/sfk_cms_connect=[^;]+/)[0];
  const authorize = new URL((await start.json()).authorizeUrl);
  const success = new URL(authorize.searchParams.get("success_url"));
  success.searchParams.set("site_url", SITE);
  success.searchParams.set("user_login", "editor");
  success.searchParams.set("password", "abcd efgh ijkl");
  assert.equal((await call(success.pathname + success.search, { cookie })).status, 302);
  const connectionId = db.rows("SELECT id FROM fix_connections")[0].id;

  const path = `/api/reports/${REPORT}/autopilot`;
  const locked = await call(path, { method: "PUT", body: { enabled: true, connectionId } });
  assert.equal(locked.status, 402, "Pro and Agency only");
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const on = await (
    await call(path, {
      method: "PUT",
      body: { enabled: true, connectionId, kinds: ["descriptions"], ...(askFirst === undefined ? {} : { askFirst }) }
    })
  ).json();
  assert.equal(on.settings.enabled, true);
  assert.deepEqual(on.settings.kinds, ["descriptions"]);
  const as =
    (sessionToken) =>
    (path, { method = "GET", body } = {}) =>
      app.fetch(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers: {
            ...(body ? { "content-type": "application/json" } : {}),
            cookie: `sfk_beta_session=${sessionToken}`
          },
          body: body ? JSON.stringify(body) : undefined
        }),
        env,
        ctx
      );
  /** @description A teammate signed in to the owner's workspace with the given role. */
  const teammate = (email, role) => {
    db.insert("team_members", {
      id: `tm-${email}`,
      owner_email: OWNER,
      member_email: email,
      member_name: "",
      role,
      status: "active",
      created_at: iso(0),
      updated_at: iso(0)
    });
    const memberToken = randomBytes(32).toString("hex");
    db.insert("beta_sessions", {
      token_hash: createHash("sha256").update(memberToken).digest("hex"),
      owner_email: email,
      workspace_owner: OWNER,
      created_at: iso(0),
      expires_at: iso(-1),
      last_seen_at: iso(0),
      access_mode: "self-serve"
    });
    return as(memberToken);
  };
  return { wp, db, env, call, path, connectionId, limited, on, teammate };
}
