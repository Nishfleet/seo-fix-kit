import { workspaceSeats } from "./team-seats.js";
import { alertParts } from "./slack.js";
import { cleanText, parseJson } from "./text.js";
import { bareSiteHost, canReachMember } from "../../shared/team-access.js";
import { memberHostsByEmail } from "./team-sites.js";
import { safeFetch } from "../../shared/url-safety.js";
import { queueAlert } from "./alert-outbox.js";
import { sendFailureIsRetryable } from "./email-guard.js";

/** @typedef {import("./slack.js").SlackEventData & { title?: string, body?: string, tag?: string, host?: string, target_url?: string, audit?: { target_host?: string }, repair_action?: { page_url?: string }, traffic_drop?: { site_url?: string } }} PushEventData */
/** @typedef {{ title: string, body: string, url: string, tag: string }} PushMessage */
/** @typedef {{ endpoint: string, p256dh: string, auth: string }} PushSubscriptionKeys */
/** @typedef {PushSubscriptionKeys & { id: string, user_email: string, kinds_json: string, failures: number | null, last_sent_at: string | null }} PushSubscriptionRow A push_subscriptions row */
/** @typedef {{ fetcher?: (input: string, init?: RequestInit) => Promise<Response>, ttl?: number, urgency?: string, timeoutMs?: number }} PushOptions */

export const PUSH_KINDS = Object.freeze({
  "page.critical_change": "A critical change on a page",
  "traffic.dropped": "Search clicks drop",
  "rank.dropped": "Rankings drop",
  "rank.improved": "Rankings rise or enter the top 3 or 10",
  "rank.page_changed": "A different page ranks for a keyword",
  "content.grade_dropped": "A page falls behind its top results",
  "repair_action.regressed": "A fixed problem comes back",
  "connection.broken": "A connection stops working",
  "review.low_star": "A new 1 or 2 star review",
  "listing.status_changed": "Google suspends or restores your Business Profile",
  "review.reply_rejected": "Google rejects an automatic review reply",
  "link.lost": "A strong link to your site is gone",
  "link.gained": "A strong new link to your site",
  "crawlers.silent": "Search or AI crawlers stop visiting",
  "site.expiring": "A domain or certificate is about to expire",
  "audit.failed": "An audit fails",
  "issue.assigned": "A problem is assigned to you",
  "comment.mentioned": "Someone mentions you in a comment"
});

export const DEFAULT_PUSH_KINDS = Object.freeze([
  "page.critical_change",
  "traffic.dropped",
  "repair_action.regressed",
  "connection.broken",
  "review.low_star",
  "listing.status_changed",
  "review.reply_rejected",
  "link.lost",
  "issue.assigned",
  "comment.mentioned"
]);

const PERSONAL_KINDS = new Set(["issue.assigned", "comment.mentioned"]);

const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/,
  /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/
];

const MAX_FAILURES = 5;
const RECORD_SIZE = 4096;
const encoder = new TextEncoder();

/** @param {ArrayBuffer | Uint8Array} bytes */
export function b64urlEncode(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @param {unknown} value */
export function b64urlDecode(value) {
  const text = String(value || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const binary = atob(text + "=".repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** @param {...Uint8Array} parts */
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** @param {unknown} value */
export function isPushEndpoint(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((pattern) => pattern.test(url.hostname));
  } catch {
    return false;
  }
}

/** @param {unknown} kinds */
export function cleanPushKinds(kinds) {
  const list = Array.isArray(kinds) ? kinds.map(String).filter((kind) => Object.hasOwn(PUSH_KINDS, kind)) : [];
  return [...new Set(list)];
}

/** @param {Env} env */
export function pushConfigured(env) {
  return Boolean(env?.VAPID_PUBLIC_KEY && env?.VAPID_PRIVATE_KEY);
}

/** @param {Uint8Array} salt @param {Uint8Array} ikm @param {Uint8Array} info @param {number} length */
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

/** @param {{ payload: string | Uint8Array, p256dh: unknown, auth: unknown, salt?: Uint8Array, localKeys?: CryptoKeyPair }} input */
export async function encryptPushPayload({ payload, p256dh, auth, salt, localKeys }) {
  const uaPublic = b64urlDecode(p256dh);
  const authSecret = b64urlDecode(auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("The push key is not a P-256 public key.");
  if (authSecret.length !== 16) throw new Error("The push auth secret must be 16 bytes.");
  const keys =
    localKeys ||
    /** @type {CryptoKeyPair} an ECDH key is a pair */ (
      await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
    );
  const asPublic = new Uint8Array(
    /** @type {ArrayBuffer} raw export */ (await crypto.subtle.exportKey("raw", keys.publicKey))
  );
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      /** @type {SubtleCryptoDeriveKeyAlgorithm} workers-types spells the WebCrypto "public" member $public */ ({
        name: "ECDH",
        public: uaKey
      }),
      keys.privateKey,
      256
    )
  );
  const keyInfo = concat(encoder.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const recordSalt = salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(recordSalt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(recordSalt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);
  const plaintext = concat(typeof payload === "string" ? encoder.encode(payload) : payload, new Uint8Array([2]));
  if (plaintext.length + 16 > RECORD_SIZE) throw new Error("The push message is too long.");
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext));
  const header = new Uint8Array(21);
  header.set(recordSalt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  return concat(header, asPublic, ciphertext);
}

/** @param {Env} env */
async function vapidSigningKey(env) {
  const publicKey = b64urlDecode(env.VAPID_PUBLIC_KEY);
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: String(env.VAPID_PRIVATE_KEY),
      x: b64urlEncode(publicKey.slice(1, 33)),
      y: b64urlEncode(publicKey.slice(33, 65)),
      ext: true
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
}

/** @param {Env} env @param {string} endpoint @param {number} [now] */
export async function vapidAuthorization(env, endpoint, now = Date.now()) {
  const audience = new URL(endpoint).origin;
  const subject = String(env.VAPID_SUBJECT || "mailto:support@seofixkit.com");
  const header = b64urlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(
    encoder.encode(JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }))
  );
  const unsigned = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    await vapidSigningKey(env),
    encoder.encode(unsigned)
  );
  return `vapid t=${unsigned}.${b64urlEncode(signature)}, k=${env.VAPID_PUBLIC_KEY}`;
}

const PUSH_TIMEOUT_MS = 8000;

/** @param {Env} env @param {PushSubscriptionKeys} subscription @param {PushMessage} message @param {PushOptions} [options] */
export async function sendPush(
  env,
  subscription,
  message,
  { fetcher = safeFetch, ttl = 86400, urgency = "normal", timeoutMs = PUSH_TIMEOUT_MS } = {}
) {
  if (!isPushEndpoint(subscription.endpoint)) return { ok: false, gone: true, status: 0 };
  const body = await encryptPushPayload({
    payload: JSON.stringify(message),
    p256dh: subscription.p256dh,
    auth: subscription.auth
  });
  const response = await fetcher(subscription.endpoint, {
    method: "POST",
    headers: {
      authorization: await vapidAuthorization(env, subscription.endpoint),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(ttl),
      urgency,
      ...(message.tag
        ? {
            topic: String(message.tag)
              .replace(/[^A-Za-z0-9_-]/g, "")
              .slice(0, 32)
          }
        : {})
    },
    body,
    signal: AbortSignal.timeout(timeoutMs)
  });
  return { ok: response.ok, gone: response.status === 404 || response.status === 410, status: response.status };
}

/** @param {unknown} value */
function safeHost(value) {
  try {
    return new URL(String(value)).hostname.replace(/^www\./, "");
  } catch {
    return "your site";
  }
}

/** @param {unknown} value */
const stripMarkup = (value) =>
  String(value || "")
    .replace(/<([^|>]+)\|([^>]+)>/g, "$2")
    .replace(/[*_`]/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** @param {string} eventType @param {PushEventData} [data] @param {string} [origin] @returns {PushMessage} */
export function pushMessage(eventType, data = {}, origin = "https://seofixkit.com") {
  if (eventType === "issue.assigned" || eventType === "comment.mentioned") {
    return {
      title: cleanText(
        data.title || (eventType === "issue.assigned" ? "A problem was assigned to you" : "You were mentioned"),
        120
      ),
      body: cleanText(data.body || "", 240),
      url: String(data.url || "").startsWith(`${origin}/`) ? String(data.url) : `${origin}/beta`,
      tag: cleanText(data.tag || "assigned", 64)
    };
  }
  if (eventType === "page.critical_change") {
    const site = safeHost(data.url);
    const first = Array.isArray(data.critical) ? data.critical[0] : null;
    const count = Number(data.critical_count || data.critical?.length || 1);
    return {
      title: cleanText(`Critical SEO change on ${site}`, 120),
      body: cleanText(
        first
          ? `${first.title}${first.after ? `: ${first.after}` : ""}${count > 1 ? ` and ${count - 1} more` : ""}`
          : "",
        240
      ),
      url: data.report_id ? `${origin}/beta/reports/${encodeURIComponent(data.report_id)}` : `${origin}/beta`,
      tag: cleanText(`critical-${site}`, 64)
    };
  }
  const parts = alertParts(eventType, data, origin);
  const firstLine = stripMarkup(parts.body)
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  return {
    title: cleanText(stripMarkup(parts.header), 120),
    body: cleanText(firstLine || stripMarkup(parts.text), 240),
    url: parts.action?.url || `${origin}/beta`,
    tag: cleanText(eventType, 64)
  };
}

/** @param {Env} env @param {string[]} emails */
async function subscriptionsFor(env, emails) {
  if (!emails.length) return [];
  /** @type {D1Result<PushSubscriptionRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM push_subscriptions WHERE user_email IN (${emails.map(() => "?").join(", ")}) LIMIT 50`
  )
    .bind(...emails)
    .all();
  return rows.results || [];
}

/** @param {PushEventData} [data] */
export function alertHost(data = {}) {
  const candidates = [
    data.host,
    data.site?.host,
    data.site?.url,
    data.url,
    data.target_url,
    data.traffic_drop?.site_url,
    data.traffic_drop?.site,
    data.audit?.target_host,
    data.audit?.url,
    data.repair_action?.page_url
  ];
  for (const value of candidates) {
    const raw = String(value || "").trim();
    if (!raw || raw.startsWith("/")) continue;
    const host = bareSiteHost(raw);
    if (host.includes(".")) return host;
  }
  return "";
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
async function workspaceEmails(env, ownerEmail, host) {
  const [rows, hosts, seats] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT id, member_email FROM team_members WHERE owner_email = ? AND status = 'active' AND (revoked_at IS NULL OR
        revoked_at = '') LIMIT 20`
    )
      .bind(ownerEmail)
      .all(),
    memberHostsByEmail(env, ownerEmail),
    workspaceSeats(env, ownerEmail)
  ]);
  const members = (rows.results || [])
    .filter((row) => seats.seated.has(String(row.id)))
    .map((row) => String(row.member_email))
    .filter((email) => canReachMember(hosts.get(email), host));
  return [ownerEmail, ...members];
}

const PUSH_RETRY_TTL_MS = 24 * 3_600_000;

/** @param {Env} env @param {PushSubscriptionRow} row @param {PushMessage} message @param {PushOptions} options @param {unknown} error */
const queuePush = (env, row, message, { ttl, urgency }, error) =>
  queueAlert(env, {
    channel: "push",
    ownerEmail: String(row.user_email),
    recipient: String(row.id),
    message: { message, ttl, urgency },
    error,
    ttlMs: PUSH_RETRY_TTL_MS
  });

/** @param {Env} env @param {PushSubscriptionRow[]} rows @param {string} eventType @param {PushMessage} message @param {PushOptions} options */
async function deliverToSubscriptions(env, rows, eventType, message, options) {
  let sent = 0;
  for (const row of rows) {
    if (!parseJson(row.kinds_json, []).includes(eventType)) continue;
    const now = new Date().toISOString();
    try {
      const result = await sendPush(env, row, message, options);
      if (result.ok) {
        sent += 1;
        await env.WAITLIST_DB.prepare(`UPDATE push_subscriptions SET failures = 0, last_sent_at = ? WHERE id = ?`)
          .bind(now, row.id)
          .run();
      } else if (result.gone || Number(row.failures || 0) + 1 >= MAX_FAILURES) {
        await env.WAITLIST_DB.prepare(`DELETE FROM push_subscriptions WHERE id = ?`).bind(row.id).run();
      } else {
        await env.WAITLIST_DB.prepare(`UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?`)
          .bind(row.id)
          .run();
        if (sendFailureIsRetryable({ status: result.status })) await queuePush(env, row, message, options, result);
      }
    } catch (error) {
      console.error("Push delivery failed", /** @type {Error | undefined} */ (error)?.message || error);
      await queuePush(env, row, message, options, error);
    }
  }
  return sent;
}

/** @param {Env} env @param {unknown} ownerEmail @param {string} eventType @param {PushEventData} [data] @param {PushOptions} [options] */
export async function deliverPushAlerts(env, ownerEmail, eventType, data = {}, options = {}) {
  if (!pushConfigured(env) || !ownerEmail || !Object.hasOwn(PUSH_KINDS, eventType) || PERSONAL_KINDS.has(eventType))
    return 0;
  try {
    const origin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
    const rows = await subscriptionsFor(
      env,
      await workspaceEmails(env, String(ownerEmail).toLowerCase(), alertHost(data))
    );
    return await deliverToSubscriptions(env, rows, eventType, pushMessage(eventType, data, origin), options);
  } catch (error) {
    console.error("Push alerts skipped", /** @type {Error | undefined} */ (error)?.message || error);
    return 0;
  }
}

/** @param {Env} env @param {unknown} userEmail @param {string} eventType @param {PushEventData} [data] @param {PushOptions} [options] */
export async function deliverPushToUser(env, userEmail, eventType, data = {}, options = {}) {
  if (!pushConfigured(env) || !userEmail || !Object.hasOwn(PUSH_KINDS, eventType)) return 0;
  try {
    const origin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
    const rows = await subscriptionsFor(env, [String(userEmail).toLowerCase()]);
    return await deliverToSubscriptions(env, rows, eventType, pushMessage(eventType, data, origin), options);
  } catch (error) {
    console.error("Push alert skipped", /** @type {Error | undefined} */ (error)?.message || error);
    return 0;
  }
}
