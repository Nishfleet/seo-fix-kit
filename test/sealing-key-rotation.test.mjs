import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const newKey = () => randomBytes(32).toString("base64url");

test("after a token key rotation, Google connections still work and are re-sealed with the new key", async () => {
  const { accessTokenFor, openSecret, saveGoogleConnection, tokenContext } = await import("../worker/lib/google.js");
  const oldKey = newKey();
  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: oldKey
  };
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const row = () => env.WAITLIST_DB.rows("SELECT * FROM google_connections")[0];
  const rotated = { ...env, GOOGLE_TOKEN_KEY: newKey(), GOOGLE_TOKEN_KEY_PREVIOUS: oldKey };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ access_token: "ya29" });
  try {
    assert.equal(await accessTokenFor(rotated, row()), "ya29");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(row().status, "active");
  const withoutPrevious = { ...rotated, GOOGLE_TOKEN_KEY_PREVIOUS: "" };
  assert.equal(await openSecret(withoutPrevious, row().refresh_token_enc, tokenContext(OWNER)), "refresh");
  assert.equal(
    await openSecret(env, row().refresh_token_enc, tokenContext(OWNER)),
    null,
    "the old key no longer opens it"
  );
});

test("credentials sealed with the previous fix-apply key still open after a rotation", async () => {
  const { openJson, sealJson } = await import("../worker/lib/secret-box.js");
  const oldKey = newKey();
  const sealed = await sealJson({ FIX_APPLY_ENCRYPTION_KEY: oldKey }, { token: "t" }, "context");
  const current = newKey();
  assert.deepEqual(
    await openJson({ FIX_APPLY_ENCRYPTION_KEY: current, FIX_APPLY_ENCRYPTION_KEY_PREVIOUS: oldKey }, sealed, "context"),
    { token: "t" }
  );
  await assert.rejects(openJson({ FIX_APPLY_ENCRYPTION_KEY: current }, sealed, "context"));
});
