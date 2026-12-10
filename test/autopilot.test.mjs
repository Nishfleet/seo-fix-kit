import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { autopilotPicks, shouldPause, splitVerified } from "../shared/autopilot.js";
import { runAutopilot } from "../worker/routes/autopilot.js";
import { buildAutopilotEmail } from "../worker/lib/autopilot-emails.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const REPORT = "acme-report-0001";
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

test("Autopilot picks only safe, allowed changes and pauses when most don't stick", () => {
  const row = (pageUrl, key, after, changed = true) => ({ pageUrl, key, before: "", after, changed, issueIds: ["i"] });
  const { picks, skipped } = autopilotPicks(
    [
      row("/a", "description", "A clear description of page A for searchers."),
      row("/a", "title", "Page A title that reads well"),
      row("/a", "alt:/x.jpg", "Steel widget"),
      row("/a", "og:title", "Page A title that reads well"),
      row("/b", "robotsTxt", "User-agent: *"),
      row("/b", "jsonLd", '{"@type":"Organization"}'),
      row("/c", "description", "short"),
      row("/d", "description", "Already right text here", false)
    ],
    { kinds: ["titles", "descriptions", "alt"] }
  );
  assert.deepEqual(
    picks.map((pick) => `${pick.pageUrl} ${pick.key}`),
    ["/a description", "/a title", "/a alt:/x.jpg"]
  );
  assert.deepEqual(
    skipped.map((item) => item.reason),
    [
      "page change limit",
      "not a change Autopilot makes",
      "turned off in Autopilot",
      "suggested text too short",
      "already right"
    ]
  );
  const changes = [
    { pageUrl: "/a", key: "title" },
    { pageUrl: "/b", key: "title" }
  ];
  const split = splitVerified(changes, { results: [{ pageUrl: "/a", key: "title", ok: true }] });
  assert.deepEqual(split.kept, [changes[0]]);
  assert.deepEqual(split.failed, [changes[1]]);
  assert.equal(shouldPause({ applied: 2, rolledBack: 2 }), false, "too few to judge");
  assert.equal(shouldPause({ applied: 4, rolledBack: 3 }), true);
  const mail = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 3,
      kept: 2,
      rolledBack: 1,
      detail: { kept: [{ pageUrl: "/a", key: "alt:/x" }] },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(mail.subject, "Autopilot kept 2 of 3 fixes on acme.example");
  assert.match(mail.text, /image alt text on \/a/);
});

function installFetch(wp, stale) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (url.hostname !== "acme-widgets.example") throw new Error(`Unexpected fetch to ${url}`);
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

test("Autopilot applies the latest audit's fixes, checks them live, undoes what didn't stick and reports back", async (t) => {
  const wp = fakeWordPress();
  const stale = new Set(["/about"]);
  t.after(installFetch(wp, stale));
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
    await call(path, { method: "PUT", body: { enabled: true, connectionId, kinds: ["descriptions"] } })
  ).json();
  assert.equal(on.settings.enabled, true);
  assert.deepEqual(on.settings.kinds, ["descriptions"]);

  const [result] = await runAutopilot(env);
  assert.equal(result.status, "partly_kept");
  assert.ok(result.kept >= 1);
  assert.ok(result.rolledBack >= 1);
  assert.ok(wp.posts[11].fields.description, "the home page fix stays");
  assert.equal(wp.posts[12].fields.description, "Old about text", "the change that didn't show live is undone");

  const view = await (await call(path)).json();
  assert.equal(view.runs.length, 1);
  assert.equal(view.runs[0].status, "partly_kept");
  const pages = (rows) => rows.filter((row) => row.key === "description").map((row) => row.pageUrl);
  assert.deepEqual(pages(view.runs[0].detail.kept), [`${SITE}/`]);
  assert.deepEqual(pages(view.runs[0].detail.rolledBack), [`${SITE}/about`]);
  assert.equal((await runAutopilot(env)).length, 0, "nothing new until the next audit");
});
