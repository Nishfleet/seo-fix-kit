import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { deliverApiWebhooks } from "../worker/lib/webhooks.js";
import {
  PUSH_KINDS,
  b64urlDecode,
  b64urlEncode,
  deliverPushToUser,
  encryptPushPayload,
  isPushEndpoint,
  alertHost,
  pushMessage,
  sendPush,
  vapidAuthorization
} from "../worker/lib/web-push.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const subtle = globalThis.crypto.subtle;

async function importEcdhPrivate(d, publicKey) {
  const raw = b64urlDecode(publicKey);
  return subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", d, x: b64urlEncode(raw.slice(1, 33)), y: b64urlEncode(raw.slice(33)), ext: true },
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
}

async function hkdf(salt, ikm, info, length) {
  const key = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

async function decryptPush(body, uaPrivateKey, uaPublic, auth) {
  const salt = body.slice(0, 16);
  const idLength = body[20];
  const asPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);
  const asKey = await subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: asKey }, uaPrivateKey, 256));
  const text = new TextEncoder();
  const ikm = await hkdf(
    b64urlDecode(auth),
    secret,
    new Uint8Array([...text.encode("WebPush: info\0"), ...b64urlDecode(uaPublic), ...asPublic]),
    32
  );
  const cek = await hkdf(salt, ikm, text.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, text.encode("Content-Encoding: nonce\0"), 12);
  const key = await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ciphertext));
  assert.equal(plain.at(-1), 2, "the last record ends with the 0x02 delimiter");
  return new TextDecoder().decode(plain.slice(0, -1));
}

async function browserKeys() {
  const pair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const p256dh = b64urlEncode(new Uint8Array(await subtle.exportKey("raw", pair.publicKey)));
  const auth = b64urlEncode(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  return { privateKey: pair.privateKey, p256dh, auth };
}

async function vapidKeys() {
  const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = b64urlEncode(new Uint8Array(await subtle.exportKey("raw", pair.publicKey)));
  const { d } = await subtle.exportKey("jwk", pair.privateKey);
  return { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: d, verifyKey: pair.publicKey };
}

test("encryption matches the RFC 8291 worked example byte for byte", async () => {
  const asPublic = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const privateKey = await importEcdhPrivate("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", asPublic);
  const publicKey = await subtle.importKey(
    "raw",
    b64urlDecode(asPublic),
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []
  );
  const body = await encryptPushPayload({
    payload: "When I grow up, I want to be a watermelon",
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
    salt: b64urlDecode("DGv6ra1nlYgDCS1FRnbzlw"),
    localKeys: { privateKey, publicKey }
  });
  assert.equal(
    b64urlEncode(body),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  );
});

test("any payload a browser can hold decrypts back to itself with the browser's own key", async () => {
  const keys = await browserKeys();
  for (const payload of ["", "a", "é ✓ 漢字", "x".repeat(3000), JSON.stringify({ title: "T", url: "/beta" })]) {
    const body = await encryptPushPayload({ payload, p256dh: keys.p256dh, auth: keys.auth });
    assert.equal(await decryptPush(body, keys.privateKey, keys.p256dh, keys.auth), payload);
  }
  await assert.rejects(encryptPushPayload({ payload: "x".repeat(5000), p256dh: keys.p256dh, auth: keys.auth }));
  await assert.rejects(encryptPushPayload({ payload: "x", p256dh: b64urlEncode(new Uint8Array(33)), auth: keys.auth }));
});

test("the VAPID token is a valid ES256 JWT for the push service's origin that expires within a day", async () => {
  const env = { ...(await vapidKeys()), VAPID_SUBJECT: "mailto:ops@example.com" };
  const now = Date.UTC(2026, 11, 5);
  const header = await vapidAuthorization(env, "https://fcm.googleapis.com/fcm/send/abc", now);
  const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(key, env.VAPID_PUBLIC_KEY);
  const [head, claims, signature] = token.split(".");
  assert.deepEqual(JSON.parse(new TextDecoder().decode(b64urlDecode(head))), { typ: "JWT", alg: "ES256" });
  const parsed = JSON.parse(new TextDecoder().decode(b64urlDecode(claims)));
  assert.equal(parsed.aud, "https://fcm.googleapis.com");
  assert.equal(parsed.sub, "mailto:ops@example.com");
  assert.ok(parsed.exp > now / 1000 && parsed.exp <= now / 1000 + 86400);
  const ok = await subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    env.verifyKey,
    b64urlDecode(signature),
    new TextEncoder().encode(`${head}.${claims}`)
  );
  assert.ok(ok);
});

test("only https push services from the browser vendors are accepted as endpoints", () => {
  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/x",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://web.push.apple.com/QK",
    "https://wns2-par02p.notify.windows.com/w/?token=x"
  ])
    assert.ok(isPushEndpoint(endpoint), endpoint);
  for (const endpoint of [
    "http://fcm.googleapis.com/fcm/send/x",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com.evil.test/x",
    "https://evilpush.apple.com.example/x",
    "https://169.254.169.254/latest",
    "https://localhost/x",
    "not a url",
    ""
  ])
    assert.equal(isPushEndpoint(endpoint), false, endpoint);
});

test("every push kind turns into a short title, body and an in-app link", () => {
  const data = {
    url: "https://shop.example/",
    report_id: "r1",
    critical: [{ title: "Homepage is now noindex", after: "noindex" }],
    critical_count: 2,
    drops: [{ keyword: "shoes", from: 3, to: 12 }],
    traffic_drop: { site: "https://shop.example/", click_drop_percent: 40 },
    repair_action: { issue_title: "Missing title", report_id: "r1" },
    connection: { service: "Search Console", reason: "token revoked" },
    crawlers: [{ crawler: "GPTBot" }],
    site: { host: "shop.example" },
    audit: { url: "https://shop.example/", error: "timeout" },
    title: "Assigned to you: Missing title"
  };
  for (const kind of Object.keys(PUSH_KINDS)) {
    const message = pushMessage(kind, data, ORIGIN);
    assert.ok(message.title.length > 0 && message.title.length <= 120, kind);
    assert.ok(message.body.length <= 240, kind);
    assert.doesNotMatch(`${message.title} ${message.body}`, /[*<>|]/, `${kind} has no chat markup`);
    assert.equal(new URL(message.url).origin, ORIGIN, `${kind} links into the app: ${message.url}`);
  }
  assert.equal(pushMessage("page.critical_change", data, ORIGIN).body, "Homepage is now noindex: noindex and 1 more");
});

function makeEnv(extra = {}) {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_APP_ORIGIN: ORIGIN,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `m${sent.length}` };
      }
    },
    ...extra
  };
  return { env, sent };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.30", "user-agent": "push-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const response = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text };
}

async function signIn(env, sent, email) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/access/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.30" },
      body: JSON.stringify({ token })
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  return response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session="))
    .split(";")[0];
}

function capturePushes(t, status = 201) {
  const pushes = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!isPushEndpoint(url)) return original(input, init);
    pushes.push({ url, headers: init.headers, body: new Uint8Array(init.body) });
    return new Response(null, { status });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return pushes;
}

test("a person turns push on, gets a test, and a gone device is dropped", async (t) => {
  const keys = await vapidKeys();
  const { env, sent } = makeEnv(keys);
  const cookie = await signIn(env, sent, "owner@example.com");

  const off = await call(makeEnv().env, "/api/push", { cookie });
  assert.notEqual(off.status, 500);

  const settings = await call(env, "/api/push", { cookie });
  assert.equal(settings.status, 200, settings.text);
  assert.equal(settings.json.configured, true);
  assert.equal(settings.json.publicKey, keys.VAPID_PUBLIC_KEY);

  const browser = await browserKeys();
  const endpoint = "https://fcm.googleapis.com/fcm/send/device-1";
  const bad = await call(env, "/api/push/subscriptions", {
    method: "POST",
    cookie,
    body: { endpoint: "https://attacker.example/x", keys: { p256dh: browser.p256dh, auth: browser.auth } }
  });
  assert.equal(bad.status, 400);
  const saved = await call(env, "/api/push/subscriptions", {
    method: "POST",
    cookie,
    body: { endpoint, keys: { p256dh: browser.p256dh, auth: browser.auth }, deviceLabel: "Chrome on Mac" }
  });
  assert.equal(saved.status, 200, saved.text);
  assert.ok(saved.json.subscription.kinds.includes("traffic.dropped"));

  const pushes = capturePushes(t);
  const tested = await call(env, "/api/push/test", { method: "POST", cookie, body: { endpoint } });
  assert.equal(tested.status, 200, tested.text);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].headers["content-encoding"], "aes128gcm");
  assert.match(pushes[0].headers.authorization, /^vapid t=/);
  const message = JSON.parse(await decryptPush(pushes[0].body, browser.privateKey, browser.p256dh, browser.auth));
  assert.equal(message.title, "Push alerts are on");

  globalThis.fetch = async () => new Response(null, { status: 410 });
  const gone = await call(env, "/api/push/test", { method: "POST", cookie, body: { endpoint } });
  assert.equal(gone.status, 410);
  assert.equal((await call(env, "/api/push", { cookie })).json.subscriptions.length, 0);
});

test("workspace alerts reach the owner and opted-in teammates, and assignments reach only the assignee", async (t) => {
  const keys = await vapidKeys();
  const { env } = makeEnv(keys);
  const db = env.WAITLIST_DB;
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO team_members (id, owner_email, member_email, role, status, created_at, updated_at) VALUES (?, ?, ?,
        'viewer', 'active', ?, ?)`
    )
    .bind("m1", "owner@example.com", "mate@example.com", now, now)
    .run();
  const devices = {};
  for (const [email, kinds] of [
    ["owner@example.com", ["traffic.dropped"]],
    ["mate@example.com", ["traffic.dropped", "issue.assigned"]],
    ["stranger@example.com", ["traffic.dropped"]],
    ["quiet@example.com", ["rank.dropped"]]
  ]) {
    const browser = await browserKeys();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${email}`;
    devices[endpoint] = { ...browser, email };
    await db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_email, endpoint, p256dh, auth, kinds_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), email, endpoint, browser.p256dh, browser.auth, JSON.stringify(kinds), now, now)
      .run();
  }
  const pushes = capturePushes(t);
  await deliverApiWebhooks(env, "owner@example.com", "traffic.dropped", {
    traffic_drop: { site: "https://shop.example/", click_drop_percent: 42 }
  });
  assert.deepEqual(pushes.map((push) => devices[push.url].email).sort(), ["mate@example.com", "owner@example.com"]);
  const first = devices[pushes[0].url];
  const message = JSON.parse(await decryptPush(pushes[0].body, first.privateKey, first.p256dh, first.auth));
  assert.ok(message.title);
  assert.equal(new URL(message.url).origin, ORIGIN);

  pushes.length = 0;
  await deliverApiWebhooks(env, "owner@example.com", "issue.assigned", { title: "x" });
  assert.equal(pushes.length, 0, "assignments never fan out to the whole workspace");
  await deliverPushToUser(env, "mate@example.com", "issue.assigned", { title: "Assigned to you: Missing title" });
  assert.deepEqual(
    pushes.map((push) => devices[push.url].email),
    ["mate@example.com"]
  );

  pushes.length = 0;
  const { env: unconfigured } = makeEnv();
  unconfigured.WAITLIST_DB = db;
  await deliverApiWebhooks(unconfigured, "owner@example.com", "traffic.dropped", {});
  assert.equal(pushes.length, 0, "nothing is sent until the VAPID keys are set");
});

test("workspace pushes reach only teammates who can see that site", async (t) => {
  const keys = await vapidKeys();
  const { env } = makeEnv(keys);
  const db = env.WAITLIST_DB;
  const now = new Date().toISOString();
  const devices = {};
  for (const [email, hosts] of [
    ["owner@example.com", null],
    ["all@example.com", []],
    ["shop@example.com", ["shop.example"]],
    ["blog@example.com", ["blog.example"]]
  ]) {
    if (hosts) {
      await db
        .prepare(
          `INSERT INTO team_members (id, owner_email, member_email, role, status, created_at, updated_at) VALUES (?, ?, ?,
            'editor', 'active', ?, ?)`
        )
        .bind(crypto.randomUUID(), "owner@example.com", email, now, now)
        .run();
      for (const host of hosts) {
        await db
          .prepare(`INSERT INTO team_member_hosts (owner_email, member_email, host, created_at) VALUES (?, ?, ?, ?)`)
          .bind("owner@example.com", email, host, now)
          .run();
      }
    }
    const browser = await browserKeys();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${email}`;
    devices[endpoint] = { ...browser, email };
    await db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_email, endpoint, p256dh, auth, kinds_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        email,
        endpoint,
        browser.p256dh,
        browser.auth,
        JSON.stringify(["traffic.dropped", "connection.broken", "site.expiring"]),
        now,
        now
      )
      .run();
  }
  const pushes = capturePushes(t);
  const who = () => pushes.map((push) => devices[push.url].email).sort();
  await deliverApiWebhooks(env, "owner@example.com", "traffic.dropped", {
    traffic_drop: { site: "https://www.shop.example/", click_drop_percent: 42 }
  });
  assert.deepEqual(who(), ["all@example.com", "owner@example.com", "shop@example.com"]);
  pushes.length = 0;
  await deliverApiWebhooks(env, "owner@example.com", "site.expiring", { site: { host: "blog.example" } });
  assert.deepEqual(who(), ["all@example.com", "blog@example.com", "owner@example.com"]);
  pushes.length = 0;
  await deliverApiWebhooks(env, "owner@example.com", "connection.broken", {
    connection: { service: "Search Console" }
  });
  assert.deepEqual(
    who(),
    ["all@example.com", "owner@example.com"],
    "an alert with no site skips site-limited teammates"
  );

  assert.equal(alertHost({ audit: { url: "https://shop.example/a" } }), "shop.example");
  assert.equal(alertHost({ repair_action: { page_url: "/pricing" } }), "");
  assert.equal(alertHost({ url: "https://www.blog.example/" }), "blog.example");
});

test("a viewer teammate can manage push on their own device", async () => {
  const keys = await vapidKeys();
  const { env, sent } = makeEnv(keys);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO team_members (id, owner_email, member_email, role, status, created_at, updated_at) VALUES (?, ?, ?,
      'viewer', 'active', ?, ?)`
  )
    .bind("m2", "owner@example.com", "viewer@example.com", now, now)
    .run();
  const cookie = await signIn(env, sent, "viewer@example.com");
  const browser = await browserKeys();
  const saved = await call(env, "/api/push/subscriptions", {
    method: "POST",
    cookie,
    body: { endpoint: "https://web.push.apple.com/viewer", keys: { p256dh: browser.p256dh, auth: browser.auth } }
  });
  assert.equal(saved.status, 200, saved.text);
  const row = await env.WAITLIST_DB.prepare(`SELECT user_email FROM push_subscriptions`).first();
  assert.equal(row.user_email, "viewer@example.com");
});

test("a push service that never answers is cut off instead of hanging the caller", async () => {
  const keys = await vapidKeys();
  const device = await browserKeys();
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: device.p256dh,
    auth: device.auth
  };
  const hung = (_url, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  const keepAlive = setTimeout(() => {}, 5000);
  try {
    await assert.rejects(
      sendPush(keys, subscription, { title: "t", body: "b" }, { fetcher: hung, timeoutMs: 20 }),
      (error) => error.name === "TimeoutError"
    );
  } finally {
    clearTimeout(keepAlive);
  }
});
