import assert from "node:assert/strict";
import test from "node:test";
import { paidPlanKey } from "../worker/lib/spend-budget.js";
import { keywordResearch } from "../worker/lib/paid-research.js";
import { scoreBriefDraft } from "../worker/routes/content-score.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;

function packWorld(paidAt) {
  const db = createTestD1();
  db.seed("fix_requests", {
    id: "fr_1",
    report_id: "rep_1",
    owner_email: "pack@x.co",
    target_url: "https://pack.com/",
    target_host: "pack.com",
    status: "paid",
    is_test: 0,
    paid_at: paidAt
  });
  db.seed("audit_reports", {
    id: "rep_1",
    owner_email: "pack@x.co",
    target_host: "pack.com",
    created_at: paidAt
  });
  return { WAITLIST_DB: db };
}

test("a Fix Pack's report scope only covers paid data for 30 days after purchase", async () => {
  const fresh = packWorld(new Date(Date.now() - 2 * DAY).toISOString());
  assert.equal(await paidPlanKey(fresh, "pack@x.co", "", { reportId: "rep_1" }), "fix_pack");
  assert.equal(await paidPlanKey(fresh, "other@x.co", "", { reportId: "rep_1" }), "");
  const old = packWorld(new Date(Date.now() - 45 * DAY).toISOString());
  assert.equal(await paidPlanKey(old, "pack@x.co", "", { reportId: "rep_1" }), "");
});

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

test("paid research refunds the allowance when the data provider fails", async () => {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const fetcher = async () => Response.json({ tasks: [{ status_code: 50000 }] }, { status: 500 });
  const now = Date.parse("2026-12-05T10:00:00Z");
  await assert.rejects(
    keywordResearch(
      env,
      { ownerEmail: "pro@x.co", accessMode: "" },
      { mode: "related", seed: "crm", market: "US" },
      { fetcher, now }
    )
  );
  const spent = db.rows("SELECT usd FROM vendor_spend").reduce((sum, row) => sum + Number(row.usd || 0), 0);
  assert.equal(spent, 0);
});

test("content brief drafts are capped before scoring", () => {
  const huge = `<p>${"word ".repeat(200_000)}</p>`;
  const brief = { benchmark: { terms: [], sections: [], words: { median: 1000 } } };
  assert.doesNotThrow(() => scoreBriefDraft(brief, { html: huge }));
});
