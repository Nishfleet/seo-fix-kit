import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { POOL_MIN_IMPRESSIONS, poolableTerm } from "../shared/keyword-library.js";
import { poolSearchTerms, setShareSearchTerms, shareSearchTermsOn } from "../worker/lib/keyword-library.js";
import { keywordLibrary, keywordMetrics, keywordResearch } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const payload = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });
const flat = (keyword, volume) => ({ keyword, keyword_info: { search_volume: volume, cpc: 2 } });
const who = { ownerEmail: "pro@x.co", accessMode: "" };
const now = Date.parse("2026-12-06T10:00:00Z");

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

function setup() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  return { db, env: { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db } };
}

const spent = async (db) =>
  (
    await db
      .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ? AND length(month) = 7")
      .bind("pro@x.co")
      .first()
  ).usd;

test("paid lookups fill the library, so later metrics only pay for keywords not seen in 30 days", async () => {
  const { db, env } = setup();
  const asked = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    asked.push(task.keywords || task.keyword);
    if (String(url).includes("keyword_overview")) return Response.json(payload(task.keywords.map((k) => flat(k, 50))));
    return Response.json(payload([flat("crm pricing", 300), flat("crm for startups", 90)]));
  };
  await keywordResearch(env, who, { mode: "suggestions", seed: "crm", market: "US" }, { fetcher, now });
  const metrics = await keywordMetrics(
    env,
    who,
    { keywords: ["CRM pricing", "crm demo"], market: "US" },
    { fetcher, now: now + 1000 }
  );
  assert.deepEqual(asked, ["crm", ["crm demo"]]);
  assert.equal(metrics.fromLibrary, 1);
  assert.deepEqual(
    metrics.keywords.map((row) => [row.keyword, row.monthly, row.clickValue]),
    [
      ["crm pricing", 300, 600],
      ["crm demo", 50, 100]
    ]
  );
  const allKnown = await keywordMetrics(
    env,
    who,
    { keywords: ["crm demo", "crm pricing"], market: "US" },
    { fetcher, now }
  );
  assert.equal(allKnown.fromLibrary, 2);
  assert.equal(asked.length, 2, "nothing new is bought when every keyword is in the library");
  assert.ok(Math.abs((await spent(db)) - (0.024 + 0.0101)) < 1e-9);

  const library = await keywordLibrary(env, who, { seed: "crm", market: "US" }, { now });
  assert.deepEqual(
    library.keywords.map((row) => row.keyword),
    ["crm pricing", "crm for startups", "crm demo"]
  );
  assert.ok(Math.abs((await spent(db)) - (0.024 + 0.0101)) < 1e-9, "the library is free");
  await assert.rejects(
    keywordLibrary(env, { ownerEmail: "free@x.co", accessMode: "" }, { seed: "crm", market: "US" }, { now }),
    (error) => error.status === 402
  );
  assert.equal((await keywordLibrary(env, who, { seed: "crm", market: "GB" }, { now })).keywords.length, 0);
  assert.equal((await keywordLibrary(env, who, { seed: "%", market: "US" }, { now })).keywords.length, 0);
});

test("search terms are pooled only after opt-in, show once 3 sites report them, and leave with the owner", async () => {
  const { db, env } = setup();
  const rows = [
    { query: "best crm for dentists", impressions: 120, clicks: 4 },
    { query: "acme crm login", impressions: 900, clicks: 80 },
    { query: "crm for jane@x.co", impressions: 50, clicks: 0 },
    { query: "crm invoice 123456", impressions: 50, clicks: 0 },
    { query: "crm rare query", impressions: POOL_MIN_IMPRESSIONS - 1, clicks: 0 }
  ];
  const pool = (ownerEmail, host) => poolSearchTerms(env, { ownerEmail, host, market: "US", rows, now });
  assert.equal(await pool("a@x.co", "acme.com"), 0, "nothing is shared before opt-in");
  for (const owner of ["a@x.co", "b@x.co", "c@x.co"]) await setShareSearchTerms(env, owner, true);
  assert.equal(await shareSearchTermsOn(env, "a@x.co"), true);
  assert.equal(await pool("a@x.co", "acme.com"), 1, "branded, personal, numeric and rare terms are left out");
  assert.equal(await pool("b@x.co", "beta.io"), 2);
  const library = () => keywordLibrary(env, who, { seed: "crm", market: "US" }, { now });
  assert.equal((await library()).keywords.length, 0, "2 sites is not enough to show a term");
  await pool("c@x.co", "gamma.dev");
  const shown = (await library()).keywords;
  assert.deepEqual(
    shown.map((row) => [row.keyword, row.searchConsole.sites, row.searchConsole.impressions]),
    [["best crm for dentists", 3, 360]]
  );
  const stored = await db.prepare("SELECT * FROM search_term_pool").all();
  const names = ["a@x.co", "b@x.co", "c@x.co", "acme.com", "beta.io", "gamma.dev"];
  assert.ok(stored.results.every((row) => names.every((name) => !JSON.stringify(row).includes(name))));
  await setShareSearchTerms(env, "c@x.co", false);
  assert.equal((await library()).keywords.length, 0, "turning sharing off removes that owner's terms");
});

test("pooled terms never carry an email, a link or a long number", () => {
  fc.assert(
    fc.property(
      fc.string({ maxLength: 30 }),
      fc.constantFrom("@", "https://x", "www.", "12345", "/"),
      fc.string({ maxLength: 30 }),
      (before, risky, after) => !poolableTerm(`${before}${risky}${after}`.toLowerCase(), { impressions: 1000 })
    )
  );
});
