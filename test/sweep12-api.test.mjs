import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { gscFilterError, gscFilterGroups } from "../worker/routes/search-console-api.js";
import { apiKeyUsageBucket } from "../worker/lib/api-key-caps.js";
import { buildVisualSearch } from "../shared/visual-search.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

test("branded filters and filterLists follow Google's rules and reach the request", () => {
  assert.equal(gscFilterError({ filters: [{ dimension: "brandedClassification", expression: "NON_BRANDED" }] }), "");
  assert.match(
    gscFilterError({ filters: [{ dimension: "brandedClassification", operator: "contains", expression: "BRANDED" }] }),
    /only takes operator equals/
  );
  assert.match(
    gscFilterError({ filters: [{ dimension: "brandedClassification", expression: "brand" }] }),
    /BRANDED or NON_BRANDED/
  );
  assert.match(
    gscFilterError({
      filters: [
        { dimension: "brandedClassification", expression: "BRANDED" },
        { dimension: "query", expression: "shoes" }
      ]
    }),
    /can't combine/
  );
  assert.match(
    gscFilterError({
      filters: [{ dimension: "country", expression: "usa" }],
      filterLists: [{ dimension: "country", expressions: ["deu"] }]
    }),
    /both filters and filterLists/
  );
  assert.deepEqual(
    gscFilterGroups({
      filters: [{ dimension: "brandedClassification", expression: "NON_BRANDED" }],
      filterLists: [
        { dimension: "country", expressions: ["DEU", "aut", "deu"] },
        { dimension: "device", expressions: ["mobile", "TABLET"] }
      ]
    }),
    {
      dimensionFilterGroups: [
        {
          filters: [{ dimension: "brandedClassification", operator: "equals", expression: "NON_BRANDED" }],
          filterLists: [
            { dimension: "country", expressions: ["deu", "aut"] },
            { dimension: "device", expressions: ["MOBILE", "TABLET"] }
          ]
        }
      ]
    }
  );
  assert.deepEqual(gscFilterGroups({}), {});
});

const page = (url, images, missing = 0) => ({
  url,
  finalUrl: url,
  isHtml: true,
  rendered: {
    images: Array.from({ length: images }, () => ({})),
    imagesMissingAlt: Array.from({ length: missing }, () => ({}))
  }
});

test("the Lens card shows on stores and image-heavy sites with their visual search traffic", () => {
  const plain = { pages: [page("https://a.example/", 1), page("https://a.example/about", 2)] };
  assert.equal(
    buildVisualSearch(plain, { current: [{ keys: ["https://a.example/"], clicks: 9 }] }).status,
    "not_applicable"
  );

  const store = { storeMarkup: { status: "ready" }, pages: [page("https://shop.example/p/1", 4, 2)] };
  const unconnected = buildVisualSearch(store, null);
  assert.equal(unconnected.status, "ready");
  assert.equal(unconnected.reason, "store");
  assert.equal(unconnected.connected, false);
  assert.equal(unconnected.altShare, 50);

  const gallery = { pages: [page("https://photos.example/", 12), page("https://photos.example/b", 8)] };
  const card = buildVisualSearch(gallery, {
    range: { startDate: "2026-11-06", endDate: "2026-12-03" },
    current: [
      { keys: ["https://photos.example/b"], clicks: 30, impressions: 900 },
      { keys: ["https://photos.example/"], clicks: 10, impressions: 400 }
    ],
    previous: [{ keys: ["https://photos.example/b"], clicks: 20, impressions: 500 }]
  });
  assert.equal(card.reason, "images");
  assert.equal(card.imagesPerPage, 10);
  assert.equal(card.clicks, 40);
  assert.equal(card.change, 100);
  assert.deepEqual(card.pages[0], { path: "/b", clicks: 30, impressions: 900, previousClicks: 20 });
});

function world() {
  const db = createTestD1();
  return { db, env: { WAITLIST_DB: db } };
}

async function call(w, path, { method = "GET", body, bearer, session, mcp = false } = {}) {
  const headers = { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (session) headers.cookie = `sfk_beta_session=${session}`;
  if (mcp) headers["x-seofixkit-mcp-tool"] = "1";
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    w.env,
    ctx
  );
  return { status: response.status, body: await response.json() };
}

test("an owner caps one API key's monthly units and the API and MCP stop at the cap", async () => {
  const w = world();
  const now = new Date().toISOString();
  const session = randomBytes(32).toString("hex");
  w.db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const keys = ["capped", "free"].map((label) => {
    const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
    const id = crypto.randomUUID();
    w.db.insert("api_tokens", {
      id,
      owner_email: OWNER,
      token_hash: sha256(secret),
      token_prefix: secret.slice(0, 12),
      label,
      scopes_json: "[]",
      status: "active",
      created_at: now,
      updated_at: now
    });
    return { id, secret };
  });
  const [capped, free] = keys;

  const set = await call(w, `/api/developer/tokens/${capped.id}`, {
    method: "PATCH",
    body: { monthly_limit: 2 },
    session
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.token.monthlyLimit, 2);
  assert.equal(
    (await call(w, `/api/developer/tokens/${capped.id}`, { method: "PATCH", body: { monthly_limit: -1 }, session }))
      .status,
    400
  );
  assert.equal(
    (
      await call(w, `/api/developer/tokens/${crypto.randomUUID()}`, {
        method: "PATCH",
        body: { monthly_limit: 5 },
        session
      })
    ).status,
    404
  );

  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret })).status, 200);
  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret, mcp: true })).status, 200);
  const blocked = await call(w, "/v1/projects", { bearer: capped.secret, mcp: true });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, "API_KEY_MONTHLY_LIMIT");
  assert.match(blocked.body.error, /2 API units/);
  assert.ok(blocked.body.reset_at);
  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret })).status, 429);
  assert.equal((await call(w, "/v1/projects", { bearer: free.secret })).status, 200);

  const summary = await call(w, "/api/developer", { session });
  const row = summary.body.tokens.find((token) => token.id === capped.id);
  assert.equal(row.unitsThisMonth, 2);
  assert.equal(row.monthlyLimit, 2);
  assert.equal(w.db.rows("SELECT count FROM audit_usage WHERE bucket = ?", apiKeyUsageBucket(capped.id))[0].count, 2);

  const lifted = await call(w, `/api/developer/tokens/${capped.id}`, {
    method: "PATCH",
    body: { monthly_limit: null },
    session
  });
  assert.equal(lifted.body.token.monthlyLimit, null);
  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret })).status, 200);
});
