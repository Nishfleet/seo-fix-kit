import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  filterKeywordRows,
  markTrackedRows,
  planTrackSelection,
  trackSelectionMessage,
  trackedKeywordSet
} from "../shared/keyword-table.js";
import { addRankKeywords } from "../worker/lib/rank-keywords.js";
import { postKeywordResearch } from "../worker/routes/research.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const REPORT = "3f2b8c1e-4d5a-4b6c-8e7f-9a0b1c2d3e4f";

const rows = [
  { keyword: "best running shoes", monthly: 9000 },
  { keyword: "running shoes price", monthly: 1200 },
  { keyword: "how to clean running shoes", monthly: 800 },
  { keyword: "free running plan", monthly: null }
];

test("marks tracked rows, normalising case and spacing, and hides them on request", () => {
  const tracked = trackedKeywordSet([{ keyword: "best running shoes" }, "Running Shoes  Price"]);
  const marked = markTrackedRows(rows, tracked);
  assert.deepEqual(
    marked.map((row) => row.tracked),
    [true, true, false, false]
  );
  assert.equal(rows[0].tracked, undefined, "does not change the rows it was given");
  assert.deepEqual(
    filterKeywordRows(marked, { hideTracked: true }).map((row) => row.keyword),
    ["how to clean running shoes", "free running plan"]
  );
  assert.equal(filterKeywordRows(marked, { hideTracked: false }).length, rows.length);
});

test("plans a track selection within the plan's cap, in the order picked", () => {
  const saved = [{ keyword: "a" }, { keyword: "b" }];
  assert.deepEqual(planTrackSelection(["B", "c", "d", "c", "", "e"], saved, 4), {
    add: ["c", "d"],
    skipped: ["e"],
    already: 1,
    room: 2
  });
  assert.deepEqual(planTrackSelection(["c"], saved, 2), { add: [], skipped: ["c"], already: 0, room: 0 });
  assert.deepEqual(planTrackSelection(["c"], saved, 0).add, []);
  assert.deepEqual(planTrackSelection(["c", "d"], [], 10).add, ["c", "d"]);
});

test("explains what was added, already tracked and left out by the cap", () => {
  assert.equal(
    trackSelectionMessage({ added: 2, skipped: 1, already: 1, cap: 4 }),
    "Added 2 keywords to tracking, checked from your next audit. 1 keyword was already tracked. Your plan tracks up to 4 keywords for this site, so 1 keyword wasn’t added. Remove some under Your keywords in the Google rankings panel to make room."
  );
  assert.equal(trackSelectionMessage({ added: 1 }), "Added 1 keyword to tracking, checked from your next audit.");
  assert.equal(trackSelectionMessage({ already: 3 }), "3 keywords were already tracked.");
});

test("keyword research rows say which keywords the site already tracks", async () => {
  const db = createTestD1();
  const token = "t".repeat(64);
  const stamp = "2026-12-01T00:00:00Z";
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: stamp,
    expires_at: "2099-01-01T00:00:00.000Z",
    last_seen_at: stamp,
    access_mode: "self-serve"
  });
  db.insert("audit_reports", {
    id: REPORT,
    url: "https://shop.example.com/",
    origin: "https://shop.example.com",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://shop.example.com/" }),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "shop.example.com"
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  const env = { WAITLIST_DB: db, DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };
  await addRankKeywords(env, OWNER, "example.com", ["CRM pricing"]);
  const item = (keyword) => ({ keyword, keyword_info: { search_volume: 100, cpc: 1 } });
  const fetcher = async () =>
    Response.json({ tasks: [{ status_code: 20000, result: [{ items: [item("crm pricing"), item("crm demo")] }] }] });
  const response = await postKeywordResearch(
    new Request(`https://seofixkit.com/api/reports/${REPORT}/keyword-research`, {
      method: "POST",
      headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
      body: JSON.stringify({ mode: "suggestions", seed: "crm", country: "US" })
    }),
    env,
    { fetcher }
  );
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.deepEqual(Object.fromEntries(body.research.keywords.map((row) => [row.keyword, row.tracked])), {
    "crm pricing": true,
    "crm demo": false
  });
});
