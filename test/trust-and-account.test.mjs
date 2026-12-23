import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, createSign } from "node:crypto";
import test from "node:test";
import { scoreFindings } from "../shared/fix-patterns.js";
import { detectHostedPlatform, labelPlatformLimits } from "../shared/platform-limits.js";
import { buildWeeklyTasks, isoWeekKey, sendLifecycleEmails, weeklyTasks } from "../worker/lib/lifecycle-emails.js";
import { verifyIdToken, ssoProvider } from "../worker/lib/sso.js";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const ADMIN_TOKEN = "admin-export-token-for-tests";
const MONDAY = new Date("2026-12-07T09:00:00Z");
const sha = (value) => createHash("sha256").update(value).digest("hex");

function makeEnv(overrides = {}) {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    ADMIN_EXPORT_TOKEN: ADMIN_TOKEN,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) },
    ...overrides
  };
  return { env, db, sent };
}

async function call(env, path, { method = "GET", body, form, cookie, headers = {} } = {}) {
  const init = { method, redirect: "manual", headers: { "cf-connecting-ip": "203.0.113.20", ...headers } };
  if (cookie) init.headers.cookie = cookie;
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  if (form) init.body = new URLSearchParams(form);
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, text, json };
}

function signIn(db, email) {
  const token = `session-${email}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha(token),
    owner_email: email,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return `__Host-sfk_session=${token}`;
}

function grantPlan(db, email, offerKey = "agency_workspace") {
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: `ent-${email}-${offerKey}`,
    owner_email: email,
    offer_key: offerKey,
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: now,
    updated_at: now
  });
}

const shopifyPage = (url = "https://shop.acme.dev/") => ({
  url,
  rendered: { scripts: [{ src: "https://shop.acme.dev/cdn/shop/t/4/assets/theme.js" }] }
});

test("Shopify and Wix findings the owner cannot change are labelled and kept out of the fix-first order", () => {
  const findings = [
    { title: "Basic security headers missing", severity: "notice", pageUrl: "https://shop.acme.dev/" },
    { title: "Missing meta description", severity: "warning", pageUrl: "https://shop.acme.dev/" },
    {
      title: "Duplicate title tags across crawled pages",
      severity: "warning",
      pageUrl: "https://shop.acme.dev/collections/sale/products/mug"
    },
    { title: "Duplicate title tags across crawled pages", severity: "warning", pageUrl: "https://shop.acme.dev/about" }
  ];
  const repairPlan = findings.map((finding, index) => ({ ...finding, priority: index + 1 }));
  const report = { pages: [shopifyPage()], findings, repairPlan, score: scoreFindings(findings) };

  const labelled = labelPlatformLimits(report);
  assert.deepEqual(labelled.hostedPlatform, { id: "shopify", name: "Shopify" });
  assert.equal(labelled.score, report.score, "scores do not change");
  assert.match(labelled.findings[0].platformLimit.reason, /Shopify sets the HTTP headers/);
  assert.equal(labelled.findings[1].platformLimit, undefined);
  assert.match(labelled.findings[2].platformLimit.reason, /canonical/);
  assert.equal(labelled.findings[3].platformLimit, undefined, "duplicates on ordinary pages stay the owner's job");
  assert.deepEqual(
    labelled.repairPlan.map((item) => [item.priority, item.title, Boolean(item.platformLimit)]),
    [
      [1, "Missing meta description", false],
      [2, "Duplicate title tags across crawled pages", false],
      [3, "Basic security headers missing", true],
      [4, "Duplicate title tags across crawled pages", true]
    ]
  );

  const wix = labelPlatformLimits({
    pages: [{ url: "https://acme.dev/", rendered: { generator: "Wix.com Website Builder" } }],
    findings: [{ title: "Heavy JavaScript payload on home", severity: "warning", pageUrl: "https://acme.dev/" }],
    repairPlan: []
  });
  assert.match(wix.findings[0].platformLimit.reason, /Wix's own site runtime/);

  const plain = { pages: [{ url: "https://acme.dev/" }], findings: [findings[0]], repairPlan: [] };
  assert.equal(labelPlatformLimits(plain), plain, "self-hosted sites get no labels");
  assert.equal(detectHostedPlatform([{ url: "https://acme.dev/blog/why-shopify" }]), null);
});

test("weekly tasks pick the three biggest owner-fixable gains from the latest report", () => {
  const tasks = weeklyTasks({
    repairPlan: [
      { title: "Missing H1", severity: "notice", fix: "Add one H1.", scoreGain: 2, priority: 1 },
      { title: "Page blocked by noindex", severity: "critical", fix: "Remove noindex.", scoreGain: 9, priority: 2 },
      {
        title: "Basic security headers missing",
        severity: "notice",
        scoreGain: 20,
        platformLimit: { platform: "Shopify" }
      },
      { title: "Missing meta description", severity: "warning", fix: "Write one.", scoreGain: 4, priority: 3 },
      { title: "Missing meta description", severity: "warning", fix: "Write one.", scoreGain: 4, priority: 4 },
      { title: "Images missing alt text", severity: "warning", fix: "Add alt.", scoreGain: 1, priority: 5 }
    ]
  });
  assert.deepEqual(
    tasks.map((task) => task.title),
    ["Page blocked by noindex", "Missing meta description", "Missing H1"]
  );
  const email = buildWeeklyTasks({ appOrigin: ORIGIN, host: "acme.dev", reportId: "r1", tasks, unsubscribeUrl: "u" });
  assert.equal(email.subject, "This week's three fixes for acme.dev");
  assert.match(email.text, /1\. Page blocked by noindex\. Remove noindex\. About \+9 points\./);
  assert.equal(isoWeekKey(MONDAY), "2026-W50");
});

test("paying owners get one weekly tasks email per week, and the tips and offers switch stops it", async () => {
  const { env, db, sent } = makeEnv();
  const report = {
    url: "https://acme.dev/",
    findings: [{ title: "Missing H1", severity: "warning", fix: "Add one H1." }],
    repairPlan: [{ title: "Missing H1", severity: "warning", fix: "Add one H1.", scoreGain: 3, priority: 1 }]
  };
  for (const [email, plan] of [
    ["pro@acme.dev", "proof_monitoring"],
    ["quiet@acme.dev", "proof_monitoring"]
  ]) {
    grantPlan(db, email, plan);
    db.insert("audit_reports", {
      id: `report-${email}`,
      url: "https://acme.dev/",
      origin: "https://acme.dev",
      score: 90,
      summary_json: "{}",
      report_json: JSON.stringify(report),
      owner_email: email,
      target_host: "acme.dev",
      created_at: "2026-12-06T10:00:00Z",
      updated_at: "2026-12-06T10:00:00Z"
    });
  }
  db.insert("audit_reports", {
    id: "report-free",
    url: "https://free.dev/",
    origin: "https://free.dev",
    score: 50,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    owner_email: "free@acme.dev",
    target_host: "free.dev",
    created_at: "2026-12-06T10:00:00Z",
    updated_at: "2026-12-06T10:00:00Z"
  });
  db.insert("email_preferences", {
    owner_email: "quiet@acme.dev",
    marketing_emails: "off",
    unsubscribe_token: "a".repeat(48),
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });

  await sendLifecycleEmails(env, { now: new Date("2026-12-08T09:00:00Z"), appOrigin: ORIGIN });
  assert.equal(
    sent.filter((message) => /week's (three )?fix(es)? for/.test(message.subject)).length,
    0,
    "only sent on Mondays"
  );
  await sendLifecycleEmails(env, { now: MONDAY, appOrigin: ORIGIN });
  await sendLifecycleEmails(env, { now: MONDAY, appOrigin: ORIGIN });
  const weekly = sent.filter((message) => /week's (three )?fix(es)? for/.test(message.subject));
  assert.deepEqual(
    weekly.map((message) => message.to),
    ["pro@acme.dev"]
  );
  assert.match(weekly[0].text, /Missing H1/);
  assert.match(weekly[0].text, /Stop tips and offers like this: .*\/email\/unsubscribe\/[a-f0-9]{48}\/marketing$/m);
});

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: "jwk" }), kid: "test-key", use: "sig", alg: "RS256" };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function idToken(claims, { kid = "test-key" } = {}) {
  const head = `${b64({ alg: "RS256", kid, typ: "JWT" })}.${b64(claims)}`;
  const signature = createSign("RSA-SHA256").update(head).sign(keys.privateKey).toString("base64url");
  return `${head}.${signature}`;
}

const SSO_ENV = {
  GOOGLE_SSO_CLIENT_ID: "google-client",
  GOOGLE_SSO_CLIENT_SECRET: "google-secret",
  MICROSOFT_SSO_CLIENT_ID: "ms-client",
  MICROSOFT_SSO_CLIENT_SECRET: "ms-secret"
};

async function withProvider(tokenFor, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (/certs$|discovery\/v2\.0\/keys$/.test(url)) return Response.json({ keys: [jwk] });
    if (/oauth2\.googleapis\.com\/token|oauth2\/v2\.0\/token/.test(url)) {
      return Response.json({ id_token: tokenFor(new URLSearchParams(String(init.body))) });
    }
    return original(input, init);
  };
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("id tokens are checked for signature, issuer, audience, expiry, nonce and a verified email", async () => {
  const google = ssoProvider(SSO_ENV, "google");
  const microsoft = ssoProvider(SSO_ENV, "microsoft");
  const now = Math.floor(Date.now() / 1000);
  const base = {
    iss: "https://accounts.google.com",
    aud: "google-client",
    exp: now + 600,
    iat: now,
    nonce: "n1",
    email: "Ana@Agency.dev",
    email_verified: true,
    hd: "agency.dev"
  };
  await withProvider(
    () => "",
    async () => {
      const ok = await verifyIdToken(SSO_ENV, google, idToken(base), { nonce: "n1" });
      assert.deepEqual(ok.identity, { email: "ana@agency.dev", hostedDomain: "agency.dev", subject: "" });
      const reason = async (claims, nonce = "n1") =>
        (await verifyIdToken(SSO_ENV, google, idToken({ ...base, ...claims }), { nonce })).reason;
      assert.equal(await reason({ aud: "someone-else" }), "audience");
      assert.equal(await reason({ iss: "https://evil.test" }), "issuer");
      assert.equal(await reason({ exp: now - 3600 }), "expired");
      assert.equal(await reason({}, "other"), "nonce");
      assert.equal(await reason({ email_verified: false }), "unverified-email");
      const tampered = `${idToken(base).slice(0, -6)}AAAAAA`;
      assert.equal((await verifyIdToken(SSO_ENV, google, tampered, { nonce: "n1" })).reason, "signature");

      const tid = "11111111-2222-3333-4444-555555555555";
      const ms = { ...base, aud: "ms-client", iss: `https://login.microsoftonline.com/${tid}/v2.0`, tid, oid: "o1" };
      assert.equal((await verifyIdToken(SSO_ENV, microsoft, idToken(ms), { nonce: "n1" })).reason, "unverified-email");
      const edov = await verifyIdToken(SSO_ENV, microsoft, idToken({ ...ms, xms_edov: true }), { nonce: "n1" });
      assert.equal(edov.identity.email, "ana@agency.dev");
      const consumer = "9188040d-6c67-4c5b-b112-36a304b66dad";
      const personal = {
        ...ms,
        xms_edov: true,
        tid: consumer,
        iss: `https://login.microsoftonline.com/${consumer}/v2.0`
      };
      assert.equal((await verifyIdToken(SSO_ENV, microsoft, idToken(personal), { nonce: "n1" })).reason, "issuer");
    }
  );
});

const RETURN_TO = `/beta/reports/r1?url=${encodeURIComponent("https://shop.example/pricing")}`;

test("Google sign-in ends in the same session as the email link, only for Agency teams, and can be required", async () => {
  const off = makeEnv();
  assert.deepEqual((await call(off.env, "/api/sso/providers")).json.providers, []);

  const { env, db } = makeEnv(SSO_ENV);
  assert.deepEqual(
    (await call(env, "/api/sso/providers")).json.providers.map((p) => p.id),
    ["google", "microsoft"]
  );

  async function signInWithGoogle(email, hd = "agency.dev") {
    const start = await call(env, `/api/sso/google/start?returnTo=${encodeURIComponent(RETURN_TO)}`);
    assert.equal(start.status, 303);
    const location = new URL(start.headers.get("location"));
    assert.equal(location.origin + location.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(location.searchParams.get("code_challenge_method"), "S256");
    assert.equal(location.searchParams.get("redirect_uri"), `${ORIGIN}/api/sso/google/callback`);
    const state = location.searchParams.get("state");
    const nonce = location.searchParams.get("nonce");
    const stateCookie = start.headers.getSetCookie()[0].split(";")[0];
    return withProvider(
      (params) => {
        assert.ok(params.get("code_verifier"));
        const now = Math.floor(Date.now() / 1000);
        return idToken({
          iss: "https://accounts.google.com",
          aud: "google-client",
          exp: now + 600,
          iat: now,
          nonce,
          email,
          email_verified: true,
          hd
        });
      },
      () => call(env, `/api/sso/google/callback?code=c1&state=${state}`, { cookie: stateCookie })
    );
  }

  const stranger = await signInWithGoogle("solo@agency.dev");
  assert.equal(stranger.headers.get("location"), `${ORIGIN}/beta?sso=not-agency`);

  grantPlan(db, "boss@agency.dev");
  const owner = await signInWithGoogle("boss@agency.dev");
  assert.equal(owner.headers.get("location"), `${ORIGIN}${RETURN_TO}`, "the checked page comes back with you");
  const session = owner.headers.getSetCookie().find((c) => c.startsWith("__Host-sfk_session="));
  assert.ok(session, "SSO sets the normal session cookie");
  const me = await call(env, "/api/beta/session", { cookie: session.split(";")[0] });
  assert.equal(me.json.ownerEmail, "boss@agency.dev");

  const replay = await call(env, "/api/sso/google/callback?code=c1&state=nope");
  assert.match(replay.headers.get("location"), /sso=expired/);

  const ownerCookie = signIn(db, "boss@agency.dev");
  const settings = await call(env, "/api/sso/settings", {
    method: "POST",
    cookie: ownerCookie,
    body: { requireSso: true }
  });
  assert.equal(settings.status, 200, settings.text);
  assert.equal(settings.json.requireSso, true);
  assert.equal(settings.json.verified, false);
  const record = settings.json.verification;
  assert.equal(record.name, "_seofixkit-sso.agency.dev");
  assert.match(record.value, /^seofixkit-sso=/);
  const unverifiedLink = await call(env, "/api/access/request", { method: "POST", body: { email: "new@agency.dev" } });
  assert.notEqual(unverifiedLink.json?.code, "SSO_REQUIRED", "an unverified domain never blocks email links");
  assert.match((await signInWithGoogle("new@agency.dev")).headers.get("location"), /sso=not-agency/);

  grantPlan(db, "squatter@elsewhere.dev");
  const squatter = signIn(db, "squatter@elsewhere.dev");
  assert.equal(
    (await call(env, "/api/sso/verify", { method: "POST", cookie: squatter })).status,
    409,
    "only the domain's own account can verify it"
  );

  async function withDns(answers, run) {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) =>
      String(input).startsWith("https://cloudflare-dns.com/dns-query")
        ? Response.json({ Answer: answers(new URL(String(input)).searchParams.get("name")) })
        : original(input, init);
    try {
      return await run();
    } finally {
      globalThis.fetch = original;
    }
  }
  const missing = await withDns(
    () => [],
    () => call(env, "/api/sso/verify", { method: "POST", cookie: ownerCookie })
  );
  assert.equal(missing.status, 409);
  const verified = await withDns(
    (name) => (name === record.name ? [{ data: `"${record.value}"` }] : []),
    () => call(env, "/api/sso/verify", { method: "POST", cookie: ownerCookie })
  );
  assert.equal(verified.status, 200, verified.text);
  assert.equal(verified.json.verified, true);
  const personal = signIn(db, "me@gmail.com");
  grantPlan(db, "me@gmail.com");
  assert.equal(
    (await call(env, "/api/sso/settings", { method: "POST", cookie: personal, body: { requireSso: true } })).status,
    400
  );

  const link = await call(env, "/api/access/request", { method: "POST", body: { email: "new@agency.dev" } });
  assert.equal(link.status, 403);
  assert.equal(link.json.code, "SSO_REQUIRED");
  const teammate = await signInWithGoogle("new@agency.dev");
  assert.equal(teammate.headers.get("location"), `${ORIGIN}${RETURN_TO}`);
  const notWorkspace = await signInWithGoogle("other@agency.dev", "");
  assert.match(notWorkspace.headers.get("location"), /sso=workspace-required/);
});
