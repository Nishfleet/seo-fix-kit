import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { withScoreGains } from "../shared/audit-engine.js";
import {} from "../shared/github-fix-pr.js";
import {} from "../worker/lib/github-app.js";
import { STATE_COOKIE } from "../worker/routes/github.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "acme-report-0001";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PKCS1_PEM = privateKey.export({ type: "pkcs1", format: "pem" });
const GITHUB_ENV = {
  GITHUB_APP_SLUG: "seo-fix-kit-test",
  GITHUB_APP_CLIENT_ID: "Iv23testclient",
  GITHUB_APP_CLIENT_SECRET: "test-client-secret",
  GITHUB_APP_PRIVATE_KEY: PKCS1_PEM
};

function fixture({ missing = true } = {}) {
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  report.repairPlan = withScoreGains(report.repairPlan, report.findings);
  if (missing) {
    report.findings.push(
      { title: "Robots.txt not found", severity: "warning", pageUrl: report.url },
      { title: "Sitemap not found", severity: "warning", pageUrl: report.url }
    );
    report.llmsTxt = { ok: false, status: 404 };
  }
  return report;
}

function verifyJwt(jwt) {
  const [header, payload, signature] = jwt.split(".");
  const ok = verify("RSA-SHA256", Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, "base64url"));
  return {
    ok,
    header: JSON.parse(Buffer.from(header, "base64url")),
    payload: JSON.parse(Buffer.from(payload, "base64url"))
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

function seedReport(db, report) {
  db.insert("audit_reports", {
    id: REPORT_ID,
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
}

function markPaid(db) {
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT_ID,
    owner_email: OWNER,
    target_url: "https://acme-widgets.example/",
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });
}

function fakeGitHub({ failPullWith = 0, site = null } = {}) {
  const calls = [];
  const repos = [
    { id: 101, full_name: "acme/site", archived: false, permissions: { push: true } },
    { id: 102, full_name: "acme/read-only", archived: false, permissions: { push: false, pull: true } },
    { id: 103, full_name: "acme/old", archived: true, permissions: { push: true } }
  ];
  const reply = (body, status = 200) =>
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" }
    });
  const handler = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const auth = new Headers(init.headers).get("authorization") || "";
    calls.push({ method, path: url.pathname, search: url.search, body, auth });
    const route = `${method} ${url.host}${url.pathname}`;
    if (route === "POST github.com/login/oauth/access_token") {
      return body.code === "good-code"
        ? reply({ access_token: "user-token" })
        : reply({ error: "bad_verification_code" });
    }
    if (route === "GET api.github.com/user/installations") {
      return reply({ installations: [{ id: 7, account: { login: "acme" } }] });
    }
    if (route === "GET api.github.com/user/installations/7/repositories") return reply({ repositories: repos });
    if (route === "DELETE api.github.com/applications/Iv23testclient/token") return reply(null, 204);
    if (route === "POST api.github.com/app/installations/7/access_tokens") return reply({ token: "repo-token" }, 201);
    if (route === "GET api.github.com/repositories/101") {
      if (failPullWith === 404) return reply({ message: "Not Found" }, 404);
      return reply({ id: 101, full_name: "acme/site", default_branch: "main", archived: false });
    }
    if (route === "GET api.github.com/repos/acme/site/git/ref/heads/main")
      return reply({ object: { sha: "base-sha" } });
    if (route === "GET api.github.com/repos/acme/site/git/commits/base-sha")
      return reply({ tree: { sha: "base-tree" } });
    if (site && route === "GET api.github.com/repos/acme/site/git/trees/base-tree") {
      return reply({
        truncated: false,
        tree: Object.keys(site).map((path) => ({ path, type: "blob", mode: "100644" }))
      });
    }
    const contents = /^GET api\.github\.com\/repos\/acme\/site\/contents\/(.+)$/.exec(route);
    if (site && contents) {
      const path = decodeURIComponent(contents[1]);
      if (!(path in site)) return reply({ message: "Not Found" }, 404);
      const bytes = Buffer.from(site[path]);
      return reply({ type: "file", encoding: "base64", size: bytes.length, content: bytes.toString("base64") });
    }
    if (route === "GET api.github.com/repos/acme/site/git/trees/base-tree") {
      return reply({
        truncated: false,
        tree: [
          { path: "public", type: "tree" },
          { path: "public/robots.txt", type: "blob" },
          { path: "package.json", type: "blob" },
          { path: "src/App.jsx", type: "blob" }
        ]
      });
    }
    if (route === "GET api.github.com/repos/acme/site/contents/package.json") {
      return reply({ content: Buffer.from(JSON.stringify({ dependencies: { vite: "7" } })).toString("base64") });
    }
    if (route === "POST api.github.com/repos/acme/site/git/trees") return reply({ sha: "new-tree" }, 201);
    if (route === "POST api.github.com/repos/acme/site/git/commits") return reply({ sha: "new-commit" }, 201);
    if (route === "POST api.github.com/repos/acme/site/git/refs") return reply({ ref: body.ref }, 201);
    if (route === "POST api.github.com/repos/acme/site/pulls") {
      return reply({ number: 42, html_url: "https://github.com/acme/site/pull/42" }, 201);
    }
    return reply({ message: `unexpected ${route}` }, 500);
  };
  return { calls, handler };
}

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

function call(db, path, { session, method = "GET", body, cookie = "", env = GITHUB_ENV } = {}) {
  const cookies = [session ? `sfk_beta_session=${session}` : "", cookie].filter(Boolean).join("; ");
  return app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { ...(cookies ? { cookie: cookies } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }),
    { WAITLIST_DB: db, ...env },
    ctx
  );
}

async function connect(db, session, { code = "good-code", reportId = REPORT_ID, extra = "" } = {}) {
  const started = await call(db, "/api/github/connect", { session, method: "POST", body: { reportId } });
  assert.equal(started.status, 200);
  const { url } = await started.json();
  const state = new URL(url).searchParams.get("state");
  const setCookie = started.headers.get("set-cookie");
  assert.match(
    setCookie,
    new RegExp(`${STATE_COOKIE}=${state}; Path=/api/github/callback; Max-Age=600; HttpOnly; SameSite=Lax; Secure`)
  );
  const callback = `/api/github/callback?code=${code}&state=${state}&installation_id=999&setup_action=install${extra}`;
  return { state, callback, response: await call(db, callback, { cookie: `${STATE_COOKIE}=${state}` }) };
}

test("a fix pull request needs the report's Fix Pack, a pushable repo, and puts only the fixes on a new branch", async () => {
  const db = createTestD1();
  const report = fixture();
  seedReport(db, report);
  const session = signIn(db);
  const github = fakeGitHub();
  await withFetch(github.handler, async () => {
    await connect(db, session);
    const open = (repoId) =>
      call(db, `/api/reports/${REPORT_ID}/github-pr`, { session, method: "POST", body: { repoId } });

    const locked = await open(101);
    assert.equal(locked.status, 402);
    assert.equal((await locked.json()).code, "FIX_KIT_LOCKED");

    markPaid(db);
    assert.equal((await open(102)).status, 403, "read-only repo was never granted");
    assert.equal((await open("x")).status, 400);

    const created = await open(101);
    assert.equal(created.status, 200);
    const { pullRequest } = await created.json();
    assert.equal(pullRequest.url, "https://github.com/acme/site/pull/42");
    assert.deepEqual(pullRequest.live.sort(), ["public/llms.txt", "public/sitemap.xml"]);
    assert.deepEqual(pullRequest.keptInKit, [
      { name: "robots.txt", reason: "the repository already has or generates one" }
    ]);
  });

  const tokenRequest = github.calls.find((entry) => entry.path === "/app/installations/7/access_tokens");
  assert.deepEqual(tokenRequest.body, {
    repository_ids: [101],
    permissions: { contents: "write", pull_requests: "write" }
  });
  assert.ok(verifyJwt(tokenRequest.auth.replace("Bearer ", "")).ok);

  const tree = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/trees"));
  assert.equal(tree.body.base_tree, "base-tree");
  assert.deepEqual(
    tree.body.tree.map((entry) => entry.path).sort(),
    ["public/llms.txt", "public/sitemap.xml"],
    "only the real fixes are committed, no seo-fix-kit/ folder"
  );
  for (const entry of tree.body.tree) assert.equal(entry.mode, "100644");
  const commit = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/commits"));
  assert.deepEqual(commit.body.parents, ["base-sha"]);
  const ref = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/refs"));
  assert.match(ref.body.ref, /^refs\/heads\/seo-fix-kit\/acme-widgets-example-acmerepo-\d{8}-\d{6}$/);
  const pull = github.calls.find((entry) => entry.path.endsWith("/pulls"));
  assert.equal(pull.body.base, "main");
  assert.equal(pull.body.head, ref.body.ref.replace("refs/heads/", ""));
  assert.match(pull.body.body, /Goes live when you merge/);
  assert.match(
    pull.body.body,
    /More in the Fix Kit \(\[download it from the report\]\(https:\/\/[^)]+\/beta\/reports\//
  );
  assert.match(pull.body.body, /`robots\.txt` in the Fix Kit download was not placed at the site root/);
  assert.doesNotMatch(pull.body.body, /`seo-fix-kit\//);
  assert.ok(!github.calls.some((entry) => entry.method !== "GET" && /heads\/main/.test(entry.path)));

  const saved = db.rows("SELECT repo_full_name, pr_number, pr_url FROM github_fix_pull_requests");
  assert.deepEqual(saved, [
    { repo_full_name: "acme/site", pr_number: 42, pr_url: "https://github.com/acme/site/pull/42" }
  ]);
  const list = await call(db, `/api/reports/${REPORT_ID}/github-pr`, { session });
  assert.equal((await list.json()).pullRequests[0].number, 42);
});

test("another account can't open a pull request on someone else's connected repo", async () => {
  const db = createTestD1();
  seedReport(db, fixture());
  markPaid(db);
  const owner = signIn(db);
  const github = fakeGitHub();
  await withFetch(github.handler, () => connect(db, owner));
  const stranger = signIn(db, "stranger@example.com");
  const response = await withFetch(github.handler, () =>
    call(db, `/api/reports/${REPORT_ID}/github-pr`, { session: stranger, method: "POST", body: { repoId: 101 } })
  );
  assert.equal(response.status, 404, "the report itself is not theirs");
  assert.ok(!github.calls.some((entry) => entry.path.includes("access_tokens")));
});
