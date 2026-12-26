import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { deployDelta } from "../shared/deploy-hooks.js";
import { rerunReportProvesIssue, validRerunProofReport } from "../shared/repair-action-rules.js";
import { appendReportDeltaBrief, buildReportDelta } from "../shared/report-delta.js";
import { teaseReport } from "../shared/report-teaser.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { app } from "../worker/index.js";
import { buildAuditEmail } from "../worker/lib/audit-emails.js";
import { buildClientReportEmail } from "../worker/lib/client-reports.js";
import { saveAuditReportWithContext } from "../worker/lib/report-data.js";
import { apiReportResponse } from "../worker/lib/serializers.js";
import { slackMessage } from "../worker/lib/slack.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const PARKED =
  "<html><head><title>acme.example</title></head><body><h1>acme.example</h1><p>This domain is for sale. Make an offer today.</p></body></html>";

let parked;
let served;
before(async () => {
  parked = http.createServer((request, response) => {
    const robots = new URL(request.url, "http://x").pathname === "/robots.txt";
    response.writeHead(200, { "content-type": robots ? "text/plain" : "text/html" });
    response.end(robots ? "User-agent: *\nAllow: /\n" : PARKED);
  });
  await new Promise((resolve) => parked.listen(0, "127.0.0.1", resolve));
  const engine = createAuditEngine({
    launchBrowser: async () => ({
      newPage: async () => {
        let body = "";
        let finalUrl = "";
        let headers = {};
        return {
          async goto(url) {
            const response = await fetch(url);
            body = await response.text();
            finalUrl = response.url;
            headers = Object.fromEntries(response.headers);
            return { status: () => response.status, headers: () => headers };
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
    clock: { now: () => Date.UTC(2026, 0, 1), sleep: async () => {} }
  });
  const audited = await engine.auditUrl(`http://127.0.0.1:${parked.address().port}/`, {
    maxPages: 5,
    skipCompetitors: true
  });
  served = { ...audited, id: "shop-example-served-0001", url: "https://shop.example/", origin: "https://shop.example" };
});
after(() => parked?.close());

const finding = (title, severity = "warning", pageUrl = "https://shop.example/") => ({
  title,
  severity,
  pageUrl,
  why: "w",
  fix: "f"
});
const realReport = (id, score, titles) => ({
  id,
  url: "https://shop.example/",
  origin: "https://shop.example",
  score,
  summary: { pagesScanned: 3, critical: 0, warnings: titles.length, notices: 0, totalFindings: titles.length },
  findings: titles.map((title) => finding(title)),
  pages: [{ url: "https://shop.example/", status: 200 }]
});

test("the served-error report the engine builds carries what downstream needs and no score claim", () => {
  assert.equal(served.score, 0);
  assert.equal(served.servedError.code, "PARKED");
  assert.equal(served.servedError.title, "That domain is parked");
  assert.ok(served.servedError.nextStep, "the next step travels with the report");
  assert.doesNotMatch(served.warnings[0].body, /score is 0/i);
  assert.match(served.warnings[0].body, /isn't scored/);
});

test("report delta skips the comparison when either report is an error page", () => {
  const before = realReport("shop-example-real-0001", 37, ["Missing title", "Slow page", "No alt text"]);
  const now = buildReportDelta(served, before);
  assert.equal(now.status, "skipped_served_error");
  assert.equal(now.servedError.report, "current");
  assert.equal(now.servedError.title, "That domain is parked");
  assert.deepEqual([now.fixedIssues, now.newIssues, now.persistentIssues], [[], [], []]);
  assert.equal(now.summary.scoreDelta, undefined);
  assert.equal(now.summary.fixedIssuesCount, undefined);
  assert.match(now.note, /error page instead of your site/);

  const backAgain = buildReportDelta(realReport("r3", 80, ["Slow page"]), served);
  assert.equal(backAgain.status, "skipped_served_error");
  assert.equal(backAgain.servedError.report, "previous");
  assert.deepEqual(backAgain.fixedIssues, []);

  const brief = appendReportDeltaBrief("# Brief", now);
  assert.match(brief, /Not compared: this audit got an error page instead of the site \(That domain is parked\)/);
  assert.doesNotMatch(brief, /Fixed issues|Score change/);
});

test("the audit email says the site couldn't be reached, with the next step and no score, counts or milestone", () => {
  const report = { ...served, reportDelta: buildReportDelta(served, realReport("r1", 37, ["Missing title"])) };
  for (const scheduled of [true, false]) {
    const email = buildAuditEmail({
      report,
      job: { schedule_id: scheduled ? "s1" : null, target_url: "https://shop.example/" },
      appOrigin: ORIGIN,
      unsubscribeUrl: "u",
      locked: false
    });
    assert.equal(email.subject, "That domain is parked, so shop.example wasn’t scored");
    assert.match(email.text, /\n\nThat domain is parked, so shop\.example wasn’t scored\n/);
    assert.ok(email.text.includes(`Next step: ${served.servedError.nextStep}`));
    for (const body of [email.text, email.html, email.subject, email.preheader]) {
      assert.doesNotMatch(body, /\bscore\b[^d]|\/100|problems? fixed|new problems?|milestone|passed 90/i);
    }
  }
});

test("Slack: a finished audit, a deploy audit and a client report never post score 0 for an error page", () => {
  const api = apiReportResponse(served);
  assert.equal(api.score, 0);
  assert.equal(api.served_error.code, "PARKED");
  assert.equal(api.served_error.next_step, served.servedError.nextStep);
  assert.equal(apiReportResponse(realReport("r1", 37, [])).served_error, null);

  for (const report of [api, teaseReport(served)]) {
    const message = slackMessage("audit.completed", { report });
    assert.equal(message.text, "We couldn't reach shop.example: That domain is parked");
    const body = message.blocks.map((block) => block.text?.text || "").join("\n");
    assert.match(body, /Not scored/);
    assert.doesNotMatch(body, /Score|0\/100|fixed:|critical problem/);
  }

  const delta = deployDelta(buildReportDelta(served, realReport("r1", 80, ["Missing title"])), 0);
  assert.equal(delta.scoreNow, null);
  assert.deepEqual(delta.fixed, []);
  const deploy = slackMessage("audit.completed", { report: api, deploy: { label: "Vercel", delta } });
  assert.equal(deploy.blocks[0].text.text, "We couldn't reach shop.example after your Vercel deploy");
  assert.doesNotMatch(JSON.stringify(deploy), /Score 80 → 0|problem fixed/);

  const sent = slackMessage("client_report.sent", {
    client_name: "Shop",
    score: 0,
    served_error: api.served_error,
    sent_to: ["client@shop.example"]
  });
  assert.match(sent.text, /not scored: the site showed an error page/);
  assert.doesNotMatch(sent.text, /score 0/);
});

test("client report email and white-label report say not scored, in English and in the client's language", () => {
  for (const [language, unreachable] of [
    ["en", /^We couldn’t reach shop\.example/],
    ["de", /shop\.example/]
  ]) {
    const email = buildClientReportEmail({
      report: { ...served, reportDelta: buildReportDelta(served, realReport("r1", 37, ["Missing title"])) },
      branding: { agencyName: "North Agency" },
      clientName: "Shop",
      shareUrl: "https://seofixkit.com/r/abc",
      unsubscribeUrl: "u",
      language
    });
    assert.match(email.subject, unreachable);
    assert.doesNotMatch(email.subject, /\b0\b|score|Punkt/i);
    assert.doesNotMatch(email.text, /0\/100|problems fixed/);
    if (language === "de") assert.doesNotMatch(email.subject, /couldn’t reach/);
  }
  const html = buildWhiteLabelReportHtml({ report: served, branding: { agencyName: "North Agency" } });
  assert.match(
    html,
    /<aside class="score-card">\s*<span>[^<]+<\/span>\s*<strong class="not-scored">Not scored<\/strong>/
  );
  assert.doesNotMatch(html, /\/100/);
});

test("an error page can't prove a repair: every earlier problem is simply missing from it", () => {
  const issue = { title: "Missing title", severity: "warning", pageUrl: "https://shop.example/" };
  assert.equal(validRerunProofReport(served), false);
  assert.equal(rerunReportProvesIssue(served, issue, "fixed"), false);
  const real = realReport("shop-example-real-0002", 80, []);
  assert.equal(validRerunProofReport(real), true);
});

function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now,
    expires_at: later,
    last_seen_at: now,
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now,
    updated_at: now
  });
  const env = { WAITLIST_DB: db };
  const call = (path) =>
    app.fetch(new Request(`${ORIGIN}${path}`, { headers: { cookie: `sfk_beta_session=${token}` } }), env, {
      waitUntil() {},
      passThroughOnException() {}
    });
  return { db, env, call };
}

const access = { ownerEmail: OWNER, sessionHash: "s" };
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("saved history: the error page is marked, never a baseline, and never the site's latest score", async () => {
  const { db, env, call } = world();
  const first = await saveAuditReportWithContext(
    realReport("x", 37, ["Missing title", "Slow page", "No alt text"]),
    env,
    access,
    ORIGIN
  );
  await tick();
  const down = await saveAuditReportWithContext(served, env, access, ORIGIN);
  assert.equal(down.reportDelta.status, "skipped_served_error");
  assert.deepEqual(down.reportDelta.fixedIssues, []);
  await tick();
  const back = await saveAuditReportWithContext(realReport("x", 45, ["Slow page"]), env, access, ORIGIN);
  assert.equal(back.reportDelta.status, "ready");
  assert.equal(back.reportDelta.previous.id, first.id, "compared with the last real report, not the error page");
  assert.equal(back.reportDelta.summary.scoreDelta, 8);

  assert.deepEqual(
    db
      .rows("SELECT score, served_error FROM audit_reports ORDER BY created_at")
      .map((row) => [row.score, row.served_error]),
    [
      [37, null],
      [0, "PARKED"],
      [45, null]
    ]
  );
  assert.deepEqual(
    db.rows("SELECT score, served_error FROM score_history ORDER BY created_at").map((row) => row.served_error),
    [null, "PARKED", null]
  );
  db.sqlite.exec(`DELETE FROM audit_reports WHERE score = 45`);
  const listed = await (await call("/api/agency/clients")).json();
  const client = listed.clients.find((item) => item.host === "shop.example");
  assert.equal(client.lastScore, null);
  assert.equal(client.lastNotScored, true);
  db.insert("site_claims", {
    id: "claim-1",
    owner_email: OWNER,
    host: "shop.example",
    verification_token: "token",
    status: "verified",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  db.insert("score_badges", {
    id: "0123456789abcdef0123",
    owner_email: OWNER,
    target_host: "shop.example",
    created_at: new Date().toISOString()
  });
  db.sqlite.exec(`DELETE FROM score_history WHERE score = 45`);
  const badge = await (await call("/badge/0123456789abcdef0123.svg")).text();
  assert.match(badge, /aria-label="SEO Fix Kit score: 37\/100"/);
  assert.doesNotMatch(badge, /score: 0\//);
});

test(
  "the web report leads with the error page and shows Not scored instead of a 0/100 dial @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    const vite = await createServer({
      root: process.cwd(),
      configFile: false,
      plugins: [react()],
      logLevel: "error",
      appType: "custom",
      server: { middlewareMode: true, hmr: false }
    });
    try {
      const { renderToStaticMarkup } = await import("react-dom/server");
      const { createElement } = await import("react");
      const { ScoreRing, ServedErrorNotice } = await vite.ssrLoadModule("/src/pages/report/ScoreRing.jsx");
      const ring = renderToStaticMarkup(createElement(ScoreRing, { report: served }));
      assert.match(ring, /class="score-ring not-scored"/);
      assert.match(ring, /aria-label="Not scored: we got an error page, not the site"/);
      assert.match(ring, /<strong>Not scored<\/strong>/);
      assert.doesNotMatch(ring, /\/100|<strong>0<\/strong>/);
      const realRing = renderToStaticMarkup(createElement(ScoreRing, { report: { score: 82 } }));
      assert.match(realRing, /aria-label="SEO score 82 out of 100"/);

      const notice = renderToStaticMarkup(createElement(ServedErrorNotice, { report: served }));
      assert.match(notice, /<h2 id="served-error-title">That domain is parked<\/h2>/);
      assert.match(notice, /Next step:/);
      assert.equal(renderToStaticMarkup(createElement(ServedErrorNotice, { report: { score: 82 } })), "");

      const { QueryClient, QueryClientProvider } = await vite.ssrLoadModule("@tanstack/react-query");
      const { ReportDeltaPanel } = await vite.ssrLoadModule("/src/pages/report/HistoryPanels.jsx");
      const delta = buildReportDelta(served, realReport("r1", 37, ["Missing title"]));
      const panel = renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(ReportDeltaPanel, { delta, reportId: "" })
        )
      );
      assert.match(panel, /Not compared/);
      assert.doesNotMatch(panel, /Fixed|Score change|-37/);
    } finally {
      await vite.close();
    }
  }
);
