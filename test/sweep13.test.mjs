import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { hasPaidFixPackForReport } from "../worker/lib/paid-features.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "buyer@example.com";

async function fixRequest(db, { reportId, finalReportId = null, paidAt, status = "paid" }) {
  await db
    .prepare(
      `INSERT INTO fix_requests (id, report_id, final_report_id, owner_email, target_url, target_host, status, paid_at,
        created_at, updated_at) VALUES (?, ?, ?, ?, 'https://shop.example.com/', 'shop.example.com', ?, ?, ?, ?)`
    )
    .bind(crypto.randomUUID(), reportId, finalReportId, OWNER, status, paidAt, paidAt, paidAt)
    .run();
}

async function auditJob(db, { reportId, createdAt, host = "shop.example.com" }) {
  await db
    .prepare(
      `INSERT INTO audit_jobs (id, report_id, owner_email, target_url, target_host, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'completed', ?, ?)`
    )
    .bind(crypto.randomUUID(), reportId, OWNER, `https://${host}/`, host, createdAt, createdAt)
    .run();
}

test("a Fix Pack unlocks its own report, the delivered rerun and reruns inside 30 days", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  await fixRequest(db, { reportId: "r-before", finalReportId: "r-final", paidAt: "2026-12-01T10:00:00.000Z" });
  await auditJob(db, { reportId: "r-rerun", createdAt: "2026-12-04T10:00:00.000Z" });
  await auditJob(db, { reportId: "r-late", createdAt: "2027-01-05T10:00:00.000Z" });
  await auditJob(db, { reportId: "r-earlier", createdAt: "2026-11-20T10:00:00.000Z" });
  await auditJob(db, { reportId: "r-other", createdAt: "2026-12-04T10:00:00.000Z", host: "other.example.com" });

  assert.equal(await hasPaidFixPackForReport(env, OWNER, "r-before"), true);
  assert.equal(await hasPaidFixPackForReport(env, OWNER, "r-final"), true);
  assert.equal(await hasPaidFixPackForReport(env, OWNER, "r-rerun"), true);
  assert.equal(await hasPaidFixPackForReport(env, OWNER, "r-late"), false);
  assert.equal(await hasPaidFixPackForReport(env, OWNER, "r-earlier"), false);
  assert.equal(await hasPaidFixPackForReport(env, OWNER, "r-other"), false);
  assert.equal(await hasPaidFixPackForReport(env, "someone@example.com", "r-final"), false);
});

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.21", "user-agent": "sweep13-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text, headers: response.headers };
}

test("with teaser reports on, inviting teammates needs a paid plan", async () => {
  const sent = [];
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_TEASER_REPORTS: "true",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}` };
      }
    }
  };
  await call(env, "/api/access/request", { method: "POST", body: { email: OWNER } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const verified = await call(env, "/api/access/verify", { method: "POST", body: { token } });
  const cookie = verified.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session="))
    .split(";")[0];

  const blocked = await call(env, "/api/team/members", {
    method: "POST",
    cookie,
    body: { email: "mate@example.com", role: "editor" }
  });
  assert.equal(blocked.status, 402, blocked.text);
  assert.equal(blocked.json.code, "PLAN_REQUIRED");

  await fixRequest(db, { reportId: "r-paid", paidAt: "2026-12-01T10:00:00.000Z" });
  const allowed = await call(env, "/api/team/members", {
    method: "POST",
    cookie,
    body: { email: "mate@example.com", role: "editor" }
  });
  assert.equal(allowed.status < 300, true, allowed.text);
});
