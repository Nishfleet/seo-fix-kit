import { stringifySetCookie } from "cookie";
import { trustpilotDomain, tripadvisorLocationId } from "../../shared/review-sources.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { openSecret, randomState, sealSecret } from "../lib/google.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import {
  FACEBOOK_CALLBACK_PATH,
  FACEBOOK_STATE_COOKIE,
  ReviewSourceError,
  connectFacebook,
  disconnectFacebook,
  facebookAuthorizationUrl,
  facebookPages,
  facebookStateContext,
  TRUSTPILOT_CALLBACK_PATH,
  TRUSTPILOT_STATE_COOKIE,
  connectTrustpilot,
  disconnectTrustpilot,
  linkReviewSource,
  listReviewSources,
  replyToSourceReview,
  reviewSourcesOn,
  trustpilotAuthorizationUrl,
  trustpilotRepliesOn,
  trustpilotStateContext,
  unlinkReviewSource
} from "../lib/review-sources.js";
import { ensureReviewWatch } from "../lib/review-watch.js";
import { ownedLocalReport, pathPart } from "./local-report.js";
import { constantTimeEqual } from "../lib/security.js";
import { parseJson } from "../lib/text.js";

const LOCKED = "Reviews from other sites come with the Pro and Agency Workspace plans.";
const STATE_TTL_SECONDS = 600;

/** @param {Request} request
 * @param {Env} env
 * @returns {Promise<{ response: Response, locked?: boolean, ownerEmail?: undefined, site?: undefined } | { response?: undefined, ownerEmail: string, site: string }>} */
async function loadSite(request, env) {
  const loaded = await ownedLocalReport(request, env);
  if (loaded.response) return loaded;
  if (!(await hasSubscriptionPlan(env, loaded.ownerEmail, loaded.access)))
    return { locked: true, response: jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402) };
  return { ownerEmail: loaded.ownerEmail, site: loaded.host.replace(/^www\./, "") };
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site */
async function state(env, ownerEmail, site) {
  const pages = await facebookPages(env, ownerEmail);
  return {
    sources: await listReviewSources(env, ownerEmail, site),
    available: reviewSourcesOn(env),
    trustpilotReplies: trustpilotRepliesOn(env),
    facebookPages: pages.map(({ id, name }) => ({ id, name }))
  };
}

/** @param {Request} request
 * @param {Env} env */
export async function getReportReviewSources(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.locked ? jsonNoStore({ ok: true, locked: true }) : loaded.response;
  return jsonNoStore({ ok: true, ...(await state(env, loaded.ownerEmail, loaded.site)) });
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ fetcher?: typeof import("../../shared/url-safety.js").safeFetch }} [options] */
export async function putReportReviewSource(request, env, { fetcher } = {}) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  const input = {
    source: body?.source,
    locationId: tripadvisorLocationId(body?.url),
    domain: trustpilotDomain(body?.url, loaded.site),
    pageId: body?.pageId
  };
  try {
    await ensureReviewWatch(env, loaded.ownerEmail, loaded.site);
    await linkReviewSource(env, loaded.ownerEmail, loaded.site, input, fetcher ? { fetcher } : {});
  } catch (error) {
    if (error instanceof ReviewSourceError) return jsonNoStore({ error: error.message }, error.status);
    throw error;
  }
  return jsonNoStore({ ok: true, ...(await state(env, loaded.ownerEmail, loaded.site)) });
}

/** @param {Request} request
 * @param {Env} env */
export async function deleteReportReviewSource(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  await unlinkReviewSource(env, loaded.ownerEmail, loaded.site, pathPart(request, 5));
  return jsonNoStore({ ok: true, ...(await state(env, loaded.ownerEmail, loaded.site)) });
}

const PROVIDERS = {
  facebook: {
    path: FACEBOOK_CALLBACK_PATH,
    cookie: FACEBOOK_STATE_COOKIE,
    context: facebookStateContext,
    on: (/** @type {Env} */ env) => reviewSourcesOn(env).facebook,
    off: "Facebook reviews aren't switched on yet.",
    url: facebookAuthorizationUrl,
    finish: async (
      /** @type {Env} */ env,
      /** @type {string} */ ownerEmail,
      /** @type {{ code: string, redirectUri: string }} */ input,
      /** @type {typeof import("../../shared/url-safety.js").safeFetch | undefined} */ fetcher
    ) => ((await connectFacebook(env, ownerEmail, input, ...(fetcher ? [fetcher] : []))) ? "connected" : "no-pages")
  },
  trustpilot: {
    path: TRUSTPILOT_CALLBACK_PATH,
    cookie: TRUSTPILOT_STATE_COOKIE,
    context: trustpilotStateContext,
    on: trustpilotRepliesOn,
    off: "Trustpilot replies aren't switched on yet.",
    url: trustpilotAuthorizationUrl,
    finish: async (
      /** @type {Env} */ env,
      /** @type {string} */ ownerEmail,
      /** @type {{ code: string, redirectUri: string }} */ input,
      /** @type {typeof import("../../shared/url-safety.js").safeFetch | undefined} */ fetcher
    ) => {
      await connectTrustpilot(env, ownerEmail, input, fetcher ? { fetcher } : {});
      return "connected";
    }
  }
};

/** @param {Request} request
 * @param {typeof PROVIDERS.facebook | typeof PROVIDERS.trustpilot} provider
 * @param {string} value
 * @param {number} maxAge */
const stateCookie = (provider, request, value, maxAge) =>
  stringifySetCookie({
    name: provider.cookie,
    value,
    path: provider.path,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });
/** @param {Request} request
 * @param {typeof PROVIDERS.facebook | typeof PROVIDERS.trustpilot} provider */
const redirectUri = (provider, request) => `${new URL(request.url).origin}${provider.path}`;

/** @param {Request} request
 * @param {Env} env
 * @param {keyof typeof PROVIDERS} name */
async function startConnect(name, request, env) {
  const provider = PROVIDERS[name];
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!(await hasSubscriptionPlan(env, access.ownerEmail || "", access)))
    return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  if (!provider.on(env)) return jsonNoStore({ error: provider.off }, 503);
  const input = await request.json().catch(() => ({}));
  const nonce = randomState();
  const sealed = await sealSecret(
    env,
    JSON.stringify({
      state: nonce,
      ownerEmail: access.ownerEmail,
      back: String(input?.back || "").startsWith("/") && !String(input.back).startsWith("//") ? input.back : "/beta",
      expiresAt: Date.now() + STATE_TTL_SECONDS * 1000
    }),
    provider.context()
  );
  const response = jsonNoStore({
    ok: true,
    url: provider.url(env, { redirectUri: redirectUri(provider, request), state: nonce })
  });
  response.headers.append("set-cookie", stateCookie(provider, request, sealed, STATE_TTL_SECONDS));
  return response;
}

/** @param {Request} request
 * @param {keyof typeof PROVIDERS} name
 * @param {string} path
 * @param {string} outcome */
function backTo(name, request, path, outcome) {
  const url = new URL(path || "/beta", new URL(request.url).origin);
  url.searchParams.set(name, outcome);
  const headers = secureHeaders({
    location: url.toString(),
    "cache-control": "no-store",
    "referrer-policy": "no-referrer"
  });
  headers.append("set-cookie", stateCookie(PROVIDERS[name], request, "", 0));
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request
 * @param {Env} env
 * @param {typeof import("../../shared/url-safety.js").safeFetch | undefined} fetcher
 * @param {keyof typeof PROVIDERS} name */
async function finishConnect(name, request, env, fetcher) {
  const provider = PROVIDERS[name];
  const params = new URL(request.url).searchParams;
  const opened = await openSecret(env, cookieValue(request, provider.cookie), provider.context());
  const pending = parseJson(opened || "", null);
  if (
    !pending?.ownerEmail ||
    Number(pending.expiresAt || 0) < Date.now() ||
    !constantTimeEqual(params.get("state") || "", pending.state || "")
  )
    return backTo(name, request, "/beta", "expired");
  if (params.get("error") || !params.get("code")) return backTo(name, request, pending.back, "denied");
  try {
    const outcome = await provider.finish(
      env,
      pending.ownerEmail,
      { code: /** @type {string} checked above */ (params.get("code")), redirectUri: redirectUri(provider, request) },
      fetcher
    );
    return backTo(name, request, pending.back, outcome);
  } catch {
    return backTo(name, request, pending.back, "error");
  }
}

/** @param {Request} request
 * @param {Env} env */
export const startFacebookConnect = (request, env) => startConnect("facebook", request, env);
/** @param {Request} request
 * @param {Env} env
 * @param {{ fetcher?: typeof import("../../shared/url-safety.js").safeFetch }} [options] */
export const finishFacebookConnect = (request, env, { fetcher } = {}) =>
  finishConnect("facebook", request, env, fetcher);
/** @param {Request} request
 * @param {Env} env */
export const startTrustpilotConnect = (request, env) => startConnect("trustpilot", request, env);
/** @param {Request} request
 * @param {Env} env
 * @param {{ fetcher?: typeof import("../../shared/url-safety.js").safeFetch }} [options] */
export const finishTrustpilotConnect = (request, env, { fetcher } = {}) =>
  finishConnect("trustpilot", request, env, fetcher);

/** @param {Request} request
 * @param {Env} env */
export async function removeTrustpilot(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await disconnectTrustpilot(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ fetcher?: typeof import("../../shared/url-safety.js").safeFetch }} [options] */
export async function replyReportSourceReview(request, env, { fetcher } = {}) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  try {
    await replyToSourceReview(env, loaded.ownerEmail, loaded.site, body, fetcher ? { fetcher } : {});
  } catch (error) {
    if (error instanceof ReviewSourceError) return jsonNoStore({ error: error.message }, error.status);
    throw error;
  }
  return jsonNoStore({ ok: true, ...(await state(env, loaded.ownerEmail, loaded.site)) });
}

/** @param {Request} request
 * @param {Env} env */
export async function removeFacebook(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await disconnectFacebook(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}
