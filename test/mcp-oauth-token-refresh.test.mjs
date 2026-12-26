import assert from "node:assert/strict";
import test from "node:test";
import { call, connectApp, signedInWorld } from "./support/oauth-connect.mjs";

const refresh = (env, refreshToken, extra = {}) =>
  call(env, "/oauth/token", {
    method: "POST",
    form: { grant_type: "refresh_token", refresh_token: refreshToken, ...extra }
  });

const works = async (env, token) => (await call(env, "/v1/projects", { bearer: token })).status !== 401;

test("an AI assistant gets a one-hour access token and a refresh token", async () => {
  const w = signedInWorld();
  const granted = await connectApp(w);
  assert.equal(granted.expires_in, 3600);
  assert.match(granted.refresh_token, /^sfk_refresh_[a-f0-9]{64}$/);
  const [row] = w.db.rows("SELECT expires_at, refresh_expires_at FROM api_tokens");
  const minutes = (Date.parse(row.expires_at) - Date.now()) / 60_000;
  assert.ok(minutes > 58 && minutes <= 60, `${minutes}`);
  const days = (Date.parse(row.refresh_expires_at) - Date.now()) / 86_400_000;
  assert.ok(days > 89 && days <= 90, `${days}`);
  assert.equal(await works(w.env, granted.access_token), true);

  const metadata = await (await call(w.env, "/.well-known/oauth-authorization-server")).json();
  assert.deepEqual(metadata.grant_types_supported, ["authorization_code", "refresh_token"]);
});

test("an expired access token stops working and the refresh token gets a new pair, once", async () => {
  const w = signedInWorld();
  const granted = await connectApp(w);
  w.db.exec(`UPDATE api_tokens SET expires_at = '2000-01-01T00:00:00.000Z'`);
  assert.equal(await works(w.env, granted.access_token), false);

  const renewed = await refresh(w.env, granted.refresh_token, { client_id: granted.client_id });
  assert.equal(renewed.status, 200);
  const pair = await renewed.json();
  assert.notEqual(pair.access_token, granted.access_token);
  assert.notEqual(pair.refresh_token, granted.refresh_token);
  assert.equal(await works(w.env, pair.access_token), true);
  assert.equal(w.db.rows("SELECT id FROM api_tokens").length, 1, "the connection keeps one row");

  const wrongClient = await refresh(w.env, pair.refresh_token, { client_id: "mcp_00000000000000000000000000000000" });
  assert.equal(wrongClient.status, 400);
});

test("sending a spent refresh token again ends the connection", async () => {
  const w = signedInWorld();
  const granted = await connectApp(w);
  const pair = await (await refresh(w.env, granted.refresh_token)).json();
  const replay = await refresh(w.env, granted.refresh_token);
  assert.equal(replay.status, 400);
  assert.equal((await replay.json()).error, "invalid_grant");
  assert.equal(await works(w.env, pair.access_token), false);
  assert.equal((await refresh(w.env, pair.refresh_token)).status, 400);
});

test("the Chrome extension gets a 90-day token without a refresh token", async () => {
  const w = signedInWorld();
  const granted = await connectApp(w, { extension: true });
  assert.equal(granted.refresh_token, undefined);
  assert.equal(granted.expires_in, 90 * 86_400);
  const [row] = w.db.rows("SELECT expires_at FROM api_tokens");
  const days = (Date.parse(row.expires_at) - Date.now()) / 86_400_000;
  assert.ok(days > 89 && days <= 90, `${days}`);
});

test("a consent form with a field called get is answered, not crashed on", async () => {
  const w = signedInWorld();
  const response = await call(w.env, "/oauth/authorize", {
    method: "POST",
    form: { get: "1" },
    headers: { origin: "https://seofixkit.com" }
  });
  assert.ok(response.status < 500, String(response.status));
});
