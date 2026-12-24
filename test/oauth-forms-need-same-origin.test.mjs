import assert from "node:assert/strict";
import test from "node:test";
import { call, signedInWorld } from "./support/oauth-connect.mjs";

async function clientParams(env) {
  const registered = await call(env, "/oauth/register", {
    method: "POST",
    body: { client_name: "Assistant", redirect_uris: ["https://assistant.example/callback"] }
  });
  const { client_id } = await registered.json();
  return {
    response_type: "code",
    client_id,
    redirect_uri: "https://assistant.example/callback",
    state: "st",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
    scope: "seofixkit"
  };
}

for (const path of ["/oauth/authorize", "/oauth/authorize/switch-account"]) {
  test(`${path} accepts a form only when the browser says it came from SEO Fix Kit`, async () => {
    const w = signedInWorld();
    const form = await clientParams(w.env);
    const send = (headers) => call(w.env, path, { method: "POST", cookie: w.session, form, headers });

    assert.equal((await send({})).status, 403, "no Origin and no Sec-Fetch-Site");
    assert.equal((await send({ origin: "https://evil.example" })).status, 403);
    assert.equal((await send({ origin: "null" })).status, 403);
    assert.equal((await send({ "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await send({ "sec-fetch-site": "same-site" })).status, 403);
    assert.equal((await send({ origin: "https://seofixkit.com" })).status, 303);
  });
}

test("a browser that leaves Origin out but sends Sec-Fetch-Site same-origin can approve", async () => {
  const w = signedInWorld();
  const form = await clientParams(w.env);
  const approved = await call(w.env, "/oauth/authorize", {
    method: "POST",
    cookie: w.session,
    form,
    headers: { "sec-fetch-site": "same-origin" }
  });
  assert.equal(approved.status, 303);
  assert.ok(new URL(String(approved.headers.get("location"))).searchParams.get("code"));
});
