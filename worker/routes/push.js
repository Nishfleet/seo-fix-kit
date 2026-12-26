import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { parseJson } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import {
  DEFAULT_PUSH_KINDS,
  PUSH_KINDS,
  b64urlDecode,
  cleanPushKinds,
  isPushEndpoint,
  pushConfigured,
  sendPush
} from "../lib/web-push.js";

const SubscriptionBody = body({
  endpoint: z.string().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  kinds: z.array(z.string().max(60)).max(20).optional(),
  deviceLabel: z.string().max(80).optional()
});

const EndpointBody = body({ endpoint: z.string().max(1000) });

const userOf = (/** @type {{ userEmail?: string, ownerEmail?: string }} */ access) =>
  String(access.userEmail || access.ownerEmail).toLowerCase();

/** @param {Record<string, unknown>} row */
function subscriptionResponse(row) {
  return {
    id: row.id,
    endpoint: row.endpoint,
    kinds: parseJson(row.kinds_json, []),
    deviceLabel: row.device_label || "",
    createdAt: row.created_at,
    lastSentAt: row.last_sent_at || ""
  };
}

/** @param {{ p256dh: string, auth: string }} keys */
function validKeys(keys) {
  try {
    const p256dh = b64urlDecode(keys.p256dh);
    return p256dh.length === 65 && p256dh[0] === 4 && b64urlDecode(keys.auth).length === 16;
  } catch {
    return false;
  }
}

/** @param {Request} request
 * @param {Env} env */
export async function getPushSettings(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const rows = pushConfigured(env)
    ? await env.WAITLIST_DB.prepare(`SELECT * FROM push_subscriptions WHERE user_email = ? ORDER BY created_at DESC`)
        .bind(userOf(access))
        .all()
    : { results: [] };
  return jsonNoStore({
    ok: true,
    configured: pushConfigured(env),
    publicKey: pushConfigured(env) ? String(env.VAPID_PUBLIC_KEY) : "",
    kinds: Object.entries(PUSH_KINDS).map(([key, label]) => ({ key, label })),
    defaultKinds: DEFAULT_PUSH_KINDS,
    subscriptions: (rows.results || []).map(subscriptionResponse)
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function savePushSubscription(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!pushConfigured(env)) return json({ error: "Push notifications aren't switched on for this site yet." }, 503);
  const parsed = await parseJsonBody(request, SubscriptionBody);
  if (parsed.error) return json(parsed.error, 400);
  const { endpoint, keys, kinds, deviceLabel = "" } = parsed.data;
  if (!isPushEndpoint(endpoint))
    return json({ error: "That push address isn't from a known browser push service." }, 400);
  if (!validKeys(keys)) return json({ error: "The browser sent push keys we can't use. Try again." }, 400);
  const user = userOf(access);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS total FROM push_subscriptions WHERE user_email = ? AND endpoint <> ?`
  )
    .bind(user, endpoint)
    .first();
  if (Number(count?.total || 0) >= 10)
    return json({ error: "You have push on 10 devices. Turn it off on one first." }, 409);
  const now = new Date().toISOString();
  const chosen = kinds ? cleanPushKinds(kinds) : [...DEFAULT_PUSH_KINDS];
  await env.WAITLIST_DB.prepare(
    `INSERT INTO push_subscriptions (id, user_email, endpoint, p256dh, auth, kinds_json, device_label, failures,
      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_email =
      excluded.user_email, p256dh = excluded.p256dh, auth = excluded.auth, kinds_json = excluded.kinds_json,
      device_label = excluded.device_label, failures = 0, updated_at = excluded.updated_at`
  )
    .bind(
      crypto.randomUUID(),
      user,
      endpoint,
      keys.p256dh,
      keys.auth,
      JSON.stringify(chosen),
      deviceLabel.trim(),
      now,
      now
    )
    .run();
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM push_subscriptions WHERE endpoint = ?`)
    .bind(endpoint)
    .first();
  return jsonNoStore({
    ok: true,
    subscription: subscriptionResponse(/** @type {Record<string, unknown>} the row just saved */ (row))
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function deletePushSubscription(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, EndpointBody);
  if (parsed.error) return json(parsed.error, 400);
  await env.WAITLIST_DB.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ? AND user_email = ?`)
    .bind(parsed.data.endpoint, userOf(access))
    .run();
  return jsonNoStore({ ok: true });
}

/** @param {Request} request
 * @param {Env} env
 * @param {ExecutionContext} _ctx
 * @param {{ fetcher?: NonNullable<Parameters<typeof sendPush>[3]>["fetcher"] }} [options] */
export async function testPush(request, env, _ctx, { fetcher } = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!pushConfigured(env)) return json({ error: "Push notifications aren't switched on for this site yet." }, 503);
  const parsed = await parseJsonBody(request, EndpointBody);
  if (parsed.error) return json(parsed.error, 400);
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM push_subscriptions WHERE endpoint = ? AND user_email = ?`)
    .bind(parsed.data.endpoint, userOf(access))
    .first();
  if (!row) return json({ error: "Turn on push for this device first." }, 404);
  const origin = String(env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin).replace(/\/+$/, "");
  const result = await sendPush(
    env,
    /** @type {Parameters<typeof sendPush>[1]} a stored subscription row */ (/** @type {unknown} */ (row)),
    {
      title: "Push alerts are on",
      body: "You'll hear here when something needs you.",
      url: `${origin}/beta`,
      tag: "test"
    },
    fetcher ? { fetcher } : {}
  );
  if (result.gone) {
    await env.WAITLIST_DB.prepare(`DELETE FROM push_subscriptions WHERE id = ?`).bind(row.id).run();
    return json({ error: "This device stopped accepting push. Turn it on again." }, 410);
  }
  if (!result.ok) return json({ error: `The push service said no (${result.status}). Try again in a minute.` }, 502);
  return jsonNoStore({ ok: true });
}
