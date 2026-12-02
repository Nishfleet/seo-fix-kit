import assert from "node:assert/strict";
import test from "node:test";
import { deliverFixPacksForReport, rerunPaidFixPacks } from "../worker/lib/fix-pack-delivery.js";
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

test("delivery waits when the re-audit shows no improvement, and never runs twice", async () => {
  const { db, env } = world();
  seedFixPack(db);
  seedReport(db, "shop-example-same", { score: 52, findings: 18, createdAt: "2026-11-23T10:00:00.000Z" });
  seedReport(db, "shop-example-worse", { score: 40, findings: 10, createdAt: "2026-11-23T11:00:00.000Z" });
  seedReport(db, "shop-example-better", { score: 70, findings: 9, createdAt: "2026-11-24T10:00:00.000Z" });

  const report = (id) => ({ id, owner_email: OWNER, target_host: HOST });
  assert.equal((await deliverFixPacksForReport(env, report("shop-example-same"), ORIGIN))[0].status, "waiting");
  assert.equal((await deliverFixPacksForReport(env, report("shop-example-worse"), ORIGIN))[0].status, "waiting");
  assert.equal(db.rows("SELECT status FROM fix_requests")[0].status, "paid");

  assert.equal((await deliverFixPacksForReport(env, report("shop-example-better"), ORIGIN))[0].status, "delivered");
  assert.deepEqual(await deliverFixPacksForReport(env, report("shop-example-better"), ORIGIN), []);
  assert.equal(db.rows("SELECT id FROM fix_request_events WHERE event = 'auto_delivered'").length, 1);
});

test("reports from before payment, another site or another customer never deliver", async () => {
  const { db, env } = world();
  seedFixPack(db);
  seedReport(db, "shop-example-early", { score: 90, findings: 1, createdAt: "2026-11-19T12:00:00.000Z" });
  seedReport(db, "shop-example-other-host", {
    score: 90,
    findings: 1,
    createdAt: "2026-11-24T10:00:00.000Z",
    host: "other.example"
  });
  seedReport(db, "shop-example-other-owner", {
    score: 90,
    findings: 1,
    createdAt: "2026-11-24T10:00:00.000Z",
    owner: "someone@example.com"
  });

  const early = await deliverFixPacksForReport(
    env,
    { id: "shop-example-early", owner_email: OWNER, target_host: HOST },
    ORIGIN
  );
  assert.equal(early[0].status, "skipped");
  assert.deepEqual(
    await deliverFixPacksForReport(
      env,
      { id: "shop-example-other-host", owner_email: OWNER, target_host: "other.example" },
      ORIGIN
    ),
    []
  );
  const crossed = await deliverFixPacksForReport(
    env,
    { id: "shop-example-other-owner", owner_email: OWNER, target_host: HOST },
    ORIGIN
  );
  assert.equal(crossed[0].status, "skipped");
  assert.equal(db.rows("SELECT status FROM fix_requests")[0].status, "paid");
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

test("paid Fix Packs get a re-audit every 3 days for 30 days until delivered", async () => {
  const { db, env } = world();
  seedFixPack(db);
  const started = [];
  const startAudit = async (fixRequest) => {
    const at = currentNow;
    db.insert("audit_jobs", {
      id: `job-${started.length}`,
      owner_email: fixRequest.owner_email,
      target_url: fixRequest.target_url,
      target_host: fixRequest.target_host,
      status: "completed",
      created_at: at,
      updated_at: at
    });
    started.push(at);
    return { id: `job-${started.length}` };
  };
  let currentNow = "";
  const tick = async (now) => {
    currentNow = now;
    return rerunPaidFixPacks(env, { now, startAudit });
  };

  assert.equal((await tick("2026-11-22T10:00:00.000Z")).length, 0, "too soon after payment");
  assert.equal((await tick("2026-11-23T10:00:01.000Z")).length, 1, "3 days after payment");
  assert.equal((await tick("2026-11-23T10:15:00.000Z")).length, 0, "not again in the next tick");
  assert.equal((await tick("2026-11-25T10:00:00.000Z")).length, 0, "not within 3 days of the last run");
  assert.equal((await tick("2026-11-26T10:00:02.000Z")).length, 1, "3 days after the last run");
  assert.equal((await tick("2026-12-21T10:00:00.000Z")).length, 0, "stops after 30 days");

  db.prepare("UPDATE fix_requests SET status = 'delivered'").bind().run();
  assert.equal((await tick("2026-11-30T10:00:00.000Z")).length, 0, "stops once delivered");
});
