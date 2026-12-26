import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import test from "node:test";
import {
  GHL_SCOPES,
  ghlAuthorizeUrl,
  ghlLeadOpportunity,
  ghlSummaryValues,
  ghlTokenForm,
  ghlTokenRecord,
  ghlUninstallTarget
} from "../shared/gohighlevel.js";
import { app } from "../worker/index.js";
import { ghlAccessToken, pushGhlLead, pushGhlSummaryForHost } from "../worker/lib/gohighlevel.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const HOUR = 3600_000;
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

function fakeHighLevel() {
  const calls = [];
  let issued = 0;
  const spent = new Set();
  const handler = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.origin !== "https://services.leadconnectorhq.com") throw new Error(`Unexpected fetch to ${url}`);
    const form = init.headers?.["content-type"]?.includes("form")
      ? Object.fromEntries(new URLSearchParams(init.body))
      : null;
    const body = init.headers?.["content-type"]?.includes("json") ? JSON.parse(init.body) : null;
    calls.push({
      method: init.method || "GET",
      path: url.pathname,
      query: url.search,
      headers: init.headers,
      form,
      body
    });
    const route = `${init.method || "GET"} ${url.pathname}`;
    if (route === "POST /oauth/token") {
      if (form.refresh_token === "dead" || spent.has(form.refresh_token))
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      if (form.refresh_token) spent.add(form.refresh_token);
      issued += 1;
      return Response.json({
        access_token: `at_${issued}`,
        refresh_token: `rt_${issued}`,
        expires_in: 86399,
        userType: form.code === "agency-code" ? "Company" : "Location",
        locationId: form.code === "agency-code" ? undefined : "loc_1",
        companyId: "co_1",
        scope: GHL_SCOPES.join(" ")
      });
    }
    if (route === "GET /oauth/installedLocations")
      return Response.json({
        locations: [
          { _id: "loc_a", name: "A" },
          { _id: "loc_b", name: "B" }
        ]
      });
    if (route === "POST /oauth/locationToken") {
      issued += 1;
      return Response.json({ access_token: `at_${issued}`, refresh_token: `rt_${issued}`, expires_in: 86399 });
    }
    if (route.startsWith("GET /locations/") && route.endsWith("/customValues"))
      return Response.json({ customValues: [{ id: "cv_score", name: "SEO Fix Kit score", value: "1/100" }] });
    if (route.startsWith("GET /locations/"))
      return Response.json({
        location: { name: `Name ${url.pathname.split("/")[2]}`, website: "https://shop.example" }
      });
    if (route === "GET /opportunities/pipelines")
      return Response.json({ pipelines: [{ id: "pipe_1", name: "Leads", stages: [{ id: "st_1", name: "New" }] }] });
    if (route === "POST /contacts/upsert") return Response.json({ contact: { id: "ct_1" }, new: true });
    if (route === "POST /opportunities/upsert") return Response.json({ opportunity: { id: "op_1" }, new: true });
    if (route === "POST /contacts/ct_1/notes") return Response.json({ note: { id: "n_1" } });
    if (route.includes("/customValues")) return Response.json({ customValue: { id: "cv" } });
    return new Response("{}", { status: 404 });
  };
  return { calls, handler };
}

function world(t, extraEnv = {}) {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    GHL_CLIENT_ID: "app123-client",
    GHL_CLIENT_SECRET: "ghl-secret",
    GHL_APP_ID: "app123",
    ...extraEnv
  };
  const fake = fakeHighLevel();
  const original = globalThis.fetch;
  globalThis.fetch = fake.handler;
  t.after(() => {
    globalThis.fetch = original;
  });
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 24 * HOUR).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  db.seed("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now,
    updated_at: now
  });
  const call = async (path, { method = "GET", body, cookie = `sfk_beta_session=${token}`, headers = {} } = {}) => {
    const init = { method, headers: { cookie, ...headers } };
    if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    return app.fetch(new Request(`${ORIGIN}${path}`, init), env, { waitUntil() {}, passThroughOnException() {} });
  };
  return { db, env, fake, call, session: `sfk_beta_session=${token}` };
}

test("pure helpers build the install link, token forms and lead shapes", () => {
  const url = new URL(ghlAuthorizeUrl({ clientId: "c", appId: "app", redirectUri: `${ORIGIN}/cb`, state: "s1" }));
  assert.equal(url.origin + url.pathname, "https://marketplace.gohighlevel.com/oauth/chooselocation");
  assert.equal(url.searchParams.get("version_id"), "app");
  assert.match(url.searchParams.get("scope"), /opportunities\.write/);
  assert.equal(
    ghlTokenForm({ clientId: "c", clientSecret: "s", refreshToken: "r", userType: "Location" }).get("grant_type"),
    "refresh_token"
  );
  assert.equal(ghlTokenRecord({ access_token: "a", expires_in: 100 }, 0).expiresAt, 100_000);
  assert.equal(ghlTokenRecord({}), null);
  assert.equal(
    ghlLeadOpportunity({ locationId: "l", pipelineId: "p" }, "c", { url: "https://x.example/", score: 40 }).name,
    "x.example: SEO score 40/100"
  );
  assert.deepEqual(
    ghlSummaryValues({ score: 72, critical: 3, reportUrl: "u", auditedAt: "2026-12-01T10:00:00Z" }).map((v) => v.value),
    ["72/100", "3", "u", "2026-12-01"]
  );
  assert.deepEqual(ghlUninstallTarget({ type: "UNINSTALL", appId: "a", companyId: "co" }), { companyId: "co" });
  assert.equal(ghlUninstallTarget({ type: "INSTALL", locationId: "l" }), null);
});

test("HighLevel stays dark without its keys", async (t) => {
  const { call } = world(t, { GHL_CLIENT_ID: "" });
  const status = await (await call("/api/gohighlevel")).json();
  assert.equal(status.configured, false);
  assert.equal((await call("/api/gohighlevel/connect", { method: "POST", body: {} })).status, 503);
});

test("connecting a sub-account checks state, stores a sealed token and lists it", async (t) => {
  const { call, db, fake } = world(t);
  const start = await call("/api/gohighlevel/connect", { method: "POST", body: {} });
  const { url } = await start.json();
  const state = new URL(url).searchParams.get("state");
  const cookie = start.headers.get("set-cookie").match(/sfk_ghl_state=[^;]+/)[0];

  const forged = await call(`/api/gohighlevel/callback?code=c&state=wrong`, { cookie });
  assert.match(forged.headers.get("location"), /highlevel=expired/);

  const done = await call(`/api/gohighlevel/callback?code=loc-code&state=${state}`, { cookie });
  assert.equal(done.status, 303);
  assert.match(done.headers.get("location"), /\/beta\/developers\/integrations\?highlevel=connected/);
  const token = fake.calls.find((item) => item.path === "/oauth/token");
  assert.equal(token.form.grant_type, "authorization_code");
  assert.equal(token.form.redirect_uri, `${ORIGIN}/api/gohighlevel/callback`);
  assert.equal(token.headers.version, "2021-07-28");
  const [row] = db.rows("SELECT * FROM ghl_connections");
  assert.equal(row.location_id, "loc_1");
  assert.equal(row.location_name, "Name loc_1");
  assert.doesNotMatch(row.token_sealed, /at_1/);

  const status = await (await call("/api/gohighlevel")).json();
  assert.equal(status.locations[0].locationId, "loc_1");

  const pipelines = await (await call("/api/gohighlevel/locations/loc_1/pipelines")).json();
  assert.equal(pipelines.pipelines[0].stages[0].id, "st_1");
  const badLead = await call("/api/gohighlevel/locations/loc_1", { method: "PUT", body: { widgetLeads: true } });
  assert.equal(badLead.status, 400);
  const saved = await call("/api/gohighlevel/locations/loc_1", {
    method: "PUT",
    body: { host: "shop.example", pipelineId: "pipe_1", stageId: "st_1", widgetLeads: true }
  });
  assert.equal((await saved.json()).location.host, "shop.example");
});

test("a marketplace install with no state binds to the signed-in owner, or asks to sign in", async (t) => {
  const { call, db } = world(t);
  const anonymous = await call("/api/gohighlevel/callback?code=loc-code", { cookie: "" });
  assert.match(anonymous.headers.get("location"), /highlevel=sign-in/);
  const signedIn = await call("/api/gohighlevel/callback?code=loc-code");
  assert.match(signedIn.headers.get("location"), /highlevel=connected/);
  assert.equal(db.rows("SELECT owner_email FROM ghl_connections")[0].owner_email, OWNER);
});

test("an agency install mints a token for each sub-account with the app", async (t) => {
  const { call, db, fake } = world(t);
  const done = await call("/api/gohighlevel/callback?code=agency-code");
  assert.match(done.headers.get("location"), /connected/);
  const listed = fake.calls.find((item) => item.path === "/oauth/installedLocations");
  assert.match(listed.query, /companyId=co_1/);
  assert.match(listed.query, /appId=app123/);
  assert.deepEqual(
    fake.calls.filter((item) => item.path === "/oauth/locationToken").map((item) => item.form.locationId),
    ["loc_a", "loc_b"]
  );
  assert.deepEqual(db.rows("SELECT location_id, company_id FROM ghl_connections ORDER BY location_id"), [
    { location_id: "loc_a", company_id: "co_1" },
    { location_id: "loc_b", company_id: "co_1" }
  ]);
});

test("expired tokens refresh once, and a dead refresh token asks to reconnect", async (t) => {
  const { call, db, env, fake } = world(t);
  await call("/api/gohighlevel/callback?code=loc-code");
  const row = () => db.rows("SELECT * FROM ghl_connections")[0];
  assert.equal(await ghlAccessToken(env, row()), "at_1");
  const later = Date.now() + 25 * HOUR;
  assert.equal(await ghlAccessToken(env, row(), undefined, later), "at_2");
  const refresh = fake.calls.filter((item) => item.form?.grant_type === "refresh_token");
  assert.equal(refresh.length, 1);
  assert.equal(refresh[0].form.refresh_token, "rt_1");
  assert.equal(refresh[0].form.user_type, "Location");
  assert.equal(await ghlAccessToken(env, row(), undefined, later), "at_2");

  const deadEnv = { ...env };
  const sealed = await import("../worker/lib/secret-box.js");
  db.sqlite
    .prepare("UPDATE ghl_connections SET token_sealed = ?")
    .run(await sealed.sealJson(env, { accessToken: "x", refreshToken: "dead", expiresAt: 0 }, `ghl:${OWNER}:loc_1`));
  await assert.rejects(ghlAccessToken(deadEnv, row()), /Reconnect HighLevel/);
  assert.equal(row().status, "reconnect");
});

test("audit widget leads become a contact, an opportunity in the chosen pipeline and a note", async (t) => {
  const { call, env, fake } = world(t);
  await call("/api/gohighlevel/callback?code=loc-code");
  assert.equal(
    await pushGhlLead(env, OWNER, { email: "lead@x.example", url: "https://x.example/", score: 41, problems: 7 }),
    null
  );
  await call("/api/gohighlevel/locations/loc_1", {
    method: "PUT",
    body: { pipelineId: "pipe_1", stageId: "st_1", widgetLeads: true }
  });
  const pushed = await pushGhlLead(
    env,
    OWNER,
    { email: "lead@x.example", url: "https://x.example/", score: 41, problems: 7 },
    [{ title: "Missing title tag" }],
    ORIGIN
  );
  assert.deepEqual(pushed, { contactId: "ct_1", opportunityId: "op_1" });
  const contact = fake.calls.find((item) => item.path === "/contacts/upsert");
  assert.equal(contact.headers.authorization, "Bearer at_1");
  assert.deepEqual(contact.body, {
    locationId: "loc_1",
    email: "lead@x.example",
    website: "https://x.example/",
    source: "SEO Fix Kit audit widget",
    tags: ["seo-audit"]
  });
  const opportunity = fake.calls.find((item) => item.path === "/opportunities/upsert").body;
  assert.equal(opportunity.pipelineId, "pipe_1");
  assert.equal(opportunity.pipelineStageId, "st_1");
  assert.equal(opportunity.contactId, "ct_1");
  assert.equal(opportunity.status, "open");
  const note = fake.calls.find((item) => item.path === "/contacts/ct_1/notes").body.body;
  assert.match(note, /Score: 41\/100, 7 problems/);
  assert.match(note, /- Missing title tag/);
});

test("the latest audit of a linked site lands in the sub-account's custom values", async (t) => {
  const { call, db, env, fake } = world(t);
  await call("/api/gohighlevel/callback?code=loc-code");
  await call("/api/gohighlevel/locations/loc_1", { method: "PUT", body: { host: "shop.example" } });
  db.seed("audit_reports", {
    id: "rep-1",
    url: "https://shop.example/",
    score: 72,
    summary_json: JSON.stringify({ critical: 3 }),
    report_json: "{}",
    owner_email: OWNER,
    target_host: "shop.example",
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z"
  });
  assert.equal(await pushGhlSummaryForHost(env, OWNER, "shop.example", ORIGIN), 1);
  const writes = fake.calls.filter((item) => item.path.includes("/customValues") && item.method !== "GET");
  assert.deepEqual(
    writes.map((item) => [item.method, item.path, item.body.value]),
    [
      ["PUT", "/locations/loc_1/customValues/cv_score", "72/100"],
      ["POST", "/locations/loc_1/customValues", "3"],
      ["POST", "/locations/loc_1/customValues", `${ORIGIN}/beta/reports/rep-1`],
      ["POST", "/locations/loc_1/customValues", "2026-12-01"]
    ]
  );
  const manual = await call("/api/gohighlevel/locations/loc_1/summary", { method: "POST", body: {} });
  assert.equal((await manual.json()).summary.score, 72);
  assert.equal(await pushGhlSummaryForHost(env, OWNER, "other.example", ORIGIN), 0);
});

test("the uninstall webhook needs HighLevel's signature and then deletes the tokens", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const { call, db } = world(t, {
    GHL_WEBHOOK_PUBLIC_KEY: publicKey.export({ type: "spki", format: "pem" }).toString()
  });
  await call("/api/gohighlevel/callback?code=loc-code");
  const send = (event, signature) => {
    const raw = JSON.stringify(event);
    return call("/api/webhooks/gohighlevel", {
      method: "POST",
      cookie: "",
      body: raw,
      headers: {
        "x-ghl-signature": signature ?? sign(null, Buffer.from(raw), privateKey).toString("base64")
      }
    });
  };
  const event = { type: "UNINSTALL", appId: "app123", locationId: "loc_1" };
  assert.equal((await send(event, "bm9wZQ==")).status, 401);
  assert.equal(db.rows("SELECT * FROM ghl_connections").length, 1);
  assert.equal((await (await send({ ...event, appId: "someone-else" })).json()).removed, 0);
  assert.equal((await (await send({ type: "INSTALL", appId: "app123", locationId: "loc_1" })).json()).removed, 0);
  const removed = await send(event);
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).removed, 1);
  assert.equal(db.rows("SELECT * FROM ghl_connections").length, 0);
});

test("a replayed or stale uninstall can't delete a newer install", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const { call, db } = world(t, {
    GHL_WEBHOOK_PUBLIC_KEY: publicKey.export({ type: "spki", format: "pem" }).toString()
  });
  const send = async (event) => {
    const raw = JSON.stringify(event);
    return (
      await call("/api/webhooks/gohighlevel", {
        method: "POST",
        cookie: "",
        body: raw,
        headers: { "x-ghl-signature": sign(null, Buffer.from(raw), privateKey).toString("base64") }
      })
    ).json();
  };
  const base = { type: "UNINSTALL", appId: "app123", locationId: "loc_1" };
  const installedBefore = new Date(Date.now() - 60_000).toISOString();
  await call("/api/gohighlevel/callback?code=loc-code");
  const old = await send({ ...base, webhookId: "w-old", timestamp: new Date(Date.now() - 3_600_000).toISOString() });
  assert.match(old.ignored, /too old/);
  const beforeInstall = await send({ ...base, webhookId: "w-1", timestamp: installedBefore });
  assert.equal(beforeInstall.removed, 0, "an uninstall sent before the reinstall leaves it alone");
  assert.equal(db.rows("SELECT * FROM ghl_connections").length, 1);
  const fresh = { ...base, webhookId: "w-2", timestamp: new Date(Date.now() + 1000).toISOString() };
  assert.equal((await send(fresh)).removed, 1);
  await call("/api/gohighlevel/callback?code=loc-code");
  const replay = await send(fresh);
  assert.match(replay.ignored, /already handled/);
  assert.equal(db.rows("SELECT * FROM ghl_connections").length, 1);
});

test("the webhook is refused while its public key is missing", async (t) => {
  const { call } = world(t);
  const response = await call("/api/webhooks/gohighlevel", { method: "POST", cookie: "", body: { type: "UNINSTALL" } });
  assert.equal(response.status, 503);
});

test("two refreshes at once spend the refresh token once, and a lost race keeps the good token", async (t) => {
  const { call, db, env, fake } = world(t);
  await call("/api/gohighlevel/callback?code=loc-code");
  const row = () => db.rows("SELECT * FROM ghl_connections")[0];
  const firstSealed = row().token_sealed;
  const later = Date.now() + 25 * HOUR;
  const tokens = await Promise.all([
    ghlAccessToken(env, row(), undefined, later),
    ghlAccessToken(env, row(), undefined, later)
  ]);
  assert.deepEqual(tokens, ["at_2", "at_2"]);
  assert.equal(fake.calls.filter((item) => item.form?.grant_type === "refresh_token").length, 1);

  const before = row();
  const late = await ghlAccessToken(env, { ...before, token_sealed: firstSealed }, undefined, later);
  assert.equal(late, "at_2", "a caller still holding the old row reads the token saved meanwhile");
  assert.equal(fake.calls.filter((item) => item.form?.grant_type === "refresh_token").length, 1);

  const sealed = await import("../worker/lib/secret-box.js");
  const stale = {
    ...row(),
    token_sealed: await sealed.sealJson(
      env,
      { accessToken: "x", refreshToken: "dead", expiresAt: 0 },
      `ghl:${OWNER}:loc_1`
    )
  };
  assert.equal(await ghlAccessToken(env, stale, undefined, later), "at_2", "another isolate already refreshed");
  assert.equal(row().status, "active");
  assert.equal(db.rows("SELECT * FROM broken_connections").length, 0);

  db.sqlite.prepare("UPDATE ghl_connections SET token_sealed = ?").run(stale.token_sealed);
  await assert.rejects(ghlAccessToken(env, row(), undefined, later), /Reconnect HighLevel/);
  assert.deepEqual(
    db.rows("SELECT service, ref FROM broken_connections"),
    [{ service: "highlevel", ref: "loc_1" }],
    "a real expiry is queued for a connection.broken alert"
  );
});

test("saving a sub-account that is disconnected at the same moment asks to connect it again", async (t) => {
  const { call, db, env } = world(t);
  await call("/api/gohighlevel/callback?code=loc-code");
  let saved = false;
  env.WAITLIST_DB = new Proxy(db, {
    get(target, key) {
      if (key === "prepare")
        return (sql) => {
          if (sql.includes("UPDATE ghl_connections SET target_host")) saved = true;
          if (saved && sql.startsWith("SELECT * FROM ghl_connections"))
            return { bind: () => ({ first: async () => null }) };
          return target.prepare(sql);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
  const response = await call("/api/gohighlevel/locations/loc_1", { method: "PUT", body: { host: "shop.example" } });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "Connect that HighLevel sub-account first.");
});
