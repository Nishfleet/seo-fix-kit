import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  COMMENT_MARKER,
  compare,
  pageUrl,
  previewFromEvent,
  run,
  stripTrailingSlashes
} from "../integrations/github-action/dist/index.js";

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const reply = await handler(req, raw ? JSON.parse(raw) : null);
      res.writeHead(reply.status || 200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body ?? {}));
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

const finding = (severity, title) => ({ severity, title, evidence: "", fix: "Fix it." });
const check = (findings) => ({
  status: 200,
  body: {
    ok: true,
    findings,
    issues: {
      critical: findings.filter((f) => f.severity === "critical").length,
      warnings: findings.filter((f) => f.severity === "warning").length
    },
    teaser: false
  }
});

async function fakeApi(pages) {
  const calls = [];
  const api = await listen((req, body) => {
    calls.push({ auth: req.headers.authorization, url: body?.url });
    const answer = pages[body?.url];
    return typeof answer === "function" ? answer() : answer || { status: 422, body: { error: "Page did not load." } };
  });
  return { ...api, calls };
}

async function fakeGithub() {
  const comments = [];
  const requests = [];
  const gh = await listen((req, body) => {
    requests.push(`${req.method} ${req.url.split("?")[0]}`);
    if (req.method === "GET" && req.url.startsWith("/repos/acme/site/issues/7/comments")) return { body: comments };
    if (req.method === "POST" && req.url === "/repos/acme/site/issues/7/comments") {
      const comment = { id: 100 + comments.length, body: body.body, html_url: `https://gh/c/${100 + comments.length}` };
      comments.push(comment);
      return { status: 201, body: comment };
    }
    const patch = req.url.match(/^\/repos\/acme\/site\/issues\/comments\/(\d+)$/);
    if (req.method === "PATCH" && patch) {
      const comment = comments.find((c) => c.id === Number(patch[1]));
      comment.body = body.body;
      return { body: comment };
    }
    if (req.method === "GET" && req.url === "/repos/acme/site/commits/abc123/pulls")
      return { body: [{ number: 7, state: "open" }] };
    return { status: 404, body: { message: "Not Found" } };
  });
  return { ...gh, comments, requests };
}

async function envFor(api, gh, extra = {}, event = { pull_request: { number: 7 } }) {
  const dir = await mkdtemp(path.join(tmpdir(), "sfk-action-"));
  const eventPath = path.join(dir, "event.json");
  await writeFile(eventPath, JSON.stringify(event));
  return {
    "INPUT_API-KEY": "sfk_live_test",
    "INPUT_API-URL": api.url,
    "INPUT_PREVIEW-URL": "https://pr-7.example.vercel.app",
    "INPUT_PRODUCTION-URL": "https://www.example.com",
    INPUT_PATHS: "/, /pricing",
    "INPUT_GITHUB-TOKEN": "ghs_test",
    "INPUT_REPORT-FILE": path.join(dir, "report.json"),
    GITHUB_API_URL: gh.url,
    GITHUB_REPOSITORY: "acme/site",
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_RUN_ID: "42",
    ...extra
  };
}

const quiet = () => {};

test("a new critical problem on the preview fails the check and posts one comment", async (t) => {
  const api = await fakeApi({
    "https://pr-7.example.vercel.app/": check([finding("critical", "Page has no title"), finding("warning", "Slow")]),
    "https://pr-7.example.vercel.app/pricing": check([]),
    "https://www.example.com/": check([finding("warning", "Slow"), finding("warning", "Old image format")]),
    "https://www.example.com/pricing": check([])
  });
  const gh = await fakeGithub();
  t.after(() => (api.server.close(), gh.server.close()));
  const result = await run({ env: await envFor(api, gh), log: quiet });
  assert.equal(result.failed, true);
  assert.equal(result.newCritical, 1);
  assert.equal(result.fixedCount, 1);
  assert.ok(api.calls.every((call) => call.auth === "Bearer sfk_live_test"));
  assert.equal(gh.comments.length, 1);
  assert.ok(gh.comments[0].body.startsWith(COMMENT_MARKER));
  assert.match(gh.comments[0].body, /Page has no title/);
  assert.match(gh.comments[0].body, /Fixed:\n- \*\*warning\*\*: Old image format/);
  assert.match(gh.comments[0].body, /check\?url=https%3A%2F%2Fpr-7\.example\.vercel\.app%2F/);
  const report = JSON.parse(await readFile(result.reportFile, "utf8"));
  assert.deepEqual(Object.keys(report.pages), ["/", "/pricing"]);
});

test("problems production already has pass, and a noindex preview is not blamed", async (t) => {
  const old = [finding("critical", "Missing meta description"), finding("warning", "Slow")];
  const api = await fakeApi({
    "https://pr-7.example.vercel.app/": check([...old, finding("critical", "Robots meta tag says noindex")]),
    "https://pr-7.example.vercel.app/pricing": check([]),
    "https://www.example.com/": check(old),
    "https://www.example.com/pricing": check([])
  });
  const gh = await fakeGithub();
  t.after(() => (api.server.close(), gh.server.close()));
  const result = await run({ env: await envFor(api, gh), log: quiet });
  assert.equal(result.failed, false);
  assert.equal(result.newCritical, 0);
  assert.match(gh.comments[0].body, /No new SEO problems found/);
});

test("a re-run updates the same comment instead of adding another", async (t) => {
  let previewFindings = [finding("critical", "Page has no title")];
  const api = await fakeApi({
    "https://pr-7.example.vercel.app/": () => check(previewFindings),
    "https://www.example.com/": check([])
  });
  const gh = await fakeGithub();
  t.after(() => (api.server.close(), gh.server.close()));
  const env = await envFor(api, gh, { INPUT_PATHS: "/" });
  assert.equal((await run({ env, log: quiet })).failed, true);
  previewFindings = [];
  const second = await run({ env, log: quiet });
  assert.equal(second.failed, false);
  assert.equal(gh.comments.length, 1);
  assert.match(gh.comments[0].body, /Passed/);
  assert.equal(gh.requests.filter((r) => r.startsWith("PATCH")).length, 1);
});

test("a refused key and a used-up limit stop with a clear message", async (t) => {
  const api = await fakeApi({});
  const gh = await fakeGithub();
  t.after(() => (api.server.close(), gh.server.close()));
  const refused = await listen(() => ({ status: 401, body: { error: "Invalid API key." } }));
  t.after(() => refused.server.close());
  await assert.rejects(run({ env: await envFor(refused, gh), log: quiet }), /refused the API key.*SEOFIXKIT_API_KEY/);
  const limited = await listen(() => ({
    status: 429,
    body: { error: "This API key has reached this hour's page check limit.", resetAt: "2026-12-05T10:00:00Z" }
  }));
  t.after(() => limited.server.close());
  await assert.rejects(run({ env: await envFor(limited, gh), log: quiet }), /limit reached.*Resets at 2026-12-05/);
  await assert.rejects(run({ env: await envFor(api, gh, { "INPUT_API-KEY": "" }), log: quiet }), /api-key is empty/);
  assert.equal(gh.comments.length, 0);
});

test("a busy check is retried, and a preview page that fails to load fails the check", async (t) => {
  let tries = 0;
  const api = await fakeApi({
    "https://pr-7.example.vercel.app/": () =>
      ++tries < 2 ? { status: 503, body: { code: "BROWSER_BUSY", retryAfterSeconds: 1 } } : check([]),
    "https://www.example.com/": check([]),
    "https://www.example.com/pricing": check([])
  });
  const gh = await fakeGithub();
  t.after(() => (api.server.close(), gh.server.close()));
  const result = await run({ env: await envFor(api, gh), log: quiet, sleep: async () => {} });
  assert.equal(tries, 2);
  assert.equal(result.failed, true);
  assert.match(
    gh.comments[0].body,
    /Could not check this page: SEO Fix Kit could not check .*pricing.*Page did not load/
  );
});

test("deployment_status uses the deployment URL, finds the PR and skips failed deploys", async (t) => {
  const api = await fakeApi({
    "https://abc.pages.dev/": check([finding("warning", "Thin content")]),
    "https://www.example.com/": check([])
  });
  const gh = await fakeGithub();
  t.after(() => (api.server.close(), gh.server.close()));
  const event = {
    deployment: { sha: "abc123" },
    deployment_status: { state: "success", environment_url: "https://abc.pages.dev" }
  };
  const env = await envFor(
    api,
    gh,
    { GITHUB_EVENT_NAME: "deployment_status", "INPUT_PREVIEW-URL": "", INPUT_PATHS: "/", "INPUT_FAIL-ON": "critical" },
    event
  );
  const result = await run({ env, log: quiet });
  assert.equal(result.failed, false);
  assert.equal(result.newWarnings, 1);
  assert.equal(gh.comments.length, 1);
  assert.deepEqual(previewFromEvent("deployment_status", { deployment_status: { state: "failure" } }), {
    url: "",
    skip: "Deployment state is failure."
  });
});

test("compare against a saved baseline, and warnings fail when asked", () => {
  const baseline = { "/": { findings: [finding("warning", "Slow")], issues: { critical: 0, warnings: 1 } } };
  const preview = [
    {
      path: "/",
      findings: [finding("warning", "Slow"), finding("warning", "Missing alt text")],
      issues: { critical: 0, warnings: 2 }
    }
  ];
  assert.equal(compare(preview, baseline, "critical").failed, false);
  assert.equal(compare(preview, baseline, "warning").failed, true);
  assert.equal(compare(preview, baseline, "none").failed, false);
  const hidden = [{ path: "/", findings: [], issues: { critical: 2, warnings: 1 } }];
  const result = compare(hidden, baseline, "critical");
  assert.equal(result.newCritical, 2);
  assert.equal(result.failed, true);
  assert.equal(pageUrl("https://pr.netlify.app/x?token=1", "/pricing"), "https://pr.netlify.app/pricing?token=1");
  assert.equal(stripTrailingSlashes("https://seofixkit.com///"), "https://seofixkit.com");
  assert.equal(stripTrailingSlashes("/".repeat(100000)), "");
});

test("the seofixkit CLI gates on AI visibility, audits in mock mode and calls any operation", async () => {
  const { gateResult, parseArgs, run } = await import("../integrations/cli/cli.js");
  const { SeoFixKit } = await import("../integrations/sdk-js/index.js");
  assert.deepEqual(parseArgs(["call", "getAudit", "--audit_id=a", "--json", "--max-pages", "5"]), {
    flags: { audit_id: "a", json: true, "max-pages": "5" },
    positional: ["call", "getAudit"]
  });
  const site = {
    host: "acme.com",
    latest: {
      finishedAt: "2026-12-01",
      summary: {
        mentionRate: 40,
        citationRate: 8,
        lostCitations: [
          { source: "openai", prompt: "Best saw?", withinNoise: false },
          { source: "gemini", prompt: "Saw?", withinNoise: true }
        ]
      }
    },
    moves: {
      mentionRate: { change: -20, margin: 9, withinNoise: false },
      citationRate: { change: -2, margin: 6, withinNoise: true }
    }
  };
  const gate = gateResult(site, { minNamed: 30, minCited: 10 });
  assert.equal(gate.passed, false);
  assert.equal(
    gate.failures.length,
    3,
    "cited floor, one real loss and a drop beyond the margin; the noisy loss is left out"
  );
  assert.equal(gateResult(site, { maxLost: 1, failOnDrop: false }).passed, true);

  const out = [];
  const summaries = [];
  const io = {
    SeoFixKit,
    env: { GITHUB_STEP_SUMMARY: "/summary.md" },
    out: (text) => out.push(text),
    err: (text) => out.push(`ERR ${text}`),
    readFile: async () => '{"url":"https://acme.com"}',
    appendFile: async (file, text) => summaries.push([file, text]),
    pollMs: 0
  };
  assert.equal(await run(["ai-gate", "--site", "example.com", "--mock", "--min-named", "50"], io), 1);
  assert.match(summaries[0][1], /AI visibility gate failed/);
  assert.equal(await run(["ai-gate", "--site", "example.com", "--mock", "--json"], io), 0);
  assert.equal(JSON.parse(out.at(-1)).passed, true);
  assert.equal(await run(["audit", "https://example.com", "--mock", "--fail-on", "critical"], io), 0);
  assert.equal(await run(["audit", "https://example.com", "--mock", "--fail-on", "warning"], io), 1);
  assert.equal(await run(["audit", "x"], { ...io, env: {} }), 2, "no key and no mock");

  const calls = [];
  const fetch = async (url, init) => {
    calls.push([String(url), init.method, init.body]);
    return Response.json({ ok: true });
  };
  assert.equal(await run(["call", "createAudit", "--body", "@body.json", "--api-key", "k"], { ...io, fetch }), 0);
  assert.equal(await run(["call", "getAuditIssues", "--audit_id", "a1", "--api-key", "k"], { ...io, fetch }), 0);
  assert.deepEqual(calls, [
    ["https://seofixkit.com/v1/audits", "POST", '{"url":"https://acme.com"}'],
    ["https://seofixkit.com/v1/audits/a1/issues", "GET", undefined]
  ]);
  assert.equal(await run(["call", "notAnOperation", "--api-key", "k"], { ...io, fetch }), 2);
});
