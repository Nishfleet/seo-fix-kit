import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { accessTokenFor, disconnectGoogle, loadGoogleConnection, saveGoogleConnection } from "../worker/lib/google.js";
import { createTestD1 } from "./support/d1.mjs";

async function world(owner) {
  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  };
  await saveGoogleConnection(env, owner, {
    refreshToken: "refresh-1",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  return env;
}

function googleTokens(expiresIn = 3599) {
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://oauth2.googleapis.com/token") {
      asked.push(new URLSearchParams(String(init?.body || "")).get("refresh_token"));
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Response.json({ access_token: `access-${asked.length}`, expires_in: expiresIn });
    }
    if (url === "https://oauth2.googleapis.com/revoke") return new Response("", { status: 200 });
    return realFetch(input, init);
  };
  return { asked, restore: () => (globalThis.fetch = realFetch) };
}

test("a burst of Google calls shares one token refresh, and later calls reuse it until it nears expiry", async (t) => {
  const owner = "burst@example.com";
  const env = await world(owner);
  const google = googleTokens();
  t.after(google.restore);
  const connection = await loadGoogleConnection(env, owner);
  const burst = await Promise.all(Array.from({ length: 8 }, () => accessTokenFor(env, connection)));
  assert.deepEqual(new Set(burst), new Set(["access-1"]));
  assert.equal(await accessTokenFor(env, await loadGoogleConnection(env, owner)), "access-1");
  assert.deepEqual(google.asked, ["refresh-1"], "Google's token endpoint is asked once");

  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 55 * 60_000 });
  assert.equal(await accessTokenFor(env, connection), "access-2", "five minutes before expiry a fresh one is fetched");
  assert.equal(google.asked.length, 2);
});

test("a reconnect or a disconnect never hands out the old account's token", async (t) => {
  const owner = "switch@example.com";
  const env = await world(owner);
  const google = googleTokens();
  t.after(google.restore);
  assert.equal(await accessTokenFor(env, await loadGoogleConnection(env, owner)), "access-1");
  await saveGoogleConnection(env, owner, {
    refreshToken: "refresh-2",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "other@gmail.example"
  });
  assert.equal(await accessTokenFor(env, await loadGoogleConnection(env, owner)), "access-2");
  assert.deepEqual(google.asked, ["refresh-1", "refresh-2"]);
  const before = await loadGoogleConnection(env, owner);
  await disconnectGoogle(env, owner);
  await assert.rejects(accessTokenFor(env, { ...before, status: "disconnected" }), { code: "needs_reconnect" });
});

test("a failed refresh is not remembered, so the next call asks Google again", async (t) => {
  const owner = "flaky@example.com";
  const env = await world(owner);
  let calls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    return calls === 1
      ? Response.json({ error: "invalid_client" }, { status: 401 })
      : Response.json({ access_token: "access-ok", expires_in: 3599 });
  };
  t.after(() => (globalThis.fetch = realFetch));
  const connection = await loadGoogleConnection(env, owner);
  await assert.rejects(accessTokenFor(env, connection));
  assert.equal(await accessTokenFor(env, connection), "access-ok");
});
