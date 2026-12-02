import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { openJson, sealJson, signState, verifyState } from "../worker/lib/secret-box.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const REPORT = "acme-report-0001";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const KEY = randomBytes(32).toString("base64url");
const SHOPIFY_SECRET = "shpss_test_secret";

function fakeShopify() {
  return async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/admin/oauth/access_token") {
      return Response.json({
        access_token: "shpat_live_token",
        scope: "write_products,write_content,write_online_store_pages"
      });
    }
    if (parsed.pathname.endsWith("/graphql.json")) {
      const { query } = JSON.parse(init.body);
      if (query.includes("shop {")) {
        return Response.json({
          data: {
            shop: {
              name: "Acme",
              myshopifyDomain: "acme.myshopify.com",
              primaryDomain: { host: "acme-widgets.example" }
            }
          }
        });
      }
    }
    return new Response("{}", { status: 404 });
  };
}

function installFetch(wp) {
  const shopify = fakeShopify();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(url).hostname;
    if (host === "cloudflare-dns.com") {
      return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    }
    if (host === "acme-widgets.example") return wp.handle(url, init);
    if (host === "acme.myshopify.com") return shopify(url, init);
    throw new Error(`Unexpected fetch to ${url}`);
  };
  return () => {
    globalThis.fetch = original;
  };
}

function signIn(db, email = OWNER) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

function seedReport(db) {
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
  return report;
}

function world() {
  const db = createTestD1();
  const queued = [];
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: KEY,
    SHOPIFY_API_KEY: "shopify-client-id",
    SHOPIFY_API_SECRET: SHOPIFY_SECRET,
    AUDIT_QUEUE: { send: async (message) => queued.push(message) }
  };
  const report = seedReport(db);
  const session = signIn(db);
  const call = (path, { method = "GET", body, cookie = "", sessionToken = session } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          cookie: [sessionToken ? `sfk_beta_session=${sessionToken}` : "", cookie].filter(Boolean).join("; ")
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, report, session, call, queued };
}

function stateCookie(response) {
  const header = response.headers.get("set-cookie") || "";
  return header.match(/sfk_cms_connect=[^;]+/)[0];
}

test("credentials are sealed to their row, and OAuth state cannot be forged or reused late", async () => {
  const env = { FIX_APPLY_ENCRYPTION_KEY: KEY };
  const sealed = await sealJson(env, { token: "secret-123" }, "row-1:a@b.c:shopify");
  assert.doesNotMatch(sealed, /secret-123/);
  assert.deepEqual(await openJson(env, sealed, "row-1:a@b.c:shopify"), { token: "secret-123" });
  await assert.rejects(openJson(env, sealed, "row-2:a@b.c:shopify"));
  await assert.rejects(
    openJson({ FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") }, sealed, "row-1:a@b.c:shopify")
  );
  const state = await signState(env, { o: "a@b.c" }, 60);
  assert.equal((await verifyState(env, state)).o, "a@b.c");
  const [bodyPart, signature] = state.split(".");
  const forged = `${Buffer.from(JSON.stringify({ o: "evil@x.y", exp: 9999999999 })).toString("base64url")}.${signature}`;
  assert.equal(await verifyState(env, forged), null);
  assert.equal(await verifyState(env, `${bodyPart}.${signature}`, Date.now() + 120_000), null);
});

test("WordPress: locked until paid, then connect, preview, apply, verify by live check and re-audit, and undo", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp));
  const { db, call, queued } = world();

  const locked = await (await call(`/api/reports/${REPORT}/cms-fixes`)).json();
  assert.equal(locked.unlocked, false);
  assert.deepEqual(locked.candidates, []);
  const lockedStart = await call("/api/fix-connections/wordpress/start", {
    method: "POST",
    body: { reportId: REPORT, siteUrl: SITE }
  });
  assert.equal(lockedStart.status, 402);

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

  const wrongSite = await call("/api/fix-connections/wordpress/start", {
    method: "POST",
    body: { reportId: REPORT, siteUrl: "https://other.example" }
  });
  assert.equal(wrongSite.status, 400);

  const start = await call("/api/fix-connections/wordpress/start", {
    method: "POST",
    body: { reportId: REPORT, siteUrl: SITE }
  });
  assert.equal(start.status, 200);
  const started = await start.json();
  assert.equal(started.pluginInstalled, true);
  const authorize = new URL(started.authorizeUrl);
  assert.equal(authorize.origin + authorize.pathname, `${SITE}/wp-admin/authorize-application.php`);
  assert.equal(authorize.searchParams.get("app_name"), "SEO Fix Kit");
  const cookie = stateCookie(start);
  const success = new URL(authorize.searchParams.get("success_url"));
  success.searchParams.set("site_url", SITE);
  success.searchParams.set("user_login", "editor");
  success.searchParams.set("password", "abcd efgh ijkl");
  const callbackPath = success.pathname + success.search;

  const noCookie = await call(callbackPath, { sessionToken: "" });
  assert.equal(noCookie.status, 403, "another browser cannot finish someone else's connection");
  const done = await call(callbackPath, { sessionToken: "", cookie });
  assert.equal(done.status, 302);
  assert.equal(done.headers.get("location"), `/beta/reports/${REPORT}?cms=wordpress`);
  assert.equal(done.headers.get("referrer-policy"), "no-referrer");

  const stored = db.rows("SELECT * FROM fix_connections");
  assert.equal(stored.length, 1);
  assert.doesNotMatch(stored[0].credentials_sealed, /abcd|editor/);
  const listed = await (await call("/api/fix-connections")).json();
  assert.equal(listed.connections.length, 1);
  assert.doesNotMatch(JSON.stringify(listed), /abcd efgh|credentials/);
  const connectionId = listed.connections[0].id;

  const overview = await (await call(`/api/reports/${REPORT}/cms-fixes`)).json();
  assert.equal(overview.unlocked, true);
  assert.ok(overview.candidates.length >= 2);

  const previewResponse = await call(`/api/reports/${REPORT}/cms-fixes/preview`, {
    method: "POST",
    body: { connectionId }
  });
  assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json();
  const rows = preview.rows.filter((row) => row.key === "description");
  assert.equal(rows.length, 2);
  const about = rows.find((row) => row.pageUrl === `${SITE}/about`);
  assert.equal(about.before, "Old about text");
  assert.ok(preview.unsupported.every((item) => item.reason));
  assert.equal(Object.keys(wp.posts[12].fields).length, 1, "preview writes nothing");

  const ops = rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, value: row.after, issueIds: row.issueIds }));
  ops[0].value = "Edited by the owner before applying";
  const expectedBefore = Object.fromEntries(rows.map((row) => [`${row.pageUrl}\u0000${row.key}`, row.before]));
  const applyResponse = await call(`/api/reports/${REPORT}/cms-fixes/apply`, {
    method: "POST",
    body: { connectionId, ops, expectedBefore }
  });
  assert.equal(applyResponse.status, 201);
  const { application } = await applyResponse.json();
  assert.equal(application.status, "applied");
  assert.equal(wp.posts[11].fields.description, "Edited by the owner before applying");
  assert.equal(wp.posts[12].fields.description, rows.find((row) => row.pageUrl === `${SITE}/about`).after);
  const issueIds = ops.flatMap((op) => op.issueIds);
  const queueRows = db.rows(
    `SELECT status FROM repair_queue_items WHERE report_id = '${REPORT}' AND issue_id IN (${issueIds.map((id) => `'${id}'`).join(",")})`
  );
  assert.ok(queueRows.length && queueRows.every((row) => row.status === "applied"));

  const stale = await call(`/api/reports/${REPORT}/cms-fixes/apply`, {
    method: "POST",
    body: { connectionId, ops: [{ ...ops[1], value: "Another" }], expectedBefore }
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, "CMS_CHANGED_SINCE_PREVIEW");

  const verifyResponse = await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/verify`, {
    method: "POST",
    body: {}
  });
  assert.equal(verifyResponse.status, 200);
  const verified = (await verifyResponse.json()).application;
  assert.equal(verified.verify.ok, true);
  assert.ok(verified.rerunJobId);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].jobId, verified.rerunJobId);
  assert.equal(verified.rerun.status, "queued");

  const stranger = signIn(db, "stranger@example.com");
  assert.equal(
    (
      await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/rollback`, {
        method: "POST",
        body: {},
        sessionToken: stranger
      })
    ).status,
    404
  );
  assert.equal(
    (await call(`/api/fix-connections/${connectionId}`, { method: "DELETE", sessionToken: stranger })).status,
    404
  );

  wp.posts[12].fields.description = "Hand edit after apply";
  const rollbackResponse = await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/rollback`, {
    method: "POST",
    body: {}
  });
  const rolled = await rollbackResponse.json();
  assert.equal(rolled.application.status, "partially_rolled_back");
  assert.equal(wp.posts[11].fields.description, undefined, "restored to not set");
  assert.equal(wp.posts[12].fields.description, "Hand edit after apply", "a later hand edit is kept");
  assert.match(rolled.application.error, /edited in your CMS/);

  wp.appPasswords.push({ uuid: "u1", app_id: "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42", name: "SEO Fix Kit" });
  const removed = await call(`/api/fix-connections/${connectionId}`, { method: "DELETE" });
  assert.deepEqual(await removed.json(), { ok: true, revoked: true });
  assert.equal(wp.appPasswords.length, 0);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 0);
  assert.ok(
    wp.calls.filter((item) => item.url.includes("/wp-json/seofixkit")).every((item) => item.authorization === wp.auth)
  );
});

test("Shopify: the OAuth reply must carry a valid HMAC, and uninstalling the app deletes the connection", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp));
  const { db, call } = world();
  db.insert("fix_requests", {
    id: "fr-2",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });

  const start = await call("/api/fix-connections/shopify/start", {
    method: "POST",
    body: { reportId: REPORT, shop: "acme" }
  });
  const { authorizeUrl } = await start.json();
  const authorize = new URL(authorizeUrl);
  assert.equal(authorize.host, "acme.myshopify.com");
  assert.match(authorize.searchParams.get("scope"), /write_products/);
  const cookie = stateCookie(start);
  const params = new URLSearchParams({
    code: "c0de",
    shop: "acme.myshopify.com",
    state: authorize.searchParams.get("state"),
    timestamp: "1700000000"
  });
  const message = [...params]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const goodHmac = createHmac("sha256", SHOPIFY_SECRET).update(message).digest("hex");

  const forged = await call(`/api/fix-connections/shopify/callback?${params}&hmac=${"0".repeat(64)}`, {
    cookie,
    sessionToken: ""
  });
  assert.equal(forged.status, 400);
  const ok = await call(`/api/fix-connections/shopify/callback?${params}&hmac=${goodHmac}`, {
    cookie,
    sessionToken: ""
  });
  assert.equal(ok.status, 302);
  assert.equal(ok.headers.get("location"), `/beta/reports/${REPORT}?cms=shopify`);
  assert.equal(db.rows("SELECT * FROM fix_connections WHERE provider = 'shopify'").length, 1);

  const body = JSON.stringify({ id: 1 });
  const webhook = (hmac) =>
    app.fetch(
      new Request(`${ORIGIN}/api/webhooks/shopify`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-shopify-topic": "app/uninstalled",
          "x-shopify-shop-domain": "acme.myshopify.com",
          "x-shopify-hmac-sha256": hmac
        },
        body
      }),
      { WAITLIST_DB: db, SHOPIFY_API_SECRET: SHOPIFY_SECRET },
      ctx
    );
  assert.equal((await webhook("bad")).status, 401);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 1);
  assert.equal((await webhook(createHmac("sha256", SHOPIFY_SECRET).update(body).digest("base64"))).status, 200);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 0);
});

test("providers stay off until their secrets exist, and the WordPress plugin downloads as a zip", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const response = await app.fetch(
    new Request(`${ORIGIN}/api/fix-connections`, { headers: { cookie: `sfk_beta_session=${session}` } }),
    { WAITLIST_DB: db },
    ctx
  );
  assert.deepEqual((await response.json()).providers, { wordpress: false, shopify: false, webflow: false });
  const zip = await app.fetch(new Request(`${ORIGIN}/downloads/seo-fix-kit-connector.zip`), {}, ctx);
  assert.equal(zip.status, 200);
  const bytes = new Uint8Array(await zip.arrayBuffer());
  assert.match(new TextDecoder().decode(bytes.slice(30, 90)), /^seo-fix-kit-connector\/seo-fix-kit-connector\.php/);
});
