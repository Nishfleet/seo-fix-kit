import assert from "node:assert/strict";
import { test } from "node:test";
import { bulkCostUsd, parseBulkDomains } from "../shared/research-data.js";
import { bulkDomains } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const wrap = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });

function memoryBucket() {
  const objects = new Map();
  return {
    objects,
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    },
    async delete(key) {
      objects.delete(key);
    }
  };
}

function proEnv(now) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: new Date(now - 86_400_000).toISOString(),
    updated_at: new Date(now - 86_400_000).toISOString()
  });
  return { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", WAITLIST_DB: db, REPORTS: memoryBucket() };
}

const answers = {
  bulk_ranks: [
    { target: "a.com", rank: 41 },
    { target: "b.com", rank: 7 }
  ],
  bulk_referring_domains: [{ target: "a.com", referring_domains: 900, referring_main_domains: 700 }],
  bulk_traffic_estimation: [{ target: "b.com", metrics: { organic: { etv: 1234.6, count: 88 } } }]
};

test("bulk rows keep every asked domain in order and leave unknown figures empty", () => {
  const rows = parseBulkDomains(["a.com", "b.com"], {
    ranks: wrap(answers.bulk_ranks),
    referring: wrap(answers.bulk_referring_domains),
    traffic: wrap(answers.bulk_traffic_estimation)
  });
  assert.deepEqual(rows, [
    {
      domain: "a.com",
      rank: 41,
      referringDomains: 900,
      referringMainDomains: 700,
      organicTraffic: null,
      organicKeywords: null
    },
    {
      domain: "b.com",
      rank: 7,
      referringDomains: null,
      referringMainDomains: null,
      organicTraffic: 1235,
      organicKeywords: 88
    }
  ]);
  assert.ok(bulkCostUsd(200) < 0.1);
});

test("comparing domains is three paid calls, cached a week, and a failed call is refunded and retried next time", async () => {
  const now = Date.parse("2026-12-06T10:00:00Z");
  const env = proEnv(now);
  const posted = [];
  let failTraffic = true;
  const fetcher = async (url, init) => {
    const name = String(url).split("/").at(-2);
    posted.push({ name, task: JSON.parse(String(init.body))[0] });
    if (name === "bulk_traffic_estimation" && failTraffic) return Response.json({ tasks: [{ status_code: 50000 }] });
    return Response.json(wrap(answers[name]));
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const first = await bulkDomains(env, who, { targets: ["b.com", "a.com"], market: "US" }, { fetcher, now });
  assert.equal(posted.length, 3);
  assert.deepEqual(posted[0].task.targets, ["a.com", "b.com"]);
  assert.deepEqual(first.missing, ["organicTraffic"]);
  assert.equal(first.rows[0].rank, 41);
  failTraffic = false;
  const second = await bulkDomains(env, who, { targets: ["a.com", "b.com"], market: "US" }, { fetcher, now });
  assert.equal(posted.length, 6);
  assert.deepEqual(second.missing, []);
  const third = await bulkDomains(
    env,
    who,
    { targets: ["a.com", "b.com"], market: "US" },
    { fetcher, now: now + 3_600_000 }
  );
  assert.equal(third.cached, true);
  assert.equal(posted.length, 6);
  const spend = await env.WAITLIST_DB.prepare("SELECT usd, calls FROM vendor_spend WHERE owner_email = ?")
    .bind("pro@x.co")
    .first();
  assert.ok(Math.abs(spend.usd - (bulkCostUsd(2) * 2 - (0.01 + 0.0001 * 2))) < 1e-6);
});
