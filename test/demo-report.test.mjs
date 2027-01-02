import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { auditDemoSite, buildDemoReport } from "../server/demo-report.js";
import { toFixList } from "../shared/fix-order.js";
import { DEMO_SITE_ORIGIN, DEMO_SITE_PATHS, demoSiteFetch } from "../server/demo-site.js";
import { DEMO_REPORT, demoReportMain, severityRule } from "../worker/routes/demo-report.js";
import { SITE_NAV } from "../shared/site-nav.js";
import { SEVERITY_STEPS, diminishing, scoreFromPenalty } from "../shared/fix-patterns.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, cookie = "") =>
  app.fetch(
    new Request(`https://seofixkit.com${path}`, cookie ? { headers: { cookie } } : {}),
    { WAITLIST_DB: createTestD1() },
    ctx
  );
const REGENERATE = "npm run demo:report";
const textOf = (html) =>
  html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

test("the checked-in sample report is what the audit engine produces for the sample site today", async () => {
  const fresh = await buildDemoReport();
  const stored = JSON.parse(readFileSync(new URL("../shared/demo-report.json", import.meta.url), "utf8"));
  assert.deepEqual(fresh, stored, `shared/demo-report.json is stale. Regenerate it with: ${REGENERATE}`);
});

test("the sample site is a made-up multi-page client-rendered app on a reserved domain", async () => {
  assert.match(new URL(DEMO_SITE_ORIGIN).hostname, /\.example$/);
  assert.ok(DEMO_SITE_PATHS.length >= 40 && DEMO_SITE_PATHS.length <= 50, `${DEMO_SITE_PATHS.length} pages`);
  const fetchSite = demoSiteFetch("before");
  const shell = await (await fetchSite(`${DEMO_SITE_ORIGIN}/pricing`)).text();
  assert.match(shell, /<div id="root"><\/div>/);
  assert.doesNotMatch(shell, /<h1/);
  assert.equal((await fetchSite(`${DEMO_SITE_ORIGIN}/no-such-page`)).status, 200);
  const fixed = demoSiteFetch("after");
  assert.equal((await fixed(`${DEMO_SITE_ORIGIN}/no-such-page`)).status, 404);
  assert.match(await (await fixed(`${DEMO_SITE_ORIGIN}/pricing`)).text(), /<h1>/);
});

test("the sample score adds up from the problems shown", () => {
  const { audit, rerun, site } = DEMO_REPORT;
  assert.equal(site.pages, DEMO_SITE_PATHS.length);
  assert.equal(audit.pages.length, site.pages);
  const bySeverity = { critical: 0, warning: 0, notice: 0 };
  for (const issue of audit.issues) bySeverity[issue.severity] += issue.penalty;
  const counted =
    bySeverity.critical +
    diminishing(bySeverity.warning, SEVERITY_STEPS.warning) +
    diminishing(bySeverity.notice, SEVERITY_STEPS.notice);
  assert.equal(Number(counted.toFixed(2)), audit.penalty);
  assert.equal(audit.score, scoreFromPenalty(audit.penalty));
  assert.ok(audit.score < rerun.score, "the rerun improves the score");
  assert.ok(audit.issues.some((issue) => issue.severity === "critical"));
  assert.ok(audit.guards.length > 0, "raw-HTML false alarms are ruled out");
  assert.ok(audit.queue.some((item) => item.rerun === "fixed"));
  assert.ok(audit.queue.some((item) => item.rerun === "still_open"));
  assert.equal(rerun.summary.fixed + rerun.summary.stillOpen, rerun.summary.issuesBefore);
  assert.deepEqual(severityRule("critical"), { first: 12, repeat: 4, cap: 28 });
});

test("the sample report renders every section, labelled as a sample", () => {
  const html = demoReportMain("https://seofixkit.com");
  for (const id of ["problems", "pages", "queue", "prompt", "rerun"]) {
    assert.match(html, new RegExp(`<section class="demo-panel" id="${id}"`), id);
    assert.match(html, new RegExp(`<a href="#${id}" id="tab-${id}" data-tab="${id}">`), `tab for ${id}`);
  }
  const text = textOf(html);
  assert.match(text, /Sample report · made-up company/);
  assert.match(text, /made up, not a real address/);
  assert.match(text, new RegExp(`${DEMO_REPORT.audit.score} /100`));
  assert.match(text, new RegExp(`Score: 100 − ${DEMO_REPORT.audit.penalty} ${DEMO_REPORT.audit.score}`));
  assert.match(text, /not a result any customer got/);
  for (const issue of DEMO_REPORT.audit.issues) assert.ok(html.includes(`data-severity="${issue.severity}"`));
  assert.equal((html.match(/<details class="demo-issue"/g) || []).length, DEMO_REPORT.audit.issues.length);
  assert.equal((html.match(/data-copy="/g) || []).length, (html.match(/ hidden>Copy /g) || []).length);
  assert.match(html, /<pre class="code-block" id="issue-missing-h1-code"><code>&lt;h1&gt;/);
  assert.doesNotMatch(html, /<h1>tallyloom/i, "snippets are escaped");
});

test("the sample report escapes report data", () => {
  const data = structuredClone(DEMO_REPORT);
  data.site.name = "<img src=x onerror=alert(1)>";
  data.audit.issues[0].key = '"><script>alert(1)</script>';
  data.audit.issues[0].pages[0].path = "/<b>";
  const html = demoReportMain("https://seofixkit.com", data);
  assert.doesNotMatch(html, /<img src=x|<script>alert|\/<b>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test("GET /demo serves the sample report page with sign-up calls to action", async () => {
  for (const cookie of ["", "sfk_look=new"]) {
    const response = await get("/demo", cookie);
    assert.equal(response.status, 200, cookie);
    assert.match(response.headers.get("content-type"), /text\/html/);
    const html = await response.text();
    assert.match(html, /<title>Sample SEO audit report - SEO Fix Kit<\/title>/);
    const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(description.length <= 165, `${description.length} characters`);
    assert.match(description, /made-up/);
    assert.match(html, /<link rel="canonical" href="https:\/\/seofixkit\.com\/demo" \/>/);
    assert.match(html, /<meta property="og:url" content="https:\/\/seofixkit\.com\/demo" \/>/);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
    assert.match(
      html,
      /<html data-look="new"/.test(html)
        ? /<main tabindex="-1" class="hero-light demo" id="main">/
        : /<main class="hero-light demo" id="main">/
    );
    assert.match(html, /href="https:\/\/seofixkit\.com\/check"[^>]*>Check your own page free/);
    assert.match(html, /href="https:\/\/seofixkit\.com\/#get-started"[^>]*>Create a free account/);
    assert.match(html, /<script nonce="[^"]+">\(\(\) => \{/);
    assert.doesNotMatch(html, /__SFK_NONCE__/);
    for (const internal of [
      /Proof Demo App Shell/,
      /fixture\/rendered-page/,
      /Engine output for our test page/,
      /tallyloom\.com/,
      /\blocalhost\b/
    ]) {
      assert.doesNotMatch(html, internal);
    }
  }
});

test("llms.txt describes the sample report", async () => {
  const llms = await (await get("/llms.txt")).text();
  assert.match(
    llms,
    /\[Sample report\]\(https:\/\/seofixkit\.com\/demo\): Public sample report for a made-up 46-page React app/
  );
});

test("the header menu describes the sample report as the made-up site it audits, with its page count", () => {
  const item = SITE_NAV.flatMap((entry) => entry.items || []).find((link) => link.href === "/demo");
  assert.equal(item.text, `Real engine output for a made-up ${DEMO_REPORT.site.pages}-page site, with the evidence.`);
});

test("the sample repair queue is in the order a report's To fix list shows, and says so", async () => {
  const toFix = toFixList(await auditDemoSite("before"));
  const { queue, projected } = DEMO_REPORT.audit;
  assert.deepEqual(
    queue.map((item) => item.key),
    toFix.slice(0, queue.length).map((item) => item.key)
  );
  const first = queue.slice(0, projected.fixes).map((item) => ["critical", "warning", "notice"].indexOf(item.severity));
  assert.deepEqual(
    first,
    [...first].sort((a, b) => a - b)
  );
  assert.match(textOf(demoReportMain("https://seofixkit.com")), /same order as a report’s To fix list/);
});

test("the sample score card says when its gains don't add up, and its bar ends at the projected score", () => {
  const card = (data) => demoReportMain("https://seofixkit.com", data, { newLook: true });
  const { audit } = DEMO_REPORT;
  const html = card(DEMO_REPORT);
  const widths = [...html.matchAll(/demo-focal-step demo-step-\d" style="width: ([\d.]+)%/g)].map((m) => Number(m[1]));
  assert.equal(
    widths.reduce((sum, width) => sum + width, audit.score),
    audit.projected.to
  );
  assert.match(html, /they don’t add up exactly/);
  const exact = structuredClone(DEMO_REPORT);
  exact.audit.projected.to = audit.queue
    .slice(0, audit.projected.fixes)
    .reduce((sum, item) => sum + item.gain, audit.score);
  assert.doesNotMatch(card(exact), /add up exactly/);
});
