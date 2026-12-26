import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  WORDPRESS_PLUGIN_PHP,
  WORDPRESS_PLUGIN_README,
  WORDPRESS_PLUGIN_VERSION
} from "../shared/fix-apply/wordpress-plugin.js";
import { WORDPRESS_RELEASE } from "../shared/fix-apply/wordpress-release.js";
import {} from "../worker/lib/secret-box.js";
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

test("WordPress: locked until paid, then connect, preview, apply, verify by live check and re-audit, and undo", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp));
  const { db, env, call, queued } = world();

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
  const sealed = stored[0].credentials_sealed;
  for (const secret of ["abcd efgh ijkl", '"editor"', wp.passwordOf("minted-1")]) {
    assert.ok(!sealed.includes(secret), "the stored connection keeps no sign-in detail in plain text");
  }
  assert.deepEqual(
    wp.appPasswords.map((item) => item.uuid),
    ["minted-1"],
    "the password from the callback is replaced and revoked"
  );
  const connectionAuth = wp.header(wp.passwordOf("minted-1"));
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
    body: {
      connectionId,
      ops: [{ ...ops[1], value: "Another" }],
      expectedBefore: [{ pageUrl: rows[1].pageUrl, key: rows[1].key, before: rows[1].before }]
    }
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

  env.ADMIN_EXPORT_TOKEN = "admin-token-for-tests";
  const controls = (body) =>
    app.fetch(
      new Request(`${ORIGIN}/admin/fix-apply-controls`, {
        method: body ? "PUT" : "GET",
        headers: {
          authorization: "Bearer admin-token-for-tests",
          "cf-connecting-ip": "203.0.113.9",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  assert.equal((await controls({ pausedProviders: ["wordpress"], reason: "Checking a plugin report." })).status, 200);
  assert.deepEqual((await (await controls()).json()).controls.pausedProviders, ["wordpress"]);
  const writesBeforePause = wp.calls.filter((item) => item.method !== "GET" && item.method !== "HEAD").length;
  const pausedApply = await call(`/api/reports/${REPORT}/cms-fixes/apply`, {
    method: "POST",
    body: { connectionId, ops: [{ ...ops[1], value: "Written while paused" }] }
  });
  assert.equal(pausedApply.status, 503);
  const paused = await pausedApply.json();
  assert.equal(paused.code, "FIX_APPLY_PAUSED");
  assert.match(paused.error, /WordPress are paused.*Checking a plugin report\. Undo still works\./);
  assert.equal(
    wp.calls.filter((item) => item.method !== "GET" && item.method !== "HEAD").length,
    writesBeforePause,
    "a paused platform gets no write at all"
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

  const check = await (await call(`/api/fix-connections/${connectionId}/uninstall-check`)).json();
  assert.equal(check.applications, 1);
  assert.ok(check.changes.some((change) => change.pageUrl === `${SITE}/about` && change.key === "description"));
  assert.match(check.note, /Connector plugin/);
  assert.equal(
    (await call(`/api/fix-connections/${connectionId}/uninstall-check`, { sessionToken: stranger })).status,
    404
  );
  const reverted = await (
    await call(`/api/fix-connections/${connectionId}/revert-all`, { method: "POST", body: {} })
  ).json();
  assert.equal(reverted.applications, 1);
  assert.equal(reverted.changedSince, 1);
  assert.equal(wp.posts[12].fields.description, "Hand edit after apply", "revert-all keeps a later hand edit too");

  assert.equal(
    (await controls({})).status,
    200,
    "undo and revert-all above ran while WordPress was paused; switching back on clears the pause"
  );
  wp.appPasswords.push({ uuid: "u1", app_id: "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42", name: "SEO Fix Kit" });
  const removed = await call(`/api/fix-connections/${connectionId}`, { method: "DELETE" });
  assert.deepEqual(await removed.json(), { ok: true, revoked: true });
  assert.equal(wp.appPasswords.length, 0);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 0);
  assert.ok(
    wp.calls
      .filter((item) => item.url.includes("/wp-json/seofixkit"))
      .every((item) => item.authorization === connectionAuth)
  );
});

function seedKey(db, email, scopes = ["cms:write"]) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: email,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: JSON.stringify(scopes),
    status: "active",
    created_at: iso(0),
    updated_at: iso(0)
  });
  return secret;
}

test("an agent with an API key can list, preview, apply, verify and undo CMS fixes by audit id", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp));
  const { db, env, call } = world();
  const JOB = crypto.randomUUID();
  db.insert("audit_jobs", {
    id: JOB,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "completed",
    report_id: REPORT,
    created_at: iso(1),
    updated_at: iso(1)
  });
  const key = seedKey(db, OWNER);
  const api = (path, { method = "GET", body, bearer = key } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${bearer}`,
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );

  assert.equal((await api(`/v1/audits/${JOB}/cms-fixes`, { bearer: "" })).status, 401);
  const locked = await (await api(`/v1/audits/${JOB}/cms-fixes`)).json();
  assert.equal(locked.unlocked, false);
  assert.equal(
    (await api(`/v1/audits/${JOB}/cms-fixes/preview`, { method: "POST", body: { connectionId: "x" } })).status,
    402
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
  const success = new URL(new URL((await start.json()).authorizeUrl).searchParams.get("success_url"));
  success.searchParams.set("site_url", SITE);
  success.searchParams.set("user_login", "editor");
  success.searchParams.set("password", "abcd efgh ijkl");
  await call(success.pathname + success.search, { sessionToken: "", cookie: stateCookie(start) });

  const overview = await (await api(`/v1/audits/${JOB}/cms-fixes`)).json();
  assert.equal(overview.unlocked, true);
  assert.ok(overview.candidates.length >= 2);
  const connectionId = overview.connections[0].id;
  const preview = await (
    await api(`/v1/audits/${JOB}/cms-fixes/preview`, { method: "POST", body: { connectionId } })
  ).json();
  const rows = preview.rows.filter((row) => row.key === "description");
  assert.equal(rows.length, 2);
  const ops = rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, value: row.after, issueIds: row.issueIds }));
  const expectedBefore = Object.fromEntries(rows.map((row) => [`${row.pageUrl}\u0000${row.key}`, row.before]));
  const stranger = seedKey(db, "stranger@example.com");
  assert.equal(
    (await api(`/v1/audits/${JOB}/cms-fixes/apply`, { method: "POST", body: { connectionId, ops }, bearer: stranger }))
      .status,
    404
  );
  const mcpApply = async (args) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "apply_cms_fixes",
            arguments: { audit_id: JOB, connection_id: connectionId, confirm: true, ...args }
          }
        })
      }),
      env,
      ctx
    );
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    const result = JSON.parse(data || text).result;
    return { isError: result.isError, text: result.content[0].text, json: JSON.parse(result.content[0].text) };
  };
  const about = rows.find((row) => row.pageUrl === `${SITE}/about`);
  const aboutOp = ops.find((op) => op.pageUrl === about.pageUrl);
  wp.posts[12].fields.description = "Edited in WordPress after the preview";
  const documented = await mcpApply({
    ops,
    expected_before: rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, before: row.before }))
  });
  assert.equal(documented.isError, true, documented.text);
  assert.equal(documented.json.code, "CMS_CHANGED_SINCE_PREVIEW", documented.text);
  const byField = await mcpApply({ ops: [aboutOp], expected_before: { description: about.before } });
  assert.equal(byField.json.code, "CMS_CHANGED_SINCE_PREVIEW", byField.text);
  const ambiguous = await mcpApply({ ops, expected_before: { description: about.before } });
  assert.equal(ambiguous.json.code, "EXPECTED_BEFORE_UNKNOWN_KEY", ambiguous.text);
  const unknown = await mcpApply({ ops: [aboutOp], expected_before: { meta_description: about.before } });
  assert.equal(unknown.isError, true);
  assert.equal(unknown.json.code, "EXPECTED_BEFORE_UNKNOWN_KEY", unknown.text);
  assert.match(unknown.json.error, /meta_description/);
  assert.equal(wp.posts[12].fields.description, "Edited in WordPress after the preview", "nothing was overwritten");
  wp.posts[12].fields.description = about.before;

  const applied = await api(`/v1/audits/${JOB}/cms-fixes/apply`, {
    method: "POST",
    body: { connectionId, ops, expectedBefore }
  });
  assert.equal(applied.status, 201);
  const { application } = await applied.json();
  assert.equal(wp.posts[12].fields.description, rows.find((row) => row.pageUrl === `${SITE}/about`).after);
  const verified = await (
    await api(`/v1/audits/${JOB}/cms-fixes/${application.id}/verify`, { method: "POST", body: {} })
  ).json();
  assert.equal(verified.application.verify.ok, true);
  const rolled = await (
    await api(`/v1/audits/${REPORT}/cms-fixes/${application.id}/rollback`, { method: "POST", body: {} })
  ).json();
  assert.equal(rolled.application.status, "rolled_back");
  assert.equal(wp.posts[12].fields.description, "Old about text");
  const listed = await (await api(`/v1/audits/${JOB}/cms-fixes`)).json();
  assert.equal(listed.applications[0].status, "rolled_back");
});

test("an agent can list, preview, set and undo a redirect through the connected CMS", async (t) => {
  const wp = fakeWordPress();
  t.after(installFetch(wp));
  const { db, env, call } = world();
  db.insert("fix_requests", {
    id: "fr-r",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const key = seedKey(db, OWNER);
  const api = (path, { method = "GET", body } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const listed = await api(`/v1/audits/${REPORT}/redirects`);
  assert.equal(listed.status, 200);
  const list = await listed.json();
  assert.ok(Array.isArray(list.pages) && Array.isArray(list.redirectedLinks) && list.counts);

  const start = await call("/api/fix-connections/wordpress/start", {
    method: "POST",
    body: { reportId: REPORT, siteUrl: SITE }
  });
  const success = new URL(new URL((await start.json()).authorizeUrl).searchParams.get("success_url"));
  success.searchParams.set("site_url", SITE);
  success.searchParams.set("user_login", "editor");
  success.searchParams.set("password", "abcd efgh ijkl");
  await call(success.pathname + success.search, { sessionToken: "", cookie: stateCookie(start) });
  const { connections } = await (await api(`/v1/audits/${REPORT}/cms-fixes`)).json();
  const connectionId = connections[0].id;
  const from = `${SITE}/old-widgets`;
  const to = `${SITE}/about`;

  const preview = await (
    await api(`/v1/audits/${REPORT}/redirects/preview`, { method: "POST", body: { connectionId, from, to } })
  ).json();
  const row = preview.rows.find((entry) => entry.key === "redirect");
  assert.ok(row, JSON.stringify(preview));
  assert.equal(row.before, null);
  assert.deepEqual(wp.site.redirects, {}, "a preview writes nothing");

  const set = await api(`/v1/audits/${REPORT}/redirects`, {
    method: "POST",
    body: { connectionId, from, to, expectedBefore: row.before }
  });
  assert.equal(set.status, 201, await set.clone().text());
  const { application } = await set.json();
  assert.equal(wp.site.redirects["/old-widgets"].to, to);
  const rolled = await (
    await api(`/v1/audits/${REPORT}/cms-fixes/${application.id}/rollback`, { method: "POST", body: {} })
  ).json();
  assert.equal(rolled.application.status, "rolled_back");
  assert.equal(wp.site.redirects["/old-widgets"], undefined);
});

test("the WordPress connector offers its own updates from seofixkit.com", async () => {
  const response = await app.fetch(
    new Request("https://seofixkit.com/downloads/seo-fix-kit-connector.json"),
    {},
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 200);
  const info = await response.json();
  assert.equal(info.version, WORDPRESS_RELEASE.version);
  assert.equal(info.package, "https://seofixkit.com/downloads/seo-fix-kit-connector.zip");
  assert.match(info.tested, /^\d+\.\d+$/);
  const header = WORDPRESS_PLUGIN_PHP.slice(0, WORDPRESS_PLUGIN_PHP.indexOf("*/"));
  assert.match(header, /Update URI: https:\/\/seofixkit\.com\/\n/);
  assert.match(WORDPRESS_PLUGIN_PHP, /add_filter\('update_plugins_seofixkit\.com'/);
  assert.match(
    WORDPRESS_PLUGIN_PHP,
    /strpos\(\(string\) \$data\['package'\], self::SERVICE \. '\/'\)/,
    "only our own zip"
  );
  assert.match(info.sha256, /^[a-f0-9]{64}$/);
  const zip = await app.fetch(new Request(info.package), {}, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(
    createHash("sha256")
      .update(Buffer.from(await zip.arrayBuffer()))
      .digest("hex"),
    info.sha256
  );
  assert.match(
    WORDPRESS_PLUGIN_PHP,
    /add_filter\('upgrader_pre_download', array\(__CLASS__, 'update_download'\), 10, 4\)/
  );
  const download = WORDPRESS_PLUGIN_PHP.slice(
    WORDPRESS_PLUGIN_PHP.indexOf("public static function update_download("),
    WORDPRESS_PLUGIN_PHP.indexOf("private static function update_offer(")
  );
  assert.match(
    download,
    /if \(empty\(\$info\['sha256'\]\) \|\| empty\(\$info\['package'\]\) \|\| \$info\['package'\] !== \$package\) \{\n\t{3}return new WP_Error/
  );
  assert.match(
    download,
    /if \(!is_string\(\$hash\) \|\| !hash_equals\(\$info\['sha256'\], \$hash\)\) \{\n\t{3}wp_delete_file\(\$file\);\n\t{3}return new WP_Error/
  );
});

test("the WordPress.org build leaves out the self-updater; the seofixkit.com zip keeps it", async () => {
  const { wordpressPluginFiles, wordpressPluginPhp } = await import("../shared/fix-apply/wordpress-plugin.js");
  assert.equal(wordpressPluginPhp(), WORDPRESS_PLUGIN_PHP);
  const org = wordpressPluginPhp({ wordpressOrg: true });
  const header = org.slice(0, org.indexOf("*/"));
  assert.doesNotMatch(header, /Update URI/);
  assert.doesNotMatch(
    org,
    /update_plugins_seofixkit\.com|pre_set_site_transient_update_plugins|upgrader_pre_download|seofixkit_update_info/
  );
  assert.doesNotMatch(org, /function (fetch_)?update_(info|offer|check|transient|download)\(/);
  assert.match(header, new RegExp(`Version: ${WORDPRESS_PLUGIN_VERSION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n`));
  assert.match(org, /public static function action_links\(\$links\)/, "the code after the updater is kept");
  assert.equal(
    WORDPRESS_PLUGIN_PHP.length - org.length,
    WORDPRESS_PLUGIN_PHP.slice(WORDPRESS_PLUGIN_PHP.indexOf("\tprivate static function update_info()")).indexOf(
      "\tpublic static function action_links"
    ) +
      [
        " * Update URI: https://seofixkit.com/\n",
        "\t\tadd_filter('update_plugins_seofixkit.com', array(__CLASS__, 'update_check'), 10, 3);\n",
        "\t\tadd_filter('pre_set_site_transient_update_plugins', array(__CLASS__, 'update_transient'));\n",
        "\t\tadd_filter('upgrader_pre_download', array(__CLASS__, 'update_download'), 10, 4);\n",
        "\tconst UPDATE_INFO = 'seofixkit_update_info';\n"
      ].join("").length,
    "nothing else is removed"
  );
  const files = wordpressPluginFiles({ wordpressOrg: true });
  assert.deepEqual(
    files.map((file) => file.path),
    [
      "seo-fix-kit-connector/seo-fix-kit-connector.php",
      "seo-fix-kit-connector/readme.txt",
      "seo-fix-kit-connector/uninstall.php"
    ]
  );
  assert.equal(files[0].content, org);
  assert.equal(wordpressPluginFiles()[0].content, WORDPRESS_PLUGIN_PHP);
});

test("the plugin header, readme Description and FAQ name exactly the SEO plugins the PHP writes into", () => {
  const names = {
    yoast: "Yoast SEO",
    rankmath: "Rank Math",
    seopress: "SEOPress",
    aioseo: "All in One SEO",
    tsf: "The SEO Framework"
  };
  const mapsAt = WORDPRESS_PLUGIN_PHP.indexOf(
    "\t\t$maps = array(",
    WORDPRESS_PLUGIN_PHP.indexOf("function meta_keys(")
  );
  const maps = WORDPRESS_PLUGIN_PHP.slice(mapsAt, WORDPRESS_PLUGIN_PHP.indexOf("\n\t\t);\n", mapsAt));
  const written = [...maps.matchAll(/^\t{3}'(\w+)' => array\(/gm)].map((match) => match[1]);
  const write = WORDPRESS_PLUGIN_PHP.slice(WORDPRESS_PLUGIN_PHP.indexOf("public static function write($request)"));
  if (/if \('aioseo' === \$plugin\) \{\n\t{3}\$post = \\AIOSEO/.test(write)) written.push("aioseo");
  const handEdit = WORDPRESS_PLUGIN_PHP.match(/const HAND_EDIT_PLUGINS = array\(([^)]*)\)/)[1].match(/\w+/g);
  const expected = written.filter((id) => !handEdit.includes(id)).map((id) => names[id] ?? `unknown ${id}`);
  assert.deepEqual(expected.toSorted(), Object.values(names).toSorted(), "the PHP writes into every named SEO plugin");
  const list = (text) =>
    text
      .split(/, | or | and /)
      .map((name) => name.trim())
      .toSorted();
  const header = WORDPRESS_PLUGIN_PHP.slice(0, WORDPRESS_PLUGIN_PHP.indexOf("*/"));
  assert.deepEqual(
    list(header.match(/Writes into (.+) when one is active\./)[1]),
    expected.toSorted(),
    "plugin header"
  );
  const description = WORDPRESS_PLUGIN_README.split("== Description ==")[1].split("\n== ")[0];
  assert.deepEqual(list(description.match(/\nIf (.+) is active, fixes are written/)[1]), expected.toSorted(), "readme");
  const faq = WORDPRESS_PLUGIN_README.split("== Frequently Asked Questions ==")[1].split("\n== ")[0];
  assert.deepEqual(list(faq.match(/It writes into (.+?)\. /)[1]), expected.toSorted(), "readme FAQ");
});

test("the readme is tested up to WordPress 7.2, released 8 December 2026", () => {
  const tested = WORDPRESS_PLUGIN_README.match(/^Tested up to: (\d+)\.(\d+)$/m);
  assert.ok(tested, "Tested up to is a major version");
  assert.ok(Number(tested[1]) * 100 + Number(tested[2]) >= 702, `Tested up to ${tested[1]}.${tested[2]}`);
});

test("npm run wordpress:zip -- --wordpress-org writes a zip without the self-updater", async () => {
  const { execFileSync } = await import("node:child_process");
  const { inflateRawSync } = await import("node:zlib");
  const script = new URL("../server/build-wordpress-plugin.js", import.meta.url);
  const target = new URL(
    `../dist-wordpress/seo-fix-kit-connector-${WORDPRESS_PLUGIN_VERSION}-wordpress-org.zip`,
    import.meta.url
  ).pathname;
  fs.rmSync(target, { force: true });
  const out = execFileSync(process.execPath, [script.pathname, "--wordpress-org"], { encoding: "utf8" });
  assert.equal(out.match(/^Wrote (.+\.zip)$/m)?.[1], target, out);
  const zip = fs.readFileSync(target);
  const entries = {};
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    const method = zip.readUInt16LE(at + 8);
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const extraLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 30, at + 30 + nameLength);
    const start = at + 30 + nameLength + extraLength;
    const data = zip.subarray(start, start + size);
    entries[name] = (method === 8 ? inflateRawSync(data) : data).toString("utf8");
    at = start + size;
  }
  assert.deepEqual(Object.keys(entries), [
    "seo-fix-kit-connector/seo-fix-kit-connector.php",
    "seo-fix-kit-connector/readme.txt",
    "seo-fix-kit-connector/uninstall.php"
  ]);
  const php = entries["seo-fix-kit-connector/seo-fix-kit-connector.php"];
  assert.match(php, /^<\?php\n\/\*\*\n \* Plugin Name: SEO Fix Kit Connector\n/);
  assert.doesNotMatch(php.slice(0, php.indexOf("*/")), /Update URI/);
  assert.doesNotMatch(php, /update_plugins_seofixkit\.com|pre_set_site_transient_update_plugins|seofixkit_update_info/);
  assert.equal(entries["seo-fix-kit-connector/readme.txt"], WORDPRESS_PLUGIN_README);
});

test("the plugin readme lists each external service once", () => {
  const services = WORDPRESS_PLUGIN_README.split("== External services ==")[1].split("\n== ")[0];
  const bullets = services.split("\n").filter((line) => line.startsWith("* "));
  const labels = bullets.map((line) => line.slice(2, line.indexOf(":")));
  assert.equal(new Set(labels).size, labels.length, labels.join(" | "));
  assert.equal(bullets.filter((line) => line.includes("Application Password that you create")).length, 1);
});

test("the WordPress plugin zip meets the WordPress.org readme and header rules", async () => {
  const response = await app.fetch(
    new Request("https://seofixkit.com/downloads/seo-fix-kit-connector.zip"),
    {},
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/zip");
  const header = WORDPRESS_PLUGIN_PHP.slice(0, WORDPRESS_PLUGIN_PHP.indexOf("*/"));
  assert.ok(header.includes(`Version: ${WORDPRESS_PLUGIN_VERSION}\n`));
  assert.match(header, /Text Domain: seo-fix-kit-connector\n/);
  assert.match(header, /License: GPLv2 or later/);
  const readme = WORDPRESS_PLUGIN_README.split("\n");
  const field = (name) => (readme.find((line) => line.startsWith(`${name}: `)) || "").slice(name.length + 2);
  assert.equal(field("Stable tag"), WORDPRESS_PLUGIN_VERSION);
  assert.match(field("Tested up to"), /^\d+\.\d+$/);
  const tags = field("Tags").split(",");
  assert.ok(tags.length >= 1 && tags.length <= 5);
  const summary = readme[readme.findIndex((line) => line.startsWith("License URI: ")) + 2];
  assert.ok(summary.length > 0 && summary.length <= 150);
  assert.match(WORDPRESS_PLUGIN_README, /== External services ==/);
  assert.ok(WORDPRESS_PLUGIN_README.includes(`= ${WORDPRESS_PLUGIN_VERSION} =`));
  assert.ok(Buffer.byteLength(WORDPRESS_PLUGIN_README) < 10_000);
  assert.match(WORDPRESS_PLUGIN_PHP, /check_admin_referer\('seofixkit_check'\)/);
  assert.match(WORDPRESS_PLUGIN_PHP, /current_user_can\('manage_options'\)/);
  assert.match(WORDPRESS_PLUGIN_PHP, /update_user_meta\(get_current_user_id\(\), self::KEY_OPTION/);
  assert.doesNotMatch(
    WORDPRESS_PLUGIN_PHP,
    /(update|get)_option\(self::KEY_OPTION/,
    "API keys are per user, not site-wide"
  );
  const zip = Buffer.from(await response.arrayBuffer()).toString("latin1");
  assert.ok(zip.includes("seo-fix-kit-connector/uninstall.php"));
  assert.ok(zip.includes("WP_UNINSTALL_PLUGIN"));
});

test("Webflow EU hosting: sign-in, token, API calls and revoke all use the EU hosts and the EU app", async (t) => {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.host === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (url.host === "acme-widgets.example") return new Response("", { status: 404 });
    seen.push(`${init.method || "GET"} ${url.host}${url.pathname}`);
    if (url.host === "api.eu.webflow.com" && url.pathname === "/oauth/access_token") {
      assert.equal(JSON.parse(init.body).client_id, "eu-client");
      return Response.json({ access_token: "eu-token" });
    }
    if (url.host === "api.eu.webflow.com" && url.pathname === "/v2/sites") {
      assert.equal(init.headers.authorization, "Bearer eu-token");
      return Response.json({
        sites: [
          { id: "site-eu", shortName: "acme", displayName: "Acme EU", customDomains: [{ url: "acme-widgets.example" }] }
        ]
      });
    }
    if (url.host === "eu.webflow.com" && url.pathname === "/oauth/revoke_authorization") {
      assert.equal(JSON.parse(init.body).client_id, "eu-client");
      return Response.json({ did_revoke: true });
    }
    throw new Error(`Unexpected fetch to ${url.href}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const { db, env, call } = world();
  db.insert("fix_requests", {
    id: "fr-eu",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });

  const off = await call("/api/fix-connections/webflow/start", { method: "POST", body: { reportId: REPORT } });
  assert.equal(off.status, 503, "no Webflow app configured");
  env.WEBFLOW_EU_CLIENT_ID = "eu-client";
  env.WEBFLOW_EU_CLIENT_SECRET = "eu-secret";
  const overview = await (await call(`/api/reports/${REPORT}/cms-fixes`)).json();
  assert.equal(overview.providers.webflowEu, true);
  const usOnly = await call("/api/fix-connections/webflow/start", { method: "POST", body: { reportId: REPORT } });
  assert.equal(usOnly.status, 503, "the US app isn't set up, so only EU sites can connect");

  const start = await call("/api/fix-connections/webflow/start", {
    method: "POST",
    body: { reportId: REPORT, region: "eu" }
  });
  assert.equal(start.status, 200);
  const authorize = new URL((await start.json()).authorizeUrl);
  assert.equal(authorize.origin + authorize.pathname, "https://eu.webflow.com/oauth/authorize");
  assert.equal(authorize.searchParams.get("client_id"), "eu-client");
  const done = await call(
    `/api/fix-connections/webflow/callback?code=abc&state=${encodeURIComponent(authorize.searchParams.get("state"))}`,
    { sessionToken: "", cookie: stateCookie(start) }
  );
  assert.equal(done.headers.get("location"), `/beta/reports/${REPORT}?cms=webflow`);
  const [stored] = db.rows("SELECT * FROM fix_connections");
  assert.deepEqual(JSON.parse(stored.meta_json), { siteId: "site-eu", shortName: "acme", region: "eu" });

  const listed = await (await call("/api/fix-connections")).json();
  const removed = await call(`/api/fix-connections/${listed.connections[0].id}`, { method: "DELETE" });
  assert.equal(removed.status, 200);
  assert.deepEqual(seen, [
    "POST api.eu.webflow.com/oauth/access_token",
    "GET api.eu.webflow.com/v2/sites",
    "POST eu.webflow.com/oauth/revoke_authorization"
  ]);
});
