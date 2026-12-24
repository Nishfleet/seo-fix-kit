import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { saveGoogleConnection } from "../worker/lib/google.js";
import { runTrafficAlerts } from "../worker/lib/traffic-alerts.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const NOW = Date.parse("2026-12-04T18:00:00.000Z");

async function agencyWithSites(count) {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  };
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "agency@gmail.example"
  });
  const stamp = "2026-11-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "ent",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  for (let index = 0; index < count; index += 1)
    db.insert("google_site_links", {
      owner_email: OWNER,
      target_host: `client-${index}.example`,
      gsc_site_url: `sc-domain:client-${index}.example`,
      updated_at: stamp
    });
  return { db, env };
}

function slowGoogle(t) {
  const seen = { inFlight: 0, most: 0, tokens: 0 };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const href = String(input instanceof Request ? input.url : input);
    if (href.startsWith("https://oauth2.googleapis.com/token")) {
      seen.tokens += 1;
      return Response.json({ access_token: "ya29", expires_in: 3599 });
    }
    if (href.startsWith("https://cloudflare-dns.com/")) return Response.json({ Answer: [] });
    seen.inFlight += 1;
    seen.most = Math.max(seen.most, seen.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 2));
    seen.inFlight -= 1;
    return Response.json({ rows: [] });
  };
  t.after(() => (globalThis.fetch = realFetch));
  return seen;
}

test("one tick checks 60 paid sites, four at a time, and leaves the rest for the next tick", async (t) => {
  const { db, env } = await agencyWithSites(70);
  const google = slowGoogle(t);
  const outcomes = await runTrafficAlerts(env, NOW);
  assert.equal(outcomes.length, 60);
  assert.equal(db.rows("SELECT site FROM traffic_alerts").length, 60);
  assert.ok(google.most > 1 && google.most <= 4 * 2, `sites ran side by side (${google.most} Google calls at once)`);
  assert.equal(google.tokens, 1, "one owner's sites share one access token");
  assert.equal((await runTrafficAlerts(env, NOW)).length, 10, "the next tick picks up the 10 left over");
  assert.deepEqual(await runTrafficAlerts(env, NOW), [], "every site is done for the day");
});

test("no new site starts once the tick's time budget is spent", async (t) => {
  const { db, env } = await agencyWithSites(10);
  slowGoogle(t);
  assert.deepEqual(await runTrafficAlerts(env, NOW, { budgetMs: 0 }), []);
  assert.equal(db.rows("SELECT site FROM traffic_alerts").length, 0, "unstarted sites stay due");
});
