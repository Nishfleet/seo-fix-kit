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

async function autopilotSite(t, { limitOnVerify = false, limitAfterWrites } = {}) {
  const wp = fakeWordPress();
  const stale = new Set(["/about"]);
  const limited = { on: false, onVerify: limitOnVerify, afterWrites: limitAfterWrites };
  t.after(installFetch(wp, stale, limited));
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
  return { wp, db, env, call, path, connectionId, limited };
}

test("Autopilot applies the latest audit's fixes, checks them live, undoes what didn't stick and reports back", async (t) => {
  const { wp, call, path, connectionId, env, limited } = await autopilotSite(t);

  limited.on = true;
  const [busy] = await runAutopilot(env);
  assert.equal(busy.status, "rate_limited", "a CMS limit is not a report with nothing to fix");
  const cms = (step, body) =>
    call(`/api/reports/${REPORT}/cms-fixes/${step}`, { method: "POST", body: { connectionId, ...body } });
  const preview = await cms("preview");
  assert.equal(preview.status, 429);
  assert.deepEqual(await preview.json(), {
    error:
      "WordPress's API limit was reached, even after waiting. Nothing was changed. Wait a minute, then preview again.",
    code: "CMS_RATE_LIMITED",
    rateLimited: true
  });
  const apply = await cms("apply", { ops: [{ pageUrl: `${SITE}/about`, key: "title", value: "About | Acme" }] });
  assert.equal(apply.status, 429);
  assert.equal((await apply.json()).rateLimited, true);
  limited.on = false;

  const [result] = await runAutopilot(env);
  assert.equal(result.status, "partly_kept");
  assert.ok(result.kept >= 1);
  assert.ok(result.rolledBack >= 1);
  assert.ok(wp.posts[11].fields.description, "the home page fix stays");
  assert.equal(wp.posts[12].fields.description, "Old about text", "the change that didn't show live is undone");

  const view = await (await call(path)).json();
  assert.deepEqual(
    view.runs.map((run) => run.status),
    ["partly_kept", "rate_limited"]
  );
  const pages = (rows) => rows.filter((row) => row.key === "description").map((row) => row.pageUrl);
  assert.deepEqual(pages(view.runs[0].detail.kept), [`${SITE}/`]);
  assert.deepEqual(pages(view.runs[0].detail.rolledBack), [`${SITE}/about`]);
  assert.equal((await runAutopilot(env)).length, 0, "nothing new until the next audit");
});

test("Autopilot keeps changes it couldn't undo on the record, with Undo, and says so", async (t) => {
  const { wp, call, path, env, db, limited } = await autopilotSite(t, { limitOnVerify: true });
  const [result] = await runAutopilot(env);
  assert.equal(result.status, "partly_kept");
  assert.equal(result.rolledBack, 0);
  assert.ok(result.leftChanged >= 1);
  assert.notEqual(wp.posts[12].fields.description, "Old about text", "the limit kept the undo from landing");
  const view = await (await call(path)).json();
  assert.deepEqual(view.runs[0].detail.rolledBack, []);
  assert.deepEqual(
    view.runs[0].detail.leftChanged.filter((row) => row.key === "description").map((row) => row.pageUrl),
    [`${SITE}/about`]
  );
  const applications = db.rows(
    "SELECT id, status, changes_json, error, applied_at, verify_json, verified_at FROM fix_applications"
  );
  const pages = (row) => JSON.parse(row.changes_json).map((change) => change.pageUrl);
  const keptRow = applications.find((row) => row.status === "applied");
  const leftover = applications.find((row) => row.status === "partially_rolled_back");
  assert.equal(applications.length, 2, "the kept fixes and the leftovers are separate changes");
  assert.equal(JSON.parse(keptRow.changes_json).length, result.kept);
  assert.equal(JSON.parse(leftover.changes_json).length, result.leftChanged);
  assert.ok(pages(leftover).includes(`${SITE}/about`));
  const fields = (row) => JSON.parse(row.changes_json).map((change) => `${change.pageUrl} ${change.key}`);
  assert.ok(!fields(keptRow).some((field) => fields(leftover).includes(field)));
  assert.match(
    leftover.error,
    new RegExp(`${result.leftChanged} changes? didn't show on the live page and couldn't be undone.*API limit`)
  );

  const checked = (row) => JSON.parse(row.verify_json);
  const checkedFields = (row) => checked(row).results.map((item) => `${item.pageUrl} ${item.key}`);
  assert.deepEqual(checkedFields(keptRow), fields(keptRow), "each record's live check covers only its own changes");
  assert.deepEqual(checkedFields(leftover), fields(leftover));
  assert.equal(checked(keptRow).ok, true, "the kept fixes all show live");
  assert.equal(checked(leftover).ok, false);
  assert.ok(keptRow.applied_at, "kept fixes keep their applied date");
  assert.equal(leftover.applied_at, keptRow.applied_at, "leftovers still live share the applied date");
  assert.ok(leftover.verified_at);

  limited.on = false;
  const keptBefore = wp.posts[11].fields.description;
  const retry = await call(`/api/reports/${REPORT}/cms-fixes/${leftover.id}/rollback`, { method: "POST" });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).application.status, "rolled_back");
  assert.equal(wp.posts[12].fields.description, "Old about text", "Try undo again puts the leftovers back");
  assert.equal(wp.posts[11].fields.description, keptBefore, "and leaves the fix Autopilot kept alone");
  assert.equal(db.rows("SELECT status FROM fix_applications WHERE id = ?", keptRow.id)[0].status, "applied");
});

test("Autopilot emails when the CMS stops it part way and pages stay changed", () => {
  const mail = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 4,
      kept: 0,
      rolledBack: 0,
      leftChanged: 2,
      unfinished: true,
      detail: { error: "WordPress's API limit was reached on /b, even after waiting." },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(mail.subject, "Autopilot couldn't finish on acme.example");
  assert.match(mail.text, /2 pages still have the new values\. Open the report and use Undo what was applied/);
  const kept = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 3,
      kept: 2,
      rolledBack: 0,
      leftChanged: 1,
      detail: { kept: [] },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(kept.subject, "Autopilot kept 2 of 3 fixes on acme.example");
  assert.match(kept.text, /1 change didn't show on the live page and couldn't be undone/);
});

test("Autopilot says it couldn't finish, instead of 'Didn't run', when a limit leaves pages changed", async (t) => {
  const { call, path, env, db } = await autopilotSite(t, { limitAfterWrites: 1 });
  const [result] = await runAutopilot(env);
  assert.equal(result.status, "left_changed");
  assert.ok(result.leftChanged >= 1);
  const view = await (await call(path)).json();
  assert.equal(view.runs[0].status, "left_changed");
  assert.match(view.runs[0].detail.error, /API limit was reached/);
  assert.equal(db.rows("SELECT status FROM fix_applications")[0].status, "partially_applied");
  assert.equal((await runAutopilot(env)).length, 0, "the report is handled; the owner decides about Undo");
});
