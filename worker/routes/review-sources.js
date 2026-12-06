import { serialize as serializeCookie } from "cookie";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { trustpilotDomain, tripadvisorLocationId } from "../../shared/review-sources.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { openSecret, randomState, sealSecret } from "../lib/google.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import {
  FACEBOOK_CALLBACK_PATH,
  FACEBOOK_STATE_COOKIE,
  ReviewSourceError,
  connectFacebook,
  disconnectFacebook,
  facebookAuthorizationUrl,
  facebookPages,
  facebookStateContext,
  linkReviewSource,
  listReviewSources,
  reviewSourcesOn,
  unlinkReviewSource
} from "../lib/review-sources.js";
import { ensureReviewWatch } from "../lib/review-watch.js";
import { constantTimeEqual } from "../lib/security.js";
import { parseJson, safeHostname } from "../lib/text.js";

const LOCKED = "Reviews from other sites come with the Pro and Agency Workspace plans.";
const STATE_TTL_SECONDS = 600;

async function loadSite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: jsonNoStore({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, reportId);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (!(await hasSubscriptionPlan(env, ownerEmail, access)))
    return { locked: true, response: jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402) };
  return { ownerEmail, site: safeHostname(report.url || "").replace(/^www\./, "") };
}

async function state(env, ownerEmail, site) {
  const pages = await facebookPages(env, ownerEmail);
  return {
    sources: await listReviewSources(env, ownerEmail, site),
    available: reviewSourcesOn(env),
    facebookPages: pages.map(({ id, name }) => ({ id, name }))
  };
}

export async function getReportReviewSources(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.locked ? jsonNoStore({ ok: true, locked: true }) : loaded.response;
  return jsonNoStore({ ok: true, ...(await state(env, loaded.ownerEmail, loaded.site)) });
}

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

export async function deleteReportReviewSource(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  await unlinkReviewSource(env, loaded.ownerEmail, loaded.site, new URL(request.url).pathname.split("/")[5] || "");
  return jsonNoStore({ ok: true, ...(await state(env, loaded.ownerEmail, loaded.site)) });
}

const stateCookie = (request, value, maxAge) =>
  serializeCookie(FACEBOOK_STATE_COOKIE, value, {
    path: FACEBOOK_CALLBACK_PATH,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });
const redirectUri = (request) => `${new URL(request.url).origin}${FACEBOOK_CALLBACK_PATH}`;

export async function startFacebookConnect(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!(await hasSubscriptionPlan(env, access.ownerEmail || "", access)))
    return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  if (!reviewSourcesOn(env).facebook) return jsonNoStore({ error: "Facebook reviews aren't switched on yet." }, 503);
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
    facebookStateContext()
  );
  const response = jsonNoStore({
    ok: true,
    url: facebookAuthorizationUrl(env, { redirectUri: redirectUri(request), state: nonce })
  });
  response.headers.append("set-cookie", stateCookie(request, sealed, STATE_TTL_SECONDS));
  return response;
}

function backTo(request, path, outcome) {
  const url = new URL(path || "/beta", new URL(request.url).origin);
  url.searchParams.set("facebook", outcome);
  const headers = secureHeaders({
    location: url.toString(),
    "cache-control": "no-store",
    "referrer-policy": "no-referrer"
  });
  headers.append("set-cookie", stateCookie(request, "", 0));
  return new Response(null, { status: 303, headers });
}

export async function finishFacebookConnect(request, env, { fetcher } = {}) {
  const params = new URL(request.url).searchParams;
  const opened = await openSecret(env, cookieValue(request, FACEBOOK_STATE_COOKIE), facebookStateContext());
  const pending = parseJson(opened || "", null);
  if (
    !pending?.ownerEmail ||
    Number(pending.expiresAt || 0) < Date.now() ||
    !constantTimeEqual(params.get("state") || "", pending.state || "")
  )
    return backTo(request, "/beta", "expired");
  if (params.get("error") || !params.get("code")) return backTo(request, pending.back, "denied");
  try {
    const count = await connectFacebook(
      env,
      pending.ownerEmail,
      { code: params.get("code"), redirectUri: redirectUri(request) },
      ...(fetcher ? [fetcher] : [])
    );
    return backTo(request, pending.back, count ? "connected" : "no-pages");
  } catch {
    return backTo(request, pending.back, "error");
  }
}

export async function removeFacebook(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await disconnectFacebook(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}
