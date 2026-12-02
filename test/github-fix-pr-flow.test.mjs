import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { withScoreGains } from "../shared/audit-engine.js";
import { buildFixKitFiles } from "../shared/fix-kit-files.js";
import { detectWebRoot, fixBranchName, KIT_FOLDER, planFixPullRequest } from "../shared/github-fix-pr.js";
import { readHeadFields } from "../shared/fix-apply/ops.js";
import { appJwt, pemToPkcs8 } from "../worker/lib/github-app.js";
import { PULL_REQUESTS_PER_DAY, STATE_COOKIE } from "../worker/routes/github.js";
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
const PKCS8_PEM = privateKey.export({ type: "pkcs8", format: "pem" });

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

test("the app JWT verifies against the app's public key, from PKCS#1, PKCS#8 and \\n-escaped keys", async () => {
  for (const key of [PKCS1_PEM, PKCS8_PEM, PKCS1_PEM.replace(/\n/g, "\\n")]) {
    const jwt = await appJwt({ ...GITHUB_ENV, GITHUB_APP_PRIVATE_KEY: key }, 1_800_000_000);
    const { ok, header, payload } = verifyJwt(jwt);
    assert.equal(ok, true);
    assert.deepEqual(header, { alg: "RS256", typ: "JWT" });
    assert.equal(payload.iss, GITHUB_ENV.GITHUB_APP_CLIENT_ID);
    assert.ok(payload.exp - payload.iat <= 600);
    assert.ok(payload.iat < 1_800_000_000 && payload.exp > 1_800_000_000);
  }
});

test("PKCS#1 wrapping matches what OpenSSL produces for PKCS#8", () => {
  assert.deepEqual(Buffer.from(pemToPkcs8(PKCS1_PEM)), privateKey.export({ type: "pkcs8", format: "der" }));
  assert.throws(() => pemToPkcs8("not a key"), /not a PEM private key/);
});

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const CANDIDATE_PATHS = [
  "index.html",
  "_config.yml",
  "README.md",
  "package.json",
  "public/favicon.ico",
  "public/robots.txt",
  "public/sitemap.xml",
  "static/llms.txt",
  "static/logo.png",
  "docs/robots.txt",
  "app/robots.ts",
  "src/app/sitemap.ts",
  "src/routes/llms.txt/+server.js",
  "src/pages/index.astro",
  "node_modules/x/robots.txt",
  "seo-fix-kit/FIXES.md",
  "robots.txt",
  "sitemap.xml",
  "llms.txt"
];
const PACKAGES = ["next-sitemap", "@astrojs/sitemap", "react", "vitepress-plugin-llms", "gatsby-plugin-robots-txt"];

test("property: a plan never changes an existing file outside its own folder, and adds each site file at most once", () => {
  const random = rng(20261201);
  const reports = [fixture({ missing: true }), fixture({ missing: false })];
  for (let run = 0; run < 500; run += 1) {
    const paths = CANDIDATE_PATHS.filter(() => random() < 0.3);
    const packages = PACKAGES.filter(() => random() < 0.25);
    const truncated = random() < 0.1;
    const report = reports[run % 2];
    const plan = planFixPullRequest(report, {
      paths,
      truncated,
      packageJson: { dependencies: Object.fromEntries(packages.map((name) => [name, "1.0.0"])) }
    });
    const existing = new Set(paths);
    const written = plan.files.map((file) => file.path);
    assert.equal(new Set(written).size, written.length, "no path is written twice");
    for (const path of written) {
      assert.ok(path.startsWith(`${KIT_FOLDER}/`) || !existing.has(path), `would overwrite ${path} in ${paths}`);
    }
    assert.deepEqual(
      plan.live,
      written.filter((path) => !path.startsWith(`${KIT_FOLDER}/`)),
      "every file outside the kit folder is announced as going live"
    );
    for (const live of plan.live) {
      const name = live.split("/").pop();
      assert.ok(!paths.some((path) => !path.includes("node_modules/") && path.split("/").pop() === name));
      assert.equal(truncated, false);
      assert.equal(live.split("/").length <= 2, true);
    }
    for (const file of buildFixKitFiles(report)) assert.ok(written.includes(`${KIT_FOLDER}/${file.path}`));
    if (report === reports[1]) assert.deepEqual(plan.live, [], "nothing goes live for a site that has these files");
  }
});

test("site files land in the folder the site serves, and are kept back when the repo generates its own", () => {
  const report = fixture();
  assert.equal(detectWebRoot(new Set(["public/a.png", "static/b.png"])), "public");
  assert.equal(detectWebRoot(new Set(["static/b.png"])), "static");
  assert.equal(detectWebRoot(new Set(["index.html"])), "");
  assert.equal(detectWebRoot(new Set(["src/main.go"])), null);

  const vite = planFixPullRequest(report, { paths: ["public/favicon.ico", "package.json"] });
  assert.deepEqual(vite.live.sort(), ["public/llms.txt", "public/robots.txt", "public/sitemap.xml"]);

  const next = planFixPullRequest(report, {
    paths: ["public/favicon.ico", "app/robots.ts"],
    packageJson: { dependencies: { "next-sitemap": "4" } }
  });
  assert.deepEqual(next.live, ["public/llms.txt"]);
  assert.deepEqual(next.keptInKit.map((kept) => kept.name).sort(), ["robots.txt", "sitemap.xml"]);
  assert.match(
    next.body,
    /seo-fix-kit\/robots\.txt` was not placed at the site root because the repository already has or generates one/
  );

  const unknown = planFixPullRequest(report, { paths: ["main.go"] });
  assert.deepEqual(unknown.live, []);
});

test("the pull request text can't ping GitHub users or carry markup from a crawled page", () => {
  const report = fixture();
  report.url = "https://acme-widgets.example/@octocat<SCRIPT>";
  report.repairPlan[0].title = "Missing H1 @everyone <img src=x>";
  const plan = planFixPullRequest(report, { paths: [] });
  assert.doesNotMatch(plan.body, new RegExp("(^|[^\\u200b])@(octocat|everyone)"));
  assert.equal(plan.body.includes("<"), false, "no angle bracket from crawled text survives, so no tag of any case");
});

test("branch names are valid git refs and differ per report and minute", () => {
  const now = new Date("2026-12-01T06:52:19Z");
  const branch = fixBranchName({ url: "https://Acme.example/x" }, "ab-12/../cd", now);
  assert.equal(branch, "seo-fix-kit/acme-example-ab12cd-20261201-065219");
  assert.doesNotMatch(branch, /\.\.|\/\/|[~^:?*[\\\s]|\.lock$|\/$/);
  assert.notEqual(branch, fixBranchName({ url: "https://Acme.example/x" }, "other", now));
});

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

test("without the GitHub App secrets the feature reports itself off and opens nothing", async () => {
  const db = createTestD1();
  seedReport(db, fixture());
  markPaid(db);
  const session = signIn(db);
  const status = await call(db, "/api/github", { session, env: {} });
  assert.deepEqual(await status.json(), { ok: true, configured: false, repos: [] });
  const pr = await call(db, `/api/reports/${REPORT_ID}/github-pr`, {
    session,
    method: "POST",
    body: { repoId: 101 },
    env: {}
  });
  assert.equal(pr.status, 503);
  assert.equal((await pr.json()).code, "GITHUB_NOT_CONFIGURED");
});

test("connecting saves only the repos this GitHub user can push to, and forgets the user token", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const github = fakeGitHub();
  await withFetch(github.handler, async () => {
    const { response } = await connect(db, session);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), `${ORIGIN}/beta/reports/${REPORT_ID}?github=connected`);
    assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
  });
  assert.deepEqual(db.rows("SELECT owner_email, repo_id, repo_full_name, installation_id FROM github_repo_grants"), [
    { owner_email: OWNER, repo_id: 101, repo_full_name: "acme/site", installation_id: 7 }
  ]);
  assert.ok(!github.calls.some((entry) => entry.path.includes("999")));
  const revoke = github.calls.find((entry) => entry.method === "DELETE");
  assert.deepEqual(revoke.body, { access_token: "user-token" });
  assert.equal(revoke.auth, `Basic ${Buffer.from("Iv23testclient:test-client-secret").toString("base64")}`);
  assert.equal(JSON.stringify(db.rows("SELECT * FROM github_repo_grants")).includes("token"), false);

  const status = await call(db, "/api/github", { session });
  assert.deepEqual((await status.json()).repos, [{ id: 101, fullName: "acme/site", account: "acme" }]);
});

test("the install redirect is refused without this browser's state cookie, after use, or after ten minutes", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const github = fakeGitHub();
  await withFetch(github.handler, async () => {
    const started = await call(db, "/api/github/connect", { session, method: "POST", body: { reportId: REPORT_ID } });
    const state = new URL((await started.json()).url).searchParams.get("state");
    const path = `/api/github/callback?code=good-code&state=${state}`;

    const noCookie = await call(db, path);
    assert.match(noCookie.headers.get("location"), /github=expired/);
    const wrongCookie = await call(db, path, { cookie: `${STATE_COOKIE}=${"0".repeat(64)}` });
    assert.match(wrongCookie.headers.get("location"), /github=expired/);

    const first = await call(db, path, { cookie: `${STATE_COOKIE}=${state}` });
    assert.match(first.headers.get("location"), /github=connected/);
    const replay = await call(db, path, { cookie: `${STATE_COOKIE}=${state}` });
    assert.match(replay.headers.get("location"), /github=expired/);

    const late = await call(db, "/api/github/connect", { session, method: "POST", body: {} });
    const lateState = new URL((await late.json()).url).searchParams.get("state");
    await db.prepare("UPDATE github_connect_states SET expires_at = ?").bind(iso(1)).run();
    const expired = await call(db, `/api/github/callback?code=good-code&state=${lateState}`, {
      cookie: `${STATE_COOKIE}=${lateState}`
    });
    assert.match(expired.headers.get("location"), /\/beta\/reports\?github=expired/);
  });
  assert.equal(github.calls.filter((entry) => entry.path === "/login/oauth/access_token").length, 1);
});

test("a cancelled sign-in or a bad code connects nothing", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const github = fakeGitHub();
  await withFetch(github.handler, async () => {
    const cancelled = await connect(db, session, { code: "" });
    assert.match(cancelled.response.headers.get("location"), /github=cancelled/);
    const bad = await connect(db, session, { code: "forged" });
    assert.match(bad.response.headers.get("location"), /github=failed/);
  });
  assert.deepEqual(db.rows("SELECT * FROM github_repo_grants"), []);
});

test("a fix pull request needs the report's Fix Pack, a pushable repo, and puts the Fix Kit on a new branch", async () => {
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
  for (const entry of tree.body.tree) {
    assert.ok(entry.path.startsWith("seo-fix-kit/") || ["public/llms.txt", "public/sitemap.xml"].includes(entry.path));
    assert.equal(entry.mode, "100644");
  }
  const commit = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/commits"));
  assert.deepEqual(commit.body.parents, ["base-sha"]);
  const ref = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/refs"));
  assert.match(ref.body.ref, /^refs\/heads\/seo-fix-kit\/acme-widgets-example-acmerepo-\d{8}-\d{6}$/);
  const pull = github.calls.find((entry) => entry.path.endsWith("/pulls"));
  assert.equal(pull.body.base, "main");
  assert.equal(pull.body.head, ref.body.ref.replace("refs/heads/", ""));
  assert.match(pull.body.body, /Goes live when you merge/);
  assert.ok(!github.calls.some((entry) => entry.method !== "GET" && /heads\/main/.test(entry.path)));

  const saved = db.rows("SELECT repo_full_name, pr_number, pr_url FROM github_fix_pull_requests");
  assert.deepEqual(saved, [
    { repo_full_name: "acme/site", pr_number: 42, pr_url: "https://github.com/acme/site/pull/42" }
  ]);
  const list = await call(db, `/api/reports/${REPORT_ID}/github-pr`, { session });
  assert.equal((await list.json()).pullRequests[0].number, 42);
});

const STATIC_PAGE = (title, description) => `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <title>${title}</title>
    <meta name="description" content="${description}">
  </head>
  <body><h1>${title}</h1></body>
</html>
`;

test("a fix pull request edits the site's own page templates and lists what it couldn't edit", async () => {
  const db = createTestD1();
  const report = fixture({ missing: false });
  seedReport(db, report);
  markPaid(db);
  const session = signIn(db);
  const site = {
    "index.html": STATIC_PAGE("Acme Widgets", "Widgets."),
    "about/index.html": STATIC_PAGE("About {{ site.name }}", "Old about"),
    "logo.png": "binary"
  };
  const github = fakeGitHub({ site });
  let pullRequest;
  await withFetch(github.handler, async () => {
    await connect(db, session);
    const created = await call(db, `/api/reports/${REPORT_ID}/github-pr`, {
      session,
      method: "POST",
      body: { repoId: 101 }
    });
    assert.equal(created.status, 200);
    pullRequest = (await created.json()).pullRequest;
  });
  assert.deepEqual(pullRequest.edited, ["index.html"]);
  assert.equal(pullRequest.leftForYou, 1, "the templated about page is left for a person");

  const reads = github.calls.filter((entry) => entry.path.includes("/contents/")).map((entry) => entry.path);
  assert.deepEqual(reads.sort(), [
    "/repos/acme/site/contents/about/index.html",
    "/repos/acme/site/contents/index.html"
  ]);
  assert.ok(
    github.calls.filter((entry) => entry.path.includes("/contents/")).every((entry) => entry.search === "?ref=base-sha")
  );

  const tree = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/trees"));
  const home = tree.body.tree.find((entry) => entry.path === "index.html");
  assert.equal(home.mode, "100644");
  const fields = readHeadFields(home.content);
  assert.equal(fields.description, "Acme Widgets builds hand-finished widgets that last for years in busy workshops.");
  assert.equal(fields["og:title"], "Acme Widgets | Durable widgets for small workshops");
  assert.equal(fields.title, "Acme Widgets", "fields the audit didn't flag are left alone");
  assert.equal(home.content.split("</head>")[1], site["index.html"].split("</head>")[1]);
  assert.ok(!tree.body.tree.some((entry) => entry.path === "about/index.html"));
  for (const entry of tree.body.tree) {
    assert.ok(entry.path.startsWith("seo-fix-kit/") || entry.path === "index.html", `${entry.path} was written`);
  }

  const pull = github.calls.find((entry) => entry.path.endsWith("/pulls"));
  assert.match(
    pull.body.body,
    /- `index\.html`: sets the meta description, social share title, social share description for `https:\/\/acme-widgets\.example\/`\./
  );
  assert.match(pull.body.body, / {2}- meta description: `Widgets\.` → `Acme Widgets builds/);
  assert.match(
    pull.body.body,
    /### Left for you[\s\S]*meta description on `https:\/\/acme-widgets\.example\/about`: The head uses template tags/
  );
  const commit = github.calls.find((entry) => entry.method === "POST" && entry.path.endsWith("/git/commits"));
  assert.match(commit.body.message, /Edits 1 page template: index\.html\./);
  assert.deepEqual(
    JSON.parse(db.rows("SELECT files_json FROM github_fix_pull_requests")[0].files_json).includes("index.html"),
    true
  );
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

test("when GitHub no longer lets the app reach the repo, the grant is dropped and the owner is asked to reconnect", async () => {
  const db = createTestD1();
  seedReport(db, fixture());
  markPaid(db);
  const session = signIn(db);
  const github = fakeGitHub({ failPullWith: 404 });
  await withFetch(github.handler, async () => {
    await connect(db, session);
    const response = await call(db, `/api/reports/${REPORT_ID}/github-pr`, {
      session,
      method: "POST",
      body: { repoId: 101 }
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "GITHUB_RECONNECT");
  });
  assert.deepEqual(db.rows("SELECT * FROM github_repo_grants"), []);
});

test(`fix pull requests are capped at ${PULL_REQUESTS_PER_DAY} a day per owner`, async () => {
  const db = createTestD1();
  seedReport(db, fixture());
  markPaid(db);
  const session = signIn(db);
  const github = fakeGitHub();
  await withFetch(github.handler, async () => {
    await connect(db, session);
    const statuses = [];
    for (let index = 0; index <= PULL_REQUESTS_PER_DAY; index += 1) {
      const response = await call(db, `/api/reports/${REPORT_ID}/github-pr`, {
        session,
        method: "POST",
        body: { repoId: 101 }
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses, [...Array(PULL_REQUESTS_PER_DAY).fill(200), 429]);
  });
});

test("disconnecting forgets every repo", async () => {
  const db = createTestD1();
  const session = signIn(db);
  await withFetch(fakeGitHub().handler, () => connect(db, session));
  assert.equal(db.rows("SELECT * FROM github_repo_grants").length, 1);
  const response = await call(db, "/api/github", { session, method: "DELETE" });
  assert.equal(response.status, 200);
  assert.deepEqual(db.rows("SELECT * FROM github_repo_grants"), []);
});
