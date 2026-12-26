import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/** @param {RegExp} failing the read that errors */
async function summaryWithFailingRead(failing) {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  db.seed("audit_reports", {
    id: "report-1",
    url: "https://shop.example/",
    owner_email: OWNER,
    target_host: "shop.example",
    score: 70,
    summary_json: JSON.stringify({ pagesScanned: 40, home: { toFix: 3, fixNextComplete: true } }),
    report_json: JSON.stringify({ score: 70, findings: [] }),
    created_at: now,
    expires_at: "2099-01-01T00:00:00.000Z"
  });
  db.seed("score_history", {
    owner_email: OWNER,
    report_id: "report-1",
    url: "https://shop.example/",
    target_host: "shop.example",
    score: 70,
    created_at: now
  });
  let failed = 0;
  db.beforeStatement = (sql) => {
    if (!failing.test(sql)) return;
    failed += 1;
    throw new Error("D1_ERROR: internal error");
  };
  const response = await app.fetch(
    new Request("https://seofixkit.com/api/account/summary", { headers: { cookie: `sfk_beta_session=${token}` } }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.ok(failed > 0, "the read under test ran");
  return { status: response.status, body: await response.json() };
}

for (const [name, failing] of [
  ["score history", /FROM score_history/],
  ["audit summaries", /SELECT id, summary_json, counts_due FROM audit_reports/]
]) {
  test(`a failed read of ${name} is a load error, never an account with no audit`, async () => {
    const { status, body } = await summaryWithFailingRead(failing);
    assert.equal(status, 500);
    assert.equal(body.progress, undefined);
  });
}
