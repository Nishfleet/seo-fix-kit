import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { translateReport, translationStrings } from "../shared/report-language.js";
import { runReportTranslation } from "../worker/routes/report-translation.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

const report = {
  findings: [
    {
      title: "Missing title",
      why: "Titles name the page.",
      fix: "Add a title.",
      evidence: "https://a.example/ has none"
    },
    {
      title: "Missing title",
      why: "Titles name the page.",
      fix: "Add a title.",
      evidence: "https://a.example/b has none"
    }
  ],
  repairPlan: [{ title: "Missing title", fix: "Add a title.", acceptance: "Rerun shows a title." }]
};

test("each distinct sentence is translated once and evidence stays as found", () => {
  assert.deepEqual(translationStrings(report), [
    "Missing title",
    "Titles name the page.",
    "Add a title.",
    "Rerun shows a title."
  ]);
  const shown = translateReport(report, { "Missing title": "Falta el título", "Add a title.": "Añade un título." });
  assert.equal(shown.findings[1].title, "Falta el título");
  assert.equal(shown.findings[1].why, "Titles name the page.");
  assert.equal(shown.findings[1].evidence, "https://a.example/b has none");
  assert.equal(shown.repairPlan[0].fix, "Añade un título.");
  assert.equal(translateReport(report, null), report);
});

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "acme-report-0002";
const now = () => new Date().toISOString();

function world({ paid }) {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: "https://a.example/",
    origin: "https://a.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://a.example/", ...report }),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "a.example",
    expires_at: new Date(Date.now() + 86_400_000 * 30).toISOString()
  });
  if (paid) {
    db.insert("fix_requests", {
      id: "fr-1",
      report_id: REPORT_ID,
      owner_email: OWNER,
      target_url: "https://a.example/",
      target_host: "a.example",
      status: "delivered",
      paid_at: now(),
      created_at: now(),
      updated_at: now()
    });
  }
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "key" };
  const request = (method) =>
    new Request(`${ORIGIN}/api/reports/${REPORT_ID}/translations/es`, {
      method,
      headers: { cookie: `sfk_beta_session=${token}` }
    });
  return { env, request };
}

const translator = (reply) => {
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const strings = JSON.parse(body.messages[0].content.split("\n").at(-1));
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ translations: reply(strings) }) }]
    });
  };
  return { calls, fetcher };
};

test("paying owners get a cached Spanish report; unpaid owners are told what unlocks it", async () => {
  const unpaid = world({ paid: false });
  assert.equal((await runReportTranslation(unpaid.request("POST"), unpaid.env)).status, 402);
  const locked = await (await app.fetch(unpaid.request("GET"), unpaid.env, ctx)).json();
  assert.equal(locked.locked, true);

  const paid = world({ paid: true });
  const { calls, fetcher } = translator((strings) => strings.map((text) => `ES ${text}`));
  const response = await runReportTranslation(paid.request("POST"), paid.env, { fetcher });
  assert.equal(response.status, 200);
  const view = await response.json();
  assert.equal(view.dictionary["Add a title."], "ES Add a title.");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].output_config.format.type, "json_schema");
  const again = await (await app.fetch(paid.request("GET"), paid.env, ctx)).json();
  assert.equal(again.dictionary["Missing title"], "ES Missing title");
  assert.equal((await runReportTranslation(paid.request("POST"), paid.env, { fetcher })).status, 409);
  assert.equal(calls.length, 1);
});

test("a reply with the wrong number of strings is not shown and can be retried", async () => {
  const paid = world({ paid: true });
  const broken = translator((strings) => strings.slice(1));
  assert.equal((await runReportTranslation(paid.request("POST"), paid.env, { fetcher: broken.fetcher })).status, 502);
  const fixed = translator((strings) => strings.map((text) => `ES ${text}`));
  assert.equal((await runReportTranslation(paid.request("POST"), paid.env, { fetcher: fixed.fetcher })).status, 200);
});
