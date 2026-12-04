import assert from "node:assert/strict";
import test from "node:test";
import { webRiskForAudit } from "../worker/lib/web-risk.js";
import { webRiskFindings } from "../shared/entity-rules.js";
import { createTestD1 } from "./support/d1.mjs";

test("Web Risk is checked once per paid audit with a key, and a listed site gets a critical finding", async () => {
  const db = createTestD1();
  const row = { owner_email: "pro@acme.dev", target_url: "https://busy.dev/blog/post", access_mode: "self-serve" };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return Response.json({ threat: { threatTypes: ["SOCIAL_ENGINEERING"], expireTime: "2026-12-05T00:00:00Z" } });
  };
  assert.equal(await webRiskForAudit({ WAITLIST_DB: db }, row, { fetchImpl }), null, "no key, no call");
  const env = { WAITLIST_DB: db, GOOGLE_WEB_RISK_API_KEY: "k" };
  assert.equal(await webRiskForAudit(env, row, { fetchImpl }), null, "no paid plan, no call");
  assert.equal(calls.length, 0);

  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@acme.dev",
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const result = await webRiskForAudit(env, row, { fetchImpl });
  assert.deepEqual(result, { checked: true, url: "https://busy.dev/", threats: ["SOCIAL_ENGINEERING"] });
  const called = new URL(calls[0]);
  assert.equal(called.origin + called.pathname, "https://webrisk.googleapis.com/v1/uris:search");
  assert.equal(called.searchParams.get("uri"), "https://busy.dev/");
  assert.deepEqual(called.searchParams.getAll("threatTypes"), ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"]);

  const [finding] = webRiskFindings(result);
  assert.equal(finding.severity, "critical");
  assert.match(finding.evidence, /phishing or deceptive content/);
  assert.deepEqual(webRiskFindings({ checked: true, url: "https://busy.dev/", threats: [] }), []);
  assert.deepEqual(webRiskFindings(null), []);
});
