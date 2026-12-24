import http from "node:http";
import { createAuditEngine, decodeHtmlBytes, extractStaticFacts } from "../../shared/audit-engine.js";
import { classifyCheckFailure } from "../../shared/check-failures.js";
import { servedErrorPage } from "../../shared/error-pages.js";

const HOST = "127.0.0.1";
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

function browserError(error, url) {
  const code = error?.cause?.code || error?.code || "";
  const message = String(error?.cause?.message || error?.message || "");
  if (/redirect/i.test(message)) return new Error(`net::ERR_TOO_MANY_REDIRECTS at ${url}`);
  if (code === "ECONNREFUSED") return new Error(`net::ERR_CONNECTION_REFUSED at ${url}`);
  if (code === "ENOTFOUND") return new Error(`net::ERR_NAME_NOT_RESOLVED at ${url}`);
  if (/timeout|aborted/i.test(message)) return new Error(`Navigation timeout of 25000 ms exceeded`);
  return new Error(`net::ERR_FAILED at ${url}: ${message}`);
}

export function fakeBrowser() {
  return async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          let response;
          try {
            response = await fetch(url, {
              headers: { "x-fixture-render": "1", "user-agent": BROWSER_UA },
              signal: AbortSignal.timeout(5_000)
            });
          } catch (error) {
            throw browserError(error, url);
          }
          body = decodeHtmlBytes(
            new Uint8Array(await response.arrayBuffer()),
            response.headers.get("content-type") || ""
          );
          finalUrl = response.url;
          return { status: () => response.status, headers: () => Object.fromEntries(response.headers) };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          const facts = extractStaticFacts(body, finalUrl);

          const withNav = (links = []) =>
            links.map((link) => ({ ...link, nav: link.position === "nav" || link.position === "header" }));
          return {
            source: "rendered-dom",
            ...facts,
            links: withNav(facts.links),
            internalLinks: withNav(facts.internalLinks)
          };
        },
        async close() {}
      };
    },
    close: async () => {}
  });
}

export function corpusEngine() {
  return createAuditEngine({
    launchBrowser: fakeBrowser(),
    pagespeedDisabled: true,
    allowLocalAudits: true,
    clock: { now: () => Date.UTC(2026, 11, 1), sleep: async () => {} }
  });
}

async function listen(handler) {
  const server = http.createServer({ keepAliveTimeout: 120_000 }, handler);
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  return server;
}

export async function startCorpus(sites) {
  const servers = [];
  const origins = {};
  for (const site of sites) {
    const server = await listen((request, response) => {
      const origin = `http://${request.headers.host}`;
      const url = new URL(request.url, origin);
      const reply = site.serve(url.pathname, {
        origin,
        origins,
        search: url.search,
        render: request.headers["x-fixture-render"] === "1",
        userAgent: request.headers["user-agent"] || "",
        method: request.method
      });
      if (!reply) {
        response.writeHead(404, { "content-type": "text/html; charset=utf-8" });
        response.end(
          "<!doctype html><html><head><title>Not found</title></head><body><h1>Not found</h1></body></html>"
        );
        return;
      }
      if (reply.hang) return;
      response.writeHead(reply.status || 200, reply.headers || { "content-type": "text/html; charset=utf-8" });
      response.end(request.method === "HEAD" ? undefined : (reply.body ?? ""));
    });
    origins[site.name] = `http://${HOST}:${server.address().port}`;
    if (site.closed) await new Promise((resolve) => server.close(resolve));
    else servers.push(server);
  }
  return {
    origins,
    async close() {
      for (const server of servers) {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  };
}

const issuesOf = (report) => (report?.findings || []).filter((finding) => finding.severity !== "good");

function matches(finding, label) {
  return (
    label.title.test(finding.title || "") &&
    (!label.evidence || label.evidence.test(finding.evidence || "")) &&
    (!label.snippet || label.snippet.test(finding.snippet || ""))
  );
}

export async function runFixture(engine, fixture, origins) {
  const url = `${origins[fixture.site]}${fixture.path || "/"}`;
  let report = null;
  let outcome = { kind: "report" };
  try {
    report = await engine.auditUrl(url, { maxPages: fixture.maxPages || 1, skipCompetitors: true });
    const served = servedErrorPage(report?.pages?.[0]);
    if (served) outcome = { kind: served.kind, vendor: served.vendor || "" };
  } catch (error) {
    const failure = classifyCheckFailure(error);
    outcome = { kind: failure.code, vendor: failure.vendor || "" };
  }
  const issues = outcome.kind === "report" ? issuesOf(report) : [];
  const expected = fixture.expect || [];
  const mustNot = fixture.mustNot || [];
  const plan = outcome.kind === "report" ? report?.repairPlan || [] : [];
  const reported = (label) =>
    label.where === "plan"
      ? plan.some((item) => matches({ ...item, evidence: item.evidence || item.proof }, label))
      : issues.some((finding) => matches(finding, label));
  const found = expected.filter(reported);
  const missed = expected.filter((label) => !found.includes(label));
  const falseAlarms = mustNot
    .map((label) => ({ label, finding: issues.find((finding) => matches(finding, label)) }))
    .filter((hit) => hit.finding);
  const checkProblem = outcome.kind === "report" && fixture.check ? fixture.check(report) : "";
  const outcomeRight = !fixture.outcome
    ? outcome.kind === "report"
    : outcome.kind === fixture.outcome.kind && (!fixture.outcome.vendor || outcome.vendor === fixture.outcome.vendor);
  if (checkProblem) missed.push({ describe: checkProblem });
  const checkPassed = fixture.check && outcome.kind === "report" && !checkProblem;
  return { fixture, url, report, outcome, issues, found, missed, falseAlarms, outcomeRight, checkPassed };
}

export function scoreCorpus(results) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const result of results) {
    tp += result.found.length + (result.checkPassed ? 1 : 0);
    fn += result.missed.length;
    fp += result.falseAlarms.length;
    if (result.fixture.outcome) {
      if (result.outcomeRight) tp += 1;
      else fn += 1;
    } else if (!result.outcomeRight) fp += 1;
  }
  return {
    tp,
    fp,
    fn,
    precision: tp + fp ? tp / (tp + fp) : 1,
    recall: tp + fn ? tp / (tp + fn) : 1,
    passed: results.filter((result) => passed(result)).length,
    total: results.length
  };
}

export const passed = (result) => result.outcomeRight && !result.missed.length && !result.falseAlarms.length;

export function describeResult(result) {
  const lines = [`${passed(result) ? "PASS" : "FAIL"}  ${result.fixture.name}`];
  if (!result.outcomeRight)
    lines.push(
      `      outcome: got ${result.outcome.kind}${result.outcome.vendor ? ` (${result.outcome.vendor})` : ""}, want ${result.fixture.outcome?.kind || "report"}${result.fixture.outcome?.vendor ? ` (${result.fixture.outcome.vendor})` : ""}`
    );
  for (const label of result.missed) lines.push(`      missed: ${label.describe}`);
  for (const { label, finding } of result.falseAlarms)
    lines.push(`      false alarm: ${label.describe} -> "${finding.title}"`);
  return lines.join("\n");
}
