import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGlobalVolume } from "../shared/research-data.js";
import { globalVolumes } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const payload = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });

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

function proEnv() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  return { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
}

const who = { ownerEmail: "pro@x.co", accessMode: "" };
const now = Date.parse("2026-12-07T18:00:00Z");

test("global volume keeps the biggest 10 countries, largest first", () => {
  const countries = Array.from({ length: 12 }, (_, index) => ({
    country_iso_code: `c${String.fromCharCode(97 + index)}`,
    search_volume: index * 10,
    percentage: index
  }));
  const [row] = parseGlobalVolume(payload([{ keyword: "CRM", search_volume: 660, country_distribution: countries }]));
  assert.equal(row.keyword, "crm");
  assert.equal(row.global, 660);
  assert.equal(row.countries.length, 10);
  assert.deepEqual(row.countries[0], { country: "CL", monthly: 110, share: 11 });
  assert.deepEqual(parseGlobalVolume(null), []);
});

test("only keywords not seen in 30 days are bought, in one call, and short ones are left out", async () => {
  const env = proEnv();
  const calls = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    calls.push([String(url).split("/v3")[1], task.keywords]);
    return Response.json(
      payload(
        task.keywords.map((keyword) => ({
          keyword,
          search_volume: keyword.length * 100,
          country_distribution: [{ country_iso_code: "us", search_volume: 50, percentage: 50 }]
        }))
      )
    );
  };
  const first = await globalVolumes(env, who, { keywords: ["CRM tools", "crm", "ai"] }, { fetcher, now });
  assert.deepEqual(calls, [["/keywords_data/clickstream_data/global_search_volume/live", ["crm", "crm tools"]]]);
  assert.deepEqual(
    first.keywords.map((row) => [row.keyword, row.global, row.countries[0].country]),
    [
      ["crm tools", 900, "US"],
      ["crm", 300, "US"]
    ]
  );
  assert.deepEqual(first.skipped, ["ai"]);
  const second = await globalVolumes(env, who, { keywords: ["crm", "hubspot"] }, { fetcher, now: now + 1000 });
  assert.deepEqual(calls[1][1], ["hubspot"]);
  assert.equal(second.bought, 1);
  const third = await globalVolumes(env, who, { keywords: ["crm", "hubspot"] }, { fetcher, now: now + 2000 });
  assert.equal(calls.length, 2);
  assert.equal(third.cached, true);
});
