import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const now = () => new Date().toISOString();

function session(db, email, workspaceOwner = null) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    workspace_owner: workspaceOwner,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return `sfk_beta_session=${token}`;
}

function teammate(db, email, role) {
  db.insert("team_members", {
    id: `m-${email}`,
    owner_email: OWNER,
    member_email: email,
    role,
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  return session(db, email, OWNER);
}

async function call(env, cookie, method, path, body) {
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      redirect: "manual",
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  );
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

const encodeSome = (path, mask) =>
  [...path]
    .map((char, index) =>
      /[a-z]/.test(char) && mask[index % mask.length] ? `%${char.charCodeAt(0).toString(16)}` : char
    )
    .join("");

test("percent-encoding any letters of a path never gets a teammate past the owner-only and admin-only checks", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const editor = teammate(db, "editor@example.com", "editor");
  const viewer = teammate(db, "viewer@example.com", "viewer");
  const guarded = [
    ["GET", "/api/account/export", viewer],
    ["POST", "/api/account/delete", editor, { confirmEmail: OWNER }],
    ["POST", "/api/developer/tokens", editor, { label: "x" }],
    ["DELETE", "/api/sites/acme.com", editor],
    ["POST", "/api/sso/settings", editor, { requireSso: false }]
  ];
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...guarded),
      fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
      async ([method, path, cookie, body], mask) => {
        const response = await call(env, cookie, method, encodeSome(path, mask), body);
        assert.equal(response.status, 403, `${method} ${encodeSome(path, mask)}`);
        assert.equal(response.json.code, "TEAM_ROLE");
      }
    ),
    { numRuns: 60 }
  );
  assert.equal(db.rows("SELECT count(*) AS n FROM api_tokens")[0].n, 0);
});

test("a passkey can't sign in someone whose team requires Google or Microsoft sign-in", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, GOOGLE_SSO_CLIENT_ID: "x", GOOGLE_SSO_CLIENT_SECRET: "y", EMAIL: {} };
  db.seed("offer_entitlements", {
    id: "e1",
    owner_email: "boss@acme.com",
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  db.seed("sso_domains", {
    domain: "acme.com",
    owner_email: "boss@acme.com",
    require_sso: 1,
    verify_token: "t",
    verified_at: now(),
    created_at: now(),
    updated_at: now()
  });
  const b64u = (bytes) => Buffer.from(bytes).toString("base64url");
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const credentialId = b64u(Buffer.from("credential-id-0123456789"));
  db.seed("passkeys", {
    credential_id: credentialId,
    owner_email: "leaver@acme.com",
    public_key: b64u(publicKey.export({ type: "spki", format: "der" })),
    algorithm: -7,
    sign_count: 0,
    transports: "",
    name: "k",
    created_at: now()
  });
  const options = await call(env, null, "POST", "/api/passkeys/login/options", {});
  const clientData = Buffer.from(
    JSON.stringify({ type: "webauthn.get", challenge: options.json.options.challenge, origin: "https://seofixkit.com" })
  );
  const authenticator = Buffer.concat([
    createHash("sha256").update("seofixkit.com").digest(),
    Buffer.from([0x05]),
    Buffer.from([0, 0, 0, 1])
  ]);
  const signature = sign(
    "sha256",
    Buffer.concat([authenticator, createHash("sha256").update(clientData).digest()]),
    privateKey
  );
  const login = await call(env, null, "POST", "/api/passkeys/login", {
    id: credentialId,
    clientDataJSON: b64u(clientData),
    authenticatorData: b64u(authenticator),
    signature: b64u(signature)
  });
  assert.equal(login.status, 403);
  assert.equal(login.json.code, "SSO_REQUIRED");
  assert.equal(db.rows("SELECT count(*) AS n FROM beta_sessions")[0].n, 0);
});

test("a sign-in link asked for on a customer's report domain still points at seofixkit.com", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    EMAIL: {
      async send(message) {
        sent.push(message);
      }
    },
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com"
  };
  const response = await app.fetch(
    new Request("https://reports.agency.example/api/access/request", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "victim@example.com", timeToSubmitMs: 5000 })
    }),
    env,
    ctx
  );
  const raw = JSON.stringify(sent);
  assert.doesNotMatch(raw, /reports\.agency\.example/);
  if (response.status === 200) assert.match(raw, /https:\/\/seofixkit\.com\/beta\?access=/);
});
