import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { app } from "../../worker/index.js";
import { createTestD1 } from "./d1.mjs";

export const ORIGIN = "https://seofixkit.com";
export const OWNER = "owner@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const base64url = (buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** @param {any} env
 * @param {string} path
 * @param {{ method?: string, body?: any, bearer?: string, cookie?: string, form?: Record<string, string>, headers?: Record<string, string> }} [options] */
export async function call(env, path, { method = "GET", body, bearer, cookie, form, headers = {} } = {}) {
  /** @type {any} */
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.9", ...headers } };
  if (bearer) init.headers.authorization = `Bearer ${bearer}`;
  if (cookie) init.headers.cookie = `sfk_beta_session=${cookie}`;
  if (form) {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(form).toString();
  } else if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return app.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
}

export function signedInWorld() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const now = new Date().toISOString();
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    access_mode: "self-serve"
  });
  return { db, env, session };
}

/** @param {{ env: any, session: string }} world
 * @param {{ extension?: boolean }} [options]
 * @returns {Promise<any>} the token response */
export async function connectApp({ env, session }, { extension = false } = {}) {
  const redirect = extension
    ? "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/connected"
    : "https://assistant.example/callback";
  const registered = await call(env, "/oauth/register", {
    method: "POST",
    body: { client_name: extension ? "SEO Fix Kit for Chrome" : "Assistant", redirect_uris: [redirect] }
  });
  assert.equal(registered.status, 201);
  const { client_id } = await registered.json();
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const params = {
    response_type: "code",
    client_id,
    redirect_uri: redirect,
    state: "st",
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: extension ? "extension" : "seofixkit"
  };
  const approved = await call(env, "/oauth/authorize", {
    method: "POST",
    cookie: session,
    headers: { origin: ORIGIN },
    form: params
  });
  assert.equal(approved.status, 303);
  const code = new URL(String(approved.headers.get("location"))).searchParams.get("code") || "";
  const granted = await call(env, "/oauth/token", {
    method: "POST",
    form: { grant_type: "authorization_code", code, code_verifier: verifier, client_id, redirect_uri: redirect }
  });
  assert.equal(granted.status, 200);
  return { ...(await granted.json()), client_id };
}
