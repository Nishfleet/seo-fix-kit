import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { shopifyOAuthHmacMessage } from "../shared/fix-apply/shopify.js";
import { app } from "../worker/index.js";
import { loadConnection } from "../worker/lib/fix-connections.js";
import { hmacSha256Hex } from "../worker/lib/secret-box.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const SHOP = "acme.myshopify.com";
const SECRET = "shpss_test_secret";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function fakeShopify(shopEmail) {
  const tokenCalls = [];
  let issued = 0;
  const handler = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname !== SHOP) throw new Error(`Unexpected fetch to ${url}`);
    if (url.pathname === "/admin/oauth/access_token") {
      const body = JSON.parse(init.body);
      tokenCalls.push(body);
      issued += 1;
      return Response.json({
        access_token: `shpat_${issued}`,
        scope: "write_products,write_content,write_online_store_pages",
        expires_in: 3600,
        refresh_token: `shprt_${issued}`,
        refresh_token_expires_in: 7776000
      });
    }
    if (url.pathname.endsWith("/graphql.json")) {
      return Response.json({
        data: {
          shop: {
            name: "Acme",
            email: shopEmail,
            myshopifyDomain: SHOP,
            primaryDomain: { host: "acme-widgets.example" }
          }
        }
      });
    }
    return new Response("{}", { status: 404 });
  };
  return { handler, tokenCalls };
}

async function signed(params) {
  const query = new URLSearchParams(params);
  query.set("hmac", await hmacSha256Hex(SECRET, shopifyOAuthHmacMessage(query.toString())));
  return query.toString();
}

function world(t, shopEmail = "owner@acme.example") {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    SHOPIFY_API_KEY: "shopify-client-id",
    SHOPIFY_API_SECRET: SECRET
  };
  const shopify = fakeShopify(shopEmail);
  const original = globalThis.fetch;
  globalThis.fetch = shopify.handler;
  t.after(() => {
    globalThis.fetch = original;
  });
  const get = (path, cookie = "") =>
    app.fetch(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx);
  async function install() {
    const launch = await get(
      `/shopify?${await signed({ shop: SHOP, timestamp: String(Math.floor(Date.now() / 1000)) })}`
    );
    assert.equal(launch.status, 302);
    const authorize = new URL(launch.headers.get("location"));
    assert.equal(authorize.origin + authorize.pathname, `https://${SHOP}/admin/oauth/authorize`);
    assert.equal(authorize.searchParams.get("redirect_uri"), `${ORIGIN}/api/shopify/callback`);
    const cookie = launch.headers.get("set-cookie").match(/sfk_shopify_install=[^;]+/)[0];
    const query = await signed({
      code: "auth-code",
      shop: SHOP,
      state: authorize.searchParams.get("state"),
      timestamp: String(Math.floor(Date.now() / 1000))
    });
    return get(`/api/shopify/callback?${query}`, cookie);
  }
  return { db, env, get, install, shopify };
}

test("installing from Shopify signs in right after OAuth, connects the store and opens its audit", async (t) => {
  const { db, env, get, install, shopify } = world(t);

  assert.equal((await get("/shopify")).headers.get("location"), `${ORIGIN}/shopify-seo-audit`);
  const forged = await get(`/shopify?shop=${SHOP}&timestamp=${Math.floor(Date.now() / 1000)}&hmac=00`);
  assert.equal(forged.status, 400);

  const done = await install();
  assert.equal(done.status, 200);
  const cookies = done.headers.get("set-cookie");
  assert.match(cookies, /sfk_beta_session=[^;]{20,}/);
  assert.match(await done.text(), /url=\/beta\?url=https%3A%2F%2Facme-widgets\.example%2F/);
  assert.equal(shopify.tokenCalls[0].expiring, 1);
  assert.equal(shopify.tokenCalls[0].code, "auth-code");

  const [connection] = db.rows("SELECT * FROM fix_connections");
  assert.equal(connection.owner_email, "owner@acme.example");
  assert.equal(connection.site_host, "acme-widgets.example");
  assert.equal(JSON.parse(connection.meta_json).installedFromShopify, true);
  const loaded = await loadConnection(env, "owner@acme.example", connection.id);
  assert.equal(loaded.credentials.accessToken, "shpat_1");
  assert.equal(loaded.credentials.refreshToken, "shprt_1");

  const reopened = await install();
  assert.match(reopened.headers.get("set-cookie"), /sfk_beta_session=[^;]{20,}/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 1);

  const later = await loadConnection(env, "owner@acme.example", connection.id, Date.now() + 2 * 3600_000);
  const refresh = shopify.tokenCalls.at(-1);
  assert.equal(refresh.grant_type, "refresh_token");
  assert.equal(refresh.refresh_token, "shprt_2");
  assert.equal(later.credentials.accessToken, "shpat_3");
  const again = await loadConnection(env, "owner@acme.example", connection.id, Date.now() + 2 * 3600_000);
  assert.equal(again.credentials.accessToken, "shpat_3");
  assert.equal(shopify.tokenCalls.length, 3);
});

test("a store whose email already has an account must sign in by email link, not by installing", async (t) => {
  const { db, install } = world(t, "agency@example.com");
  db.seed("audit_jobs", {
    id: "job-1",
    owner_email: "agency@example.com",
    target_url: "https://agency.example/",
    target_host: "agency.example",
    status: "done",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  const done = await install();
  assert.equal(done.status, 200);
  assert.doesNotMatch(done.headers.get("set-cookie") || "", /sfk_beta_session=[^;]{20,}/);
  assert.match(await done.text(), /already has an SEO Fix Kit account/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 1);
});
