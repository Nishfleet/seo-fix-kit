import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import {
  assigneeLine,
  assigneeNamer,
  authorizeUrl,
  challengeFor,
  clicksLine,
  codeFromRedirect,
  randomVerifier
} from "../extension/account.js";
import { app } from "../worker/index.js";
import { compareRecheck, pageKey, recheckExtensionPage } from "../worker/routes/extension.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const REPORT = "acme-ext-report";
const REDIRECT = "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/connected";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const FINDINGS = [
  { id: "f-alt", severity: "warning", title: "Images without alt text", pageUrl: `${SITE}/shoes` },
  { id: "f-title", severity: "critical", title: "Missing title", pageUrl: `${SITE}/shoes/` },
  { id: "f-done", severity: "warning", title: "Thin content", pageUrl: `${SITE}/shoes` },
  { id: "f-other", severity: "critical", title: "Broken link", pageUrl: `${SITE}/about` },
  { id: "f-good", severity: "good", title: "Has canonical", pageUrl: `${SITE}/shoes` }
];

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  db.insert("audit_reports", {
    id: REPORT,
    url: `${SITE}/`,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({ url: `${SITE}/`, findings: FINDINGS, pages: [] }),
    created_at: iso(2),
    updated_at: iso(2),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(1),
    updated_at: iso(1)
  });
  db.insert("team_members", {
    id: "tm-1",
    owner_email: OWNER,
    member_email: "sam@example.com",
    member_name: "Sam Lee",
    role: "editor",
    status: "active",
    created_at: iso(3),
    updated_at: iso(3)
  });
  for (const [issue, status] of [
    ["f-title", "in_progress"],
    ["f-done", "fixed"]
  ]) {
    db.insert("issue_collaboration", {
      id: `ic-${issue}`,
      report_id: REPORT,
      owner_email: OWNER,
      issue_id: issue,
      assignee_email: "sam@example.com",
      status,
      created_at: iso(1),
      updated_at: iso(1)
    });
  }
  db.insert("ai_fix_drafts", {
    id: "draft-1",
    owner_email: OWNER,
    report_id: REPORT,
    page_url: `${SITE}/shoes`,
    kind: "title",
    target: "",
    before_value: "",
    value: "Steel work shoes for workshops | Acme",
    status: "draft",
    created_at: iso(1),
    updated_at: iso(1)
  });
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return { db, env, session };
}

async function call(env, path, { method = "GET", body, bearer, cookie, form, headers = {} } = {}) {
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.9", ...headers } };
  if (bearer) init.headers.authorization = `Bearer ${bearer}`;
  if (cookie) init.headers.cookie = `sfk_beta_session=${cookie}`;
  if (form) {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(form).toString();
  } else if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return app.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
}

async function connectExtension({ env, session }) {
  const registered = await call(env, "/oauth/register", {
    method: "POST",
    body: { client_name: "SEO Fix Kit for Chrome", redirect_uris: [REDIRECT] }
  });
  assert.equal(registered.status, 201);
  const { client_id } = await registered.json();
  const verifier = randomVerifier();
  const target = new URL(
    authorizeUrl({ clientId: client_id, redirectUri: REDIRECT, state: "st", challenge: await challengeFor(verifier) })
  );
  assert.equal(target.searchParams.get("scope"), "extension");
  const consent = await call(env, `${target.pathname}${target.search}`, { cookie: session });
  const page = await consent.text();
  assert.match(page, /<h1>Connect the Chrome extension\?<\/h1>/);
  assert.match(page, /calls itself "SEO Fix Kit for Chrome"/);
  assert.doesNotMatch(page, /returns to <strong>/, "the extension's chromiumapp.org address means nothing to a person");
  assert.match(page, /class="button secondary"[^>]*>Cancel<\/a><button type="submit">Allow<\/button>/);
  assert.match(page, /28-day clicks for the page you're viewing/);
  const approved = await call(env, "/oauth/authorize", {
    method: "POST",
    cookie: session,
    headers: { origin: ORIGIN },
    form: Object.fromEntries(target.searchParams)
  });
  assert.equal(approved.status, 303);
  const code = codeFromRedirect(approved.headers.get("location"), "st");
  const granted = await call(env, "/oauth/token", {
    method: "POST",
    form: { grant_type: "authorization_code", code, code_verifier: verifier, client_id, redirect_uri: REDIRECT }
  });
  assert.equal(granted.status, 200);
  const body = await granted.json();
  assert.equal(body.scope, "extension");
  assert.equal(granted.headers.get("access-control-allow-origin"), "*");
  return body.access_token;
}

test("the extension signs in with a key that only works for the extension", async () => {
  const w = world();
  const token = await connectExtension(w);
  const row = w.db.rows("SELECT scopes_json, label FROM api_tokens")[0];
  assert.deepEqual(JSON.parse(row.scopes_json), ["extension"]);
  assert.equal(row.label, "SEO Fix Kit for Chrome (sign-in)");

  const refused = await call(w.env, "/v1/audits", { bearer: token });
  assert.equal(refused.status, 403);
  assert.match((await refused.json()).error, /only works there/);
  assert.equal((await call(w.env, "/mcp", { method: "POST", bearer: token, body: {} })).status >= 400, true);

  const preflight = await call(w.env, "/api/extension/page", { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /authorization/);
  assert.equal((await call(w.env, "/api/extension/page?url=https://x.example/")).status, 401);
});

test("the extension shows this page's open problems, owner and AI fixes, then approves one", async () => {
  const w = world();
  const token = await connectExtension(w);
  const response = await call(w.env, `/api/extension/page?url=${encodeURIComponent(`${SITE}/shoes?utm=x#top`)}`, {
    bearer: token
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const page = await response.json();
  assert.equal(page.audited, true);
  assert.equal(page.locked, false);
  assert.deepEqual(
    page.findings.map((finding) => finding.id),
    ["f-title", "f-alt"],
    "worst first, fixed and other pages left out"
  );
  assert.deepEqual(page.findings[0].assignee, { email: "sam@example.com", name: "Sam Lee" });
  assert.deepEqual(page.assignee, { email: "sam@example.com", name: "Sam Lee", problems: 1 });
  assert.equal(page.clicks.status, "off");
  assert.equal(page.fixes.length, 1);
  assert.equal(page.fixes[0].label, "Title");
  assert.equal(page.report.url, `${ORIGIN}/beta/reports/${REPORT}`);

  const other = await (
    await call(w.env, `/api/extension/page?url=${encodeURIComponent("https://not-mine.example/")}`, { bearer: token })
  ).json();
  assert.equal(other.audited, false);
  assert.match(other.auditUrl, /\/beta\?url=/);

  const approved = await call(w.env, "/api/extension/fixes/draft-1", {
    method: "POST",
    bearer: token,
    body: { status: "approved" }
  });
  assert.equal(approved.status, 200);
  assert.equal(w.db.rows("SELECT status FROM ai_fix_drafts WHERE id = 'draft-1'")[0].status, "approved");
  const missing = await call(w.env, "/api/extension/fixes/nope", {
    method: "POST",
    bearer: token,
    body: { status: "approved" }
  });
  assert.equal(missing.status, 404);
});

test("re-check audits just this page and marks what's gone as fixed", async () => {
  const w = world();
  const token = await connectExtension(w);
  const audited = [];
  const runAudit = async (url, env, options) => {
    audited.push({ url, maxPages: options.maxPages });
    return {
      findings: [
        { title: "Images without alt text", severity: "warning" },
        { title: "No H1", severity: "critical" }
      ]
    };
  };
  const request = new Request(`${ORIGIN}/api/extension/recheck`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ url: `${SITE}/shoes` })
  });
  const response = await recheckExtensionPage(request, w.env, ctx, { runAudit });
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.deepEqual(audited, [{ url: `${SITE}/shoes`, maxPages: 1 }]);
  assert.deepEqual(
    result.fixed.map((finding) => finding.id),
    ["f-title"]
  );
  assert.deepEqual(
    result.stillOpen.map((finding) => finding.id),
    ["f-alt"]
  );
  assert.deepEqual(
    result.found.map((finding) => finding.title),
    ["No H1"]
  );
  assert.equal(w.db.rows("SELECT status FROM issue_collaboration WHERE issue_id = 'f-title'")[0].status, "fixed");
});

test("page matching ignores www, query, hash and trailing slashes", () => {
  assert.equal(pageKey("https://www.Acme.example/a/?q=1#x"), "acme.example/a");
  assert.equal(pageKey("https://acme.example"), "acme.example/");
  assert.equal(pageKey("chrome://settings"), "");
  assert.deepEqual(compareRecheck([{ title: "A" }], [{ title: "A" }]).fixed, []);
  assert.equal(clicksLine({ status: "ready", clicks: 1234 }), "1.2K clicks in 28 days");
  assert.throws(() => codeFromRedirect(`${REDIRECT}?code=abc&state=other`, "st"), /didn't match/);
});

test("the help article shows Add to Chrome only once the store listing is set", async () => {
  const page = (env) =>
    app.fetch(new Request("https://seofixkit.com/docs/chrome-extension"), env, {
      waitUntil() {},
      passThroughOnException() {}
    });
  const hidden = await (await page({})).text();
  assert.doesNotMatch(hidden, /Add to Chrome/);
  assert.match(hidden, /Connect your account/);
  const listing = "https://chromewebstore.google.com/detail/seo-fix-kit/abc";
  const shown = await (await page({ CHROME_EXTENSION_URL: listing })).text();
  assert.ok(shown.includes(`href="${listing}" rel="noopener">Add to Chrome</a>`));
  const markdown = await (
    await app.fetch(
      new Request("https://seofixkit.com/docs/chrome-extension.md"),
      { CHROME_EXTENSION_URL: listing },
      {}
    )
  ).text();
  assert.match(markdown, /\[Add to Chrome\]\(https:\/\/chromewebstore/);
  const bogus = await (await page({ CHROME_EXTENSION_URL: "https://evil.example/x" })).text();
  assert.doesNotMatch(bogus, /Add to Chrome/);
});

test("one person gets one name in the popup, in the case the account gave it", () => {
  const dana = { email: "dana@acme.example", name: "Dana" };
  const bare = { email: "dana@acme.example", name: "" };
  const shouty = { email: "DANA@acme.example" };
  const other = { email: "sam.lee@acme.example" };
  const nameOf = assigneeNamer([null, bare, dana, shouty, other]);
  assert.equal(assigneeLine(bare, nameOf), "Assigned to Dana");
  assert.equal(assigneeLine(shouty, nameOf), "Assigned to Dana");
  assert.equal(assigneeLine(dana, nameOf), "Assigned to Dana");
  assert.equal(assigneeLine(other, nameOf), "Assigned to sam.lee", "an email with no name keeps its own case");
  assert.equal(assigneeLine({ name: "dana" }, assigneeNamer([{ name: "Dana" }])), "Assigned to Dana");
  assert.equal(assigneeLine(null, nameOf), "Nobody assigned");
  assert.equal(assigneeLine({ email: "kim@acme.example" }), "Assigned to kim");
});
