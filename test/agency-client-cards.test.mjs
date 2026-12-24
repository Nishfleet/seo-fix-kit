import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { cleanIntakeAnswers, implementationRate, intakeAuditBody } from "../shared/agency-kit.js";
import { reportIssueFingerprints } from "../shared/report-delta.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const now = () => new Date().toISOString();
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const finding = (title, severity = "warning") => ({
  severity,
  title,
  fix: "Fix it.",
  pageUrl: "https://client.example/"
});
const REPORT = {
  url: "https://client.example/",
  score: 62,
  scannedAt: "2026-11-20T10:00:00.000Z",
  summary: { critical: 1, warnings: 2, notices: 0, pagesScanned: 4, totalFindings: 3 },
  findings: [finding("Missing title", "critical"), finding("Missing structured data"), finding("Slow page")],
  repairPlan: [{ severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 8 }]
};

function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const addReport = (id, report, createdAt, owner = OWNER) => {
    db.insert("audit_reports", {
      id,
      url: report.url,
      origin: new URL(report.url).origin,
      score: report.score,
      summary_json: "{}",
      report_json: JSON.stringify(report),
      created_at: createdAt,
      updated_at: createdAt,
      owner_email: owner,
      owner_session_hash: "s",
      target_host: new URL(report.url).hostname,
      expires_at: later(30)
    });
  };
  const call = (method, path, body, headers = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: `sfk_beta_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const publicCall = (method, path, form, ip = "203.0.113.9") =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          "cf-connecting-ip": ip,
          ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {})
        },
        body: form ? new URLSearchParams(form).toString() : undefined
      }),
      env,
      ctx
    );
  const cookieRequest = (path) =>
    new Request(`${ORIGIN}${path}`, { method: "POST", headers: { cookie: `sfk_beta_session=${token}` } });
  return { db, env, call, publicCall, sent, addReport, cookieRequest };
}

const keyLists = fc.array(fc.uniqueArray(fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"), { maxLength: 8 }), {
  minLength: 0,
  maxLength: 12
});

test("implementation rate stays in 0..100 and never counts a fix twice", () => {
  fc.assert(
    fc.property(keyLists, (lists) => {
      const history = lists.map((keys, index) => ({ at: `2026-01-${String(index + 1).padStart(2, "0")}`, keys }));
      const result = implementationRate(history);
      const earlier = new Set(lists.slice(0, -1).flat());
      const last = new Set(lists.at(-1) || []);
      if (lists.length < 2) {
        assert.equal(result.rate, null);
        return;
      }
      assert.equal(result.recommended, earlier.size);
      assert.equal(result.shipped, [...earlier].filter((key) => !last.has(key)).length);
      assert.ok(result.shipped <= result.recommended);
      if (result.rate !== null) assert.ok(result.rate >= 0 && result.rate <= 100);
      for (const point of result.trend) assert.ok(point.rate === null || (point.rate >= 0 && point.rate <= 100));
    })
  );
  const flapping = implementationRate([
    { at: "1", keys: ["x", "y"] },
    { at: "2", keys: ["y"] },
    { at: "3", keys: ["x", "y"] },
    { at: "4", keys: ["y"] },
    { at: "5", keys: ["y"] }
  ]);
  assert.equal(flapping.shipped, 1);
  assert.equal(flapping.rate, 50);
});

test("client cards show the implementation rate, access checklist and intake answers", async () => {
  const { db, call, publicCall, addReport, sent } = world();
  const first = { ...REPORT, scannedAt: daysAgo(20) };
  const second = { ...REPORT, findings: [finding("Slow page"), finding("New problem")], scannedAt: daysAgo(2) };
  addReport("client-report-0001", first, daysAgo(20));
  addReport("client-report-0002", second, daysAgo(2));
  db.insert("score_history", {
    owner_email: OWNER,
    report_id: "client-report-0001",
    url: REPORT.url,
    target_host: "client.example",
    score: 62,
    total_findings: 3,
    created_at: daysAgo(20)
  });
  db.insert("score_history", {
    owner_email: OWNER,
    report_id: "client-report-0002",
    url: REPORT.url,
    target_host: "client.example",
    score: 70,
    total_findings: 2,
    created_at: daysAgo(2),
    issue_keys_json: JSON.stringify(reportIssueFingerprints(second))
  });

  const access = await call("PUT", "/api/agency/clients/client.example/access", {
    item: "search-console",
    status: "granted"
  });
  assert.equal(access.status, 200);
  assert.equal(
    (await call("PUT", "/api/agency/clients/client.example/access", { item: "ftp", status: "granted" })).status,
    400
  );
  const link = await (await call("POST", "/api/agency/intake-links", { host: "" })).json();
  assert.match(link.url, /\/intake\/[a-f0-9]{24}$/);
  const again = await (await call("POST", "/api/agency/intake-links", { host: "" })).json();
  assert.equal(again.url, link.url);
  const path = new URL(link.url).pathname;

  const page = await publicCall("GET", path);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Tell us about your business/);
  const answers = {
    businessName: "<script>alert(1)</script> Bakery",
    site: "www.client.example",
    goals: "More orders",
    competitors: "rival.example\nclient.example\nhttps://other-rival.example/shop",
    keywords: "best bakery\nsourdough near me",
    location: "Leeds, UK",
    cms: "WordPress",
    contactName: "Sam",
    contactEmail: "sam@client.example"
  };
  const posted = await publicCall("POST", path, answers);
  assert.equal(posted.status, 200);
  const thanks = await posted.text();
  assert.match(thanks, /Your answers are with/);
  const bad = await publicCall("POST", path, { ...answers, contactEmail: "nope" });
  assert.equal(bad.status, 400);
  const badHtml = await bad.text();
  assert.ok(!badHtml.includes("<script>alert(1)</script>"));
  assert.ok(badHtml.includes("&lt;script&gt;"));
  for (let index = 0; index < 4; index += 1) await publicCall("POST", path, answers);
  assert.equal((await publicCall("POST", path, answers)).status, 429);
  assert.equal((await publicCall("POST", path, answers, "198.51.100.7")).status, 200);
  assert.ok(sent.some((message) => message.subject.includes("filled in your intake form")));

  const listed = await (await call("GET", "/api/agency/clients")).json();
  const client = listed.clients.find((item) => item.host === "client.example");
  assert.equal(client.implementation.rate, 67);
  assert.equal(client.implementation.audits, 2);
  assert.equal(client.access.find((row) => row.item === "search-console").status, "granted");
  assert.ok(client.intake.length >= 1);
  const submission = client.intake[0];
  assert.deepEqual(submission.answers.competitors, ["https://rival.example/", "https://other-rival.example/shop"]);
  assert.equal(submission.auditBody.url, "https://www.client.example/");
  assert.deepEqual(submission.auditBody.keywordRows, [{ query: "best bakery" }, { query: "sourdough near me" }]);
  assert.equal(submission.auditBody.localSeo.address, "Leeds, UK");
  assert.equal(listed.intakeUrl, link.url);
  const backfilled = db.rows(`SELECT issue_keys_json FROM score_history WHERE report_id = 'client-report-0001'`)[0];
  assert.ok(JSON.parse(backfilled.issue_keys_json).length === 3);

  await call("PATCH", "/api/agency/clients/client.example", { language: "es" });
  const spanishLink = await (await call("POST", "/api/agency/intake-links", { host: "client.example" })).json();
  const spanishPath = new URL(spanishLink.url).pathname;
  const spanish = await (await publicCall("GET", spanishPath, undefined, "198.51.100.9")).text();
  assert.match(spanish, /lang="es"/);
  assert.ok(spanish.includes("Háblanos de tu negocio"));
  const spanishError = await publicCall("POST", spanishPath, { ...answers, contactEmail: "nope" }, "198.51.100.9");
  assert.ok((await spanishError.text()).includes("Introduce un correo en el que podamos contactarte."));

  await call("DELETE", `/api/agency/intake/${submission.id}`);
  const after = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(after.clients[0].intake.length, client.intake.length - 1);
});

test("intake answers are cleaned and turned into an audit body", () => {
  assert.equal(cleanIntakeAnswers({ site: "", businessName: "x", contactEmail: "a@b.co" }).ok, false);
  const cleaned = cleanIntakeAnswers({
    site: "shop.example",
    businessName: "Shop\u0000Co",
    contactEmail: "A@B.CO",
    keywords: Array.from({ length: 30 }, (_, index) => `kw ${index}`).join("\n")
  });
  assert.equal(cleaned.answers.businessName, "Shop Co");
  assert.equal(cleaned.answers.keywords.length, 20);
  assert.equal(cleaned.answers.contactEmail, "a@b.co");
  assert.equal(intakeAuditBody(cleaned.answers).localSeo, undefined);
});
