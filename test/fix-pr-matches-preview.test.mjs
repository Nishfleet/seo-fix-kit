import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { withScoreGains } from "../shared/audit-engine.js";
import { planFixPullRequest } from "../shared/github-fix-pr.js";
import { readTextFiles } from "../worker/lib/github-app.js";
import { gitlabClient, openGitLabMergeRequest, readGitLabFiles, readGitLabRepo } from "../worker/lib/gitlab.js";
import { sealJson } from "../worker/lib/secret-box.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const BOM = "\uFEFF";
const reply = (body, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

let seed = 1812;
const random = (limit) => {
  seed = (seed * 48271) % 2147483647;
  return seed % limit;
};
const PIECES = ['"', "'", "&", "&amp;", "é", "漢字", "עברית", "🙂", "$&", "$1", "\\"];
const words = (count) =>
  Array.from({ length: count }, () => (random(2) ? PIECES[random(PIECES.length)] : `w${random(100)}`)).join(" ");

test("a template edit keeps the byte order mark, line endings and every other byte, for seeded files", () => {
  const report = { url: "https://acme-widgets.example/", findings: [] };
  for (let round = 0; round < 40; round += 1) {
    const newline = random(2) ? "\r\n" : "\n";
    const mark = random(2) ? BOM : "";
    const rest = ["</head>", "<body>", `<p>${words(8)}\t </p>`, "</body>", "</html>"];
    const original = `${mark}${["<!doctype html>", "<html>", "<head>", "  <title>Old</title>", ...rest].join(newline)}`;
    const title = `New ${words(4)}`.replace(/\s+/g, " ").trim();
    const description = `About ${words(6)}`.replace(/\s+/g, " ").trim();
    const plan = planFixPullRequest(report, {
      paths: ["index.html"],
      modes: new Map([["index.html", "100755"]]),
      templates: new Map([["index.html", original]]),
      ops: [
        { pageUrl: report.url, key: "title", value: title },
        { pageUrl: report.url, key: "description", value: description }
      ]
    });
    const [file] = plan.files;
    assert.equal(file.mode, "100755");
    assert.equal(file.content.startsWith(BOM), Boolean(mark));
    assert.equal(file.content.lastIndexOf(BOM), mark ? 0 : -1);
    if (newline === "\r\n") assert.doesNotMatch(file.content, /(^|[^\r])\n/);
    else assert.ok(!file.content.includes("\r"));
    const added = file.content.split(newline).filter((line) => !/<meta name="description"|<title>/.test(line));
    assert.deepEqual(
      added,
      original.split(newline).filter((line) => !line.includes("<title>"))
    );
    assert.deepEqual(
      plan.edited[0].changes.map((change) => change.after),
      [title, description],
      "the pull request lists the values it commits"
    );
  }
});

test("an edit that adds a block above the file's first line keeps the byte order mark first", () => {
  const plan = planFixPullRequest(
    { url: "https://acme-widgets.example/", findings: [] },
    {
      paths: ["package.json", "src/app.html", "src/routes/+page.svelte"],
      packageJson: { devDependencies: { "@sveltejs/kit": "2" } },
      templates: { "src/routes/+page.svelte": `${BOM}<h1>Zoë</h1>\r\n` },
      ops: [{ pageUrl: "https://acme-widgets.example/", key: "title", value: "New" }]
    }
  );
  const [file] = plan.files;
  assert.ok(file.content.startsWith(`${BOM}<svelte:head>`), JSON.stringify(plan));
  assert.equal(file.content.lastIndexOf(BOM), 0);
  assert.ok(file.content.endsWith("<h1>Zoë</h1>\r\n"));
});

const BYTES = {
  "bom.html": Buffer.from(`${BOM}<p>Zoë</p>\r\n`, "utf8"),
  "latin1.html": Buffer.from("<p>Zo\xeb</p>", "latin1")
};

test("GitHub and GitLab read a file's text with its byte order mark, and leave another encoding alone", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const name = new URL(String(url)).pathname.split("/").at(-1);
    return reply({ type: "file", encoding: "base64", size: 20, content: BYTES[name].toString("base64") });
  });
  const github = await readTextFiles(
    "t",
    { fullName: "acme/site", baseSha: "s", modes: new Map() },
    Object.keys(BYTES),
    1000
  );
  const client = gitlabClient({ project: "acme/site", token: "t" }, async (url) => {
    const name = decodeURIComponent(new URL(url).pathname.split("/").at(-2));
    return new Response(BYTES[name]);
  });
  const gitlab = await readGitLabFiles(client, { base: "main" }, Object.keys(BYTES), 1000);
  for (const files of [github, gitlab]) assert.deepEqual([...files], [["bom.html", `${BOM}<p>Zoë</p>\r\n`]]);
});

function fakeGitLab({ fail = "", files = { "package.json": `${BOM}{"name":"site"}` } } = {}) {
  const state = { branches: { main: "sha-1" }, requests: [], commits: [], calls: [] };
  const handler = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || "GET";
    const path = url.pathname.replace("/api/v4/projects/acme%2Fsite", "");
    const body = init.body ? JSON.parse(String(init.body)) : null;
    state.calls.push(`${method} ${path}${url.search}`);
    if (path === "") return reply({ default_branch: "main", path_with_namespace: "acme/site" });
    if (path === "/repository/branches/main") return reply({ commit: { id: state.branches.main } });
    if (path === "/repository/tree") return reply(Object.keys(files).map((name) => ({ type: "blob", path: name })));
    if (path.startsWith("/repository/files/")) return new Response(files[decodeURIComponent(path.split("/")[3])] ?? "");
    if (path === "/repository/commits") {
      if (fail === "commit") return reply({ message: "boom" }, 500);
      state.commits.push(body);
      state.branches[body.branch] = "sha-2";
      return reply({ id: "sha-2" }, 201);
    }
    if (path === "/merge_requests" && method === "POST") {
      if (fail === "merge request") return reply({ message: "boom" }, 500);
      state.requests.push({ iid: 5, web_url: "https://gitlab.com/acme/site/-/merge_requests/5" });
      if (fail === "lost answer") return reply({ message: "boom" }, 502);
      return reply(state.requests[0], 201);
    }
    if (path === "/merge_requests") return reply(state.requests);
    if (method === "DELETE") {
      delete state.branches[decodeURIComponent(path.split("/").at(-1))];
      return reply(null, 204);
    }
    return reply({ message: "404 Not Found" }, 404);
  };
  return { state, handler };
}

const PLAN = { commitMessage: "m", title: "t", body: "b", files: [{ path: "public/llms.txt", content: "x\r\n" }] };

test("GitLab reads and commits from one commit, so a later push is not overwritten", async () => {
  const { state, handler } = fakeGitLab();
  const client = gitlabClient({ project: "acme/site", token: "t" }, handler);
  const repo = await readGitLabRepo(client);
  assert.deepEqual(repo.packageJson, { name: "site" });
  state.branches.main = "sha-newer";
  await readGitLabFiles(client, repo, ["package.json"], 1000);
  await openGitLabMergeRequest(client, repo, PLAN, "seo-fix-kit/a");
  assert.ok(state.calls.filter((call) => call.includes("ref=")).every((call) => call.includes("ref=sha-1")));
  assert.equal(state.commits[0].start_sha, "sha-1");
  assert.equal(state.commits[0].start_branch, undefined);
});

for (const fail of ["commit", "merge request"]) {
  test(`a failed GitLab ${fail} leaves only the default branch, and a retry works`, async () => {
    const broken = fakeGitLab({ fail });
    const client = gitlabClient({ project: "acme/site", token: "t" }, broken.handler);
    const repo = await readGitLabRepo(client);
    await assert.rejects(openGitLabMergeRequest(client, repo, PLAN, "seo-fix-kit/a"), /boom/);
    assert.deepEqual(broken.state.branches, { main: "sha-1" });
    const working = fakeGitLab();
    const retry = gitlabClient({ project: "acme/site", token: "t" }, working.handler);
    assert.equal((await openGitLabMergeRequest(retry, repo, PLAN, "seo-fix-kit/b")).iid, 5);
  });
}

test("a merge request GitLab opened but did not answer for is found, not thrown away", async () => {
  const { state, handler } = fakeGitLab({ fail: "lost answer" });
  const client = gitlabClient({ project: "acme/site", token: "t" }, handler);
  const opened = await openGitLabMergeRequest(client, await readGitLabRepo(client), PLAN, "seo-fix-kit/a");
  assert.equal(opened.iid, 5);
  assert.equal(state.branches["seo-fix-kit/a"], "sha-2");
});

test("an opened GitLab merge request is reported even when its history row can't be written", async (t) => {
  const db = createTestD1();
  const owner = "owner@example.com";
  const key = Buffer.alloc(32, 7).toString("base64url");
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: key };
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  report.repairPlan = withScoreGains(report.repairPlan, report.findings);
  report.llmsTxt = { ok: false, status: 404 };
  const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update("session-token").digest("hex"),
    owner_email: owner,
    created_at: iso(0),
    expires_at: iso(1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  db.insert("audit_reports", {
    id: "acme-report-0001",
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: iso(-1),
    updated_at: iso(-1),
    owner_email: owner,
    owner_session_hash: "s",
    target_host: new URL(report.url).hostname,
    expires_at: iso(29)
  });
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: "acme-report-0001",
    owner_email: owner,
    target_url: report.url,
    target_host: new URL(report.url).hostname,
    status: "paid",
    paid_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  db.insert("tracker_connections", {
    owner_email: owner,
    provider: "gitlab",
    config_sealed: await sealJson(
      env,
      { site: "gitlab.com", project: "acme/site", token: "t" },
      `tracker:${owner}:gitlab`
    ),
    label: "acme/site",
    created_at: iso(0)
  });
  db.sqlite.exec("DROP TABLE gitlab_merge_requests");
  t.mock.method(console, "error", () => {});
  const { handler } = fakeGitLab({ files: { "public/index.html": "" } });
  t.mock.method(globalThis, "fetch", handler);
  const response = await app.fetch(
    new Request("https://seofixkit.com/api/reports/acme-report-0001/gitlab-mr", {
      method: "POST",
      headers: { cookie: "sfk_beta_session=session-token", "content-type": "application/json" },
      body: "{}"
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  const payload = await response.json();
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.mergeRequest.iid, 5);
});
