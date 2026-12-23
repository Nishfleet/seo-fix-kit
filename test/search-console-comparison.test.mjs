import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { searchDataDateRanges } from "../shared/search-data.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";

async function connectedEnv({ status = "active" } = {}) {
  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url")
  };
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  if (status !== "active") env.WAITLIST_DB.sqlite.exec(`UPDATE google_connections SET status = '${status}'`);
  const now = new Date().toISOString();
  env.WAITLIST_DB.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: now,
    updated_at: now
  });
  return env;
}

async function auditWith(env, { previousFails }) {
  const { searchDataForAudit } = await import("../worker/lib/google.js");
  const previousStart = searchDataDateRanges(new Date()).previous.startDate;
  const reply = (value, status = 200) =>
    new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.endsWith("/webmasters/v3/sites"))
      return reply({ siteEntry: [{ siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" }] });
    if (href.includes("/searchAnalytics/query")) {
      const body = JSON.parse(String(init.body || "{}"));
      if (body.scope === "GENERATIVE_AI") return reply({ rows: [] });
      const previous = body.startDate === previousStart;
      if (previous && previousFails) return reply({ error: { message: "Quota exceeded" } }, 429);
      const clicks = previous ? 40 : 50;
      if (body.dimensions?.join() === "query,page")
        return reply({ rows: [{ keys: ["blue widgets", "https://example.com/widgets"], clicks, impressions: 900 }] });
      if (body.dimensions?.join() === "page")
        return reply({ rows: [{ keys: ["https://example.com/widgets"], clicks, impressions: 900 }] });
      return reply({ rows: [] });
    }
    return reply({});
  };
  try {
    return await searchDataForAudit(env, {
      owner_email: OWNER,
      target_url: "https://example.com/",
      access_mode: "paid"
    });
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("a failing previous-period Search Console query gives no change figures and a warning, not growth from 0", async () => {
  const data = await auditWith(await connectedEnv(), { previousFails: true });
  const performance = data.searchPerformance;
  assert.equal(performance.totals.clicks, 50);
  assert.equal(performance.totals.previousClicks, null);
  assert.equal(performance.previousRange, null);
  assert.equal(performance.pages[0].previousClicks, null);
  assert.equal(data.keywordRows[0].previousClicks, null);
  assert.deepEqual(data.searchOpportunities?.breakouts || [], [], "no query is a breakout against an unknown period");
  assert.ok(data.warnings.some((warning) => /no change figures/.test(warning)));
});

test("with the previous period read, the change figures are the real ones", async () => {
  const data = await auditWith(await connectedEnv(), { previousFails: false });
  assert.equal(data.searchPerformance.totals.previousClicks, 40);
  assert.equal(data.keywordRows[0].previousClicks, 40);
  assert.ok(!data.warnings.some((warning) => /no change figures/.test(warning)));
});

test("an audit on a Google connection that needs reconnecting says so", async () => {
  const data = await auditWith(await connectedEnv({ status: "needs_reconnect" }), { previousFails: false });
  assert.equal(data.searchPerformance, null);
  assert.ok(data.warnings.some((warning) => /Google needs reconnecting on the Sites page/.test(warning)));
});
