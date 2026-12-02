import assert from "node:assert/strict";
import test from "node:test";
import { deliverFixPacksForReport } from "../worker/lib/fix-pack-delivery.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const HOST = "shop.example";
const PAID_AT = "2026-11-20T10:00:00.000Z";
const ORIGIN = "https://seofixkit.com";

function seedReport(db, id, { score, findings, createdAt, owner = OWNER, host = HOST }) {
  db.insert("audit_reports", {
    id,
    url: `https://${host}/`,
    origin: `https://${host}`,
    score,
    summary_json: JSON.stringify({ totalFindings: findings }),
    report_json: JSON.stringify({ score, summary: { totalFindings: findings } }),
    created_at: createdAt,
    updated_at: createdAt,
    owner_email: owner,
    owner_session_hash: "session-hash",
    target_host: host,
    expires_at: "2027-12-01T00:00:00.000Z"
  });
}

function seedFixPack(db, { id = "fix-1", status = "paid", paidAt = PAID_AT } = {}) {
  seedReport(db, "shop-example-before", { score: 52, findings: 18, createdAt: "2026-11-19T10:00:00.000Z" });
  db.insert("fix_requests", {
    id,
    report_id: "shop-example-before",
    owner_email: OWNER,
    target_url: `https://${HOST}/`,
    target_host: HOST,
    score: 52,
    issue_count: 18,
    status,
    payment_id: `pay-${id}`,
    paid_at: paidAt,
    created_at: paidAt,
    updated_at: paidAt
  });
}

function world() {
  const db = createTestD1();
  return { db, env: { WAITLIST_DB: db } };
}

test("a re-audit that shows the fixes landed delivers the Fix Pack with before-and-after proof", async () => {
  const { db, env } = world();
  seedFixPack(db);
  seedReport(db, "shop-example-after", { score: 81, findings: 6, createdAt: "2026-11-24T10:00:00.000Z" });

  const [result] = await deliverFixPacksForReport(
    env,
    { id: "shop-example-after", owner_email: OWNER, target_host: HOST },
    ORIGIN
  );

  assert.equal(result.status, "delivered");
  const [row] = db.rows("SELECT * FROM fix_requests WHERE id = 'fix-1'");
  assert.equal(row.status, "delivered");
  assert.equal(row.final_report_id, "shop-example-after");
  assert.equal(row.delivery_url, `${ORIGIN}/beta/reports/shop-example-after`);
  assert.match(row.customer_note, /scored 81, up from 52, with 12 findings fixed and 6 left/);
  const proof = JSON.parse(row.before_after_summary_json);
  assert.deepEqual([proof.beforeScore, proof.afterScore, proof.beforeFindings, proof.afterFindings], [52, 81, 18, 6]);
  assert.ok(row.delivered_at);
  const events = db.rows("SELECT event, actor_type, to_status FROM fix_request_events WHERE fix_request_id = 'fix-1'");
  assert.deepEqual(events, [{ event: "auto_delivered", actor_type: "system", to_status: "delivered" }]);
  const emails = db.rows("SELECT event, recipient_type FROM fix_request_notifications WHERE fix_request_id = 'fix-1'");
  assert.ok(emails.some((email) => email.event === "delivery_ready" && email.recipient_type === "owner"));
});

test("unpaid, refunded and disputed Fix Packs are never delivered", async () => {
  for (const status of ["checkout_created", "refunded", "disputed"]) {
    const { db, env } = world();
    seedFixPack(db, { status });
    seedReport(db, "shop-example-after", { score: 90, findings: 1, createdAt: "2026-11-24T10:00:00.000Z" });
    assert.deepEqual(
      await deliverFixPacksForReport(env, { id: "shop-example-after", owner_email: OWNER, target_host: HOST }, ORIGIN),
      []
    );
    assert.equal(db.rows("SELECT status FROM fix_requests")[0].status, status);
  }
});
