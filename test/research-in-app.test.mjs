import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { getResearchStatus, postKeywordGap, postKeywordMetrics, postSerpResults } from "../worker/routes/research.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const REPORT = "3f2b8c1e-4d5a-4b6c-8e7f-9a0b1c2d3e4f";
const now = () => new Date().toISOString();

function world(url = "https://shop.example.co.uk/") {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: "2099-01-01T00:00:00.000Z",
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("audit_reports", {
    id: REPORT,
    url,
    origin: new URL(url).origin,
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url }),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: new URL(url).hostname
  });
  const env = { WAITLIST_DB: db, DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };
  const call = (handler, suffix, body) =>
    handler(
      new Request(`https://seofixkit.com/api/reports/${REPORT}/${suffix}`, {
        method: body ? "POST" : "GET",
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      env
    );
  return { call };
}

test("the research status names the site's default country and the in-app limits", async () => {
  const { call } = world();
  const body = await (await call(getResearchStatus, "research")).json();
  assert.equal(body.available, true);
  assert.equal(body.country, "GB");
  assert.deepEqual(body.limits, { gapCompetitors: 5, metricsKeywords: 100 });
});

test("keyword gap, list metrics and page-one lookups are reachable from the app and check input first", async () => {
  const { call } = world();
  const noRivals = await call(postKeywordGap, "keyword-gap", { competitors: [] });
  assert.equal(noRivals.status, 400);
  const tooMany = await call(postKeywordGap, "keyword-gap", {
    competitors: ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"]
  });
  assert.equal(tooMany.status, 400);
  assert.match((await tooMany.json()).error, /up to 5/);
  assert.equal((await call(postKeywordMetrics, "keyword-metrics", { keywords: [] })).status, 400);
  assert.equal((await call(postSerpResults, "serp-results", { keyword: "" })).status, 400);
});

test("a request without a session is refused", async () => {
  const response = await postKeywordGap(
    new Request(`https://seofixkit.com/api/reports/${REPORT}/keyword-gap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ competitors: ["a.com"] })
    }),
    { WAITLIST_DB: createTestD1() }
  );
  assert.notEqual(response.status, 200);
});
