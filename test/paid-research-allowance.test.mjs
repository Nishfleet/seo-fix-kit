import assert from "node:assert/strict";
import test from "node:test";
import { keywordResearch } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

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
