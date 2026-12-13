import http from "node:http";
import { createAuditEngine, extractStaticFacts, issuePatternKey } from "../../shared/audit-engine.js";
import { applyFixes } from "../../shared/fix-apply/engine.js";
import { comparableHost, opsFromRepairItems } from "../../shared/fix-apply/ops.js";
import { createWordPressAdapter } from "../../shared/fix-apply/wordpress.js";
import { KIT_FOLDER, planFixPullRequest } from "../../shared/github-fix-pr.js";
import { fakeWordPress } from "../support/fake-wordpress.mjs";
import { RENDERERS } from "./render.mjs";

const CONTENT_TYPES = {
  txt: "text/plain; charset=utf-8",
  xml: "application/xml",
  svg: "image/svg+xml",
  png: "image/png",
  ico: "image/x-icon",
  json: "application/json"
};

export function startServer() {
  let handler = async () => ({ status: 404, body: "not found" });
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host}`);
      const result = await handler(url, request.method || "GET", request.headers);
      response.writeHead(result.status, { "content-type": result.type || "text/html; charset=utf-8" });
      response.end(request.method === "HEAD" ? undefined : result.body);
    } catch (error) {
      response.writeHead(500, { "content-type": "text/plain" });
      console.error(error);
      response.end("Internal error");
    }
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      resolve({
        origin,
        serve(next) {
          handler = next;
        },
        close: () => new Promise((done) => server.close(done))
      });
    })
  );
}

export function createStubEngine() {
  return createAuditEngine({
    launchBrowser: async () => ({
      newPage: async () => {
        let body = "";
        let finalUrl = "";
        return {
          async goto(url) {
            const response = await fetch(url, { headers: { "x-fix-eval-browser": "1" } });
            body = await response.text();
            finalUrl = response.url;
            return { status: () => response.status };
          },
          async evaluate(fn, ...args) {
            if (args.length) return true;
            return { source: "rendered-dom", ...extractStaticFacts(body, finalUrl) };
          },
          async close() {}
        };
      },
      close: async () => {}
    }),
    pagespeedDisabled: true,
    allowLocalAudits: true,
    clock: { now: () => Date.UTC(2026, 11, 1), sleep: async () => {} }
  });
}

const openKeys = (report) =>
  new Set(
    (report.findings || [])
      .filter((finding) => finding.severity !== "good")
      .map((finding) => issuePatternKey(finding.title || ""))
  );

const withOrigin = (text, origin) => String(text).replaceAll("__ORIGIN__", origin);

export function siteFiles(publicDir, origin, extra = {}) {
  return {
    [`${publicDir}robots.txt`]: `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`,
    [`${publicDir}sitemap.xml`]: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/</loc></url></urlset>\n`,
    ...extra
  };
}

function repoHandler(framework, files, origin) {
  const { render, publicDir } = RENDERERS[framework];
  return async (url, method, headers = {}) => {
    const path = decodeURIComponent(url.pathname);
    const asset = `${publicDir}${path.replace(/^\/+/, "")}`;
    if (path !== "/" && files.has(asset) && /\.\w+$/.test(path)) {
      const ext = path.split(".").pop();
      return { status: 200, type: CONTENT_TYPES[ext] || "text/plain", body: withOrigin(files.get(asset), origin) };
    }
    if (/\.\w+$/.test(path) && !/\.html?$/.test(path)) return { status: 404, body: "<h1>Not found</h1>" };
    const html = await render(files, path, origin, { browser: headers["x-fix-eval-browser"] === "1" });
    if (html === null)
      return { status: 404, body: '<!doctype html><title>Not found</title><h1>Not found</h1><a href="/">Home</a>' };
    return { status: 200, body: withOrigin(html, origin) };
  };
}

function defectItems(report, pattern) {
  return (report.repairPlan || []).filter((item) => pattern.test(issuePatternKey(item.title || "")));
}

function judge(before, after, pattern) {
  const was = openKeys(before);
  const now = openKeys(after);
  const stillOpen = [...now].filter((key) => pattern.test(key));
  const added = [...now].filter((key) => !was.has(key));
  return { pass: !stillOpen.length && !added.length, stillOpen, added };
}

async function auditOf(context, startUrl) {
  return context.engine.auditUrl(startUrl, { maxPages: 1, skipCompetitors: true });
}

async function runRepoCase(item, context) {
  const { origin } = context;
  const files = new Map(
    Object.entries({ ...siteFiles(RENDERERS[item.framework].publicDir, origin), ...item.files })
      .filter(([, text]) => text !== null)
      .map(([path, text]) => [path, withOrigin(text, origin)])
  );
  context.server.serve(repoHandler(item.framework, files, origin));
  const startUrl = `${origin}${item.route || "/"}`;
  const before = await auditOf(context, startUrl);
  const items = defectItems(before, item.defect);
  if (![...openKeys(before)].some((key) => item.defect.test(key)))
    return { status: "invalid", reason: "the fixture does not show the defect" };
  const ops = opsFromRepairItems(items);
  const plan = planFixPullRequest(before, {
    paths: [...files.keys()],
    packageJson: files.has("package.json") ? JSON.parse(files.get("package.json")) : null,
    templates: files,
    ops,
    truncated: false,
    reportUrl: ""
  });
  const patch = plan.files.filter((file) => !file.path.startsWith(`${KIT_FOLDER}/`));
  for (const file of patch) files.set(file.path, file.content);
  const after = await auditOf(context, startUrl);
  const verdict = judge(before, after, item.defect);
  return {
    status: verdict.pass ? "pass" : "fail",
    reason: verdict.pass
      ? ""
      : [
          verdict.stillOpen.length ? `still open: ${verdict.stillOpen.join("; ")}` : "",
          verdict.added.length ? `new: ${verdict.added.join("; ")}` : "",
          !patch.length ? `no patch (${plan.templateSkipped.map((skip) => skip.reason).join(" ") || "no ops"})` : ""
        ]
          .filter(Boolean)
          .join(" | "),
    patched: patch.map((file) => file.path),
    ops: ops.map((op) => `${op.key}=${String(op.value).slice(0, 80)}`),
    skipped: plan.templateSkipped.map((skip) => `${skip.label}: ${skip.reason}`),
    ...(process.env.FIX_EVAL_DEBUG ? { patch } : {})
  };
}

async function runWordPressCase(item, context) {
  const { origin } = context;
  const wp = fakeWordPress(origin);
  item.setup?.(wp.posts);
  context.server.serve(async (url, method) => {
    if (url.pathname === "/robots.txt")
      return { status: 200, type: CONTENT_TYPES.txt, body: siteFiles("", origin)["robots.txt"] };
    if (url.pathname === "/sitemap.xml")
      return { status: 200, type: CONTENT_TYPES.xml, body: siteFiles("", origin)["sitemap.xml"] };
    const response = await wp.handle(url.href, { method });
    return {
      status: response.status,
      type: response.headers.get("content-type") || "text/html",
      body: await response.text()
    };
  });
  const startUrl = `${origin}${item.route || "/"}`;
  const before = await auditOf(context, startUrl);
  if (![...openKeys(before)].some((key) => item.defect.test(key)))
    return { status: "invalid", reason: "the fixture does not show the defect" };
  const ops = opsFromRepairItems(defectItems(before, item.defect));
  const adapter = createWordPressAdapter({ request: (url, init) => wp.handle(url, init) });
  const connection = {
    siteHost: comparableHost(origin),
    meta: { restRoot: `${origin}/wp-json/` },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  };
  const applied = await applyFixes(adapter, connection, ops);
  const after = await auditOf(context, startUrl);
  const verdict = judge(before, after, item.defect);
  return {
    status: verdict.pass ? "pass" : "fail",
    reason: verdict.pass
      ? ""
      : [
          verdict.stillOpen.length ? `still open: ${verdict.stillOpen.join("; ")}` : "",
          verdict.added.length ? `new: ${verdict.added.join("; ")}` : "",
          applied.ok ? "" : `apply refused: ${applied.error}`,
          ops.length ? "" : "no ops"
        ]
          .filter(Boolean)
          .join(" | "),
    patched: (applied.changes || []).map((change) => `${change.pageUrl} ${change.key}`)
  };
}

export async function runFixEval(cases, { onResult } = {}) {
  const server = await startServer();
  const context = { server, origin: server.origin, engine: createStubEngine() };
  const results = [];
  try {
    for (const item of cases) {
      let result;
      try {
        result =
          item.framework === "wordpress" ? await runWordPressCase(item, context) : await runRepoCase(item, context);
      } catch (error) {
        result = { status: "error", reason: String(error?.message || error).split("\n")[0] };
      }
      const row = { framework: item.framework, name: item.name, ...result };
      results.push(row);
      onResult?.(row);
    }
  } finally {
    await server.close();
  }
  return results;
}

export function summarize(results) {
  const byFramework = new Map();
  for (const row of results) {
    const entry = byFramework.get(row.framework) || { framework: row.framework, pass: 0, total: 0 };
    entry.total += 1;
    if (row.status === "pass") entry.pass += 1;
    byFramework.set(row.framework, entry);
  }
  const pass = results.filter((row) => row.status === "pass").length;
  return { frameworks: [...byFramework.values()], pass, total: results.length };
}
