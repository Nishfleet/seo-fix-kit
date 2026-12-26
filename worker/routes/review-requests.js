import { reviewTarget } from "../../shared/review-requests.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import {
  ReviewRequestError,
  cancelQueuedRequests,
  deleteSmsConnection,
  queueReviewRequests,
  recordReviewClick,
  reviewRequestState,
  saveSmsConnection
} from "../lib/review-request-send.js";
import { ownedLocalReport } from "./local-report.js";

const LOCKED = "Sending review requests comes with the Pro and Agency Workspace plans.";

/** @param {Request} request @param {Env} env
 * @returns {Promise<{ response: Response } | { response?: undefined, access: unknown, ownerEmail: string, kit: import("../lib/review-request-send.js").ReportKit, site: string, allowed: boolean }>} */
async function loadSite(request, env) {
  const loaded = await ownedLocalReport(request, env);
  if (loaded.response) return loaded;
  return {
    access: loaded.access,
    ownerEmail: loaded.ownerEmail,
    kit: loaded.report.reviewRequest || null,
    site: loaded.host.replace(/^www\./, ""),
    allowed: await hasSubscriptionPlan(env, loaded.ownerEmail, loaded.access)
  };
}

/** @param {() => Promise<object>} work */
async function guarded(work) {
  try {
    return jsonNoStore({ ok: true, ...(await work()) });
  } catch (error) {
    if (error instanceof ReviewRequestError) return jsonNoStore({ error: error.message }, error.status);
    throw error;
  }
}

/** @param {Request} request @param {Env} env */
export async function getReportReviewRequests(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ ok: true, locked: true });
  return jsonNoStore({ ok: true, ...(await reviewRequestState(env, loaded.ownerEmail, loaded.site, loaded.kit)) });
}

/** @param {Request} request @param {Env} env */
export async function sendReportReviewRequests(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  const body = /** @type {Record<string, unknown>} client JSON; queueReviewRequests reads every field with ?. */ (
    await request.json().catch(() => ({}))
  );
  return guarded(async () => ({
    queued: await queueReviewRequests(env, loaded.ownerEmail, loaded.site, loaded.kit, body),
    ...(await reviewRequestState(env, loaded.ownerEmail, loaded.site, loaded.kit))
  }));
}

/** @param {Request} request @param {Env} env */
export async function cancelReportReviewRequests(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  const cancelled = await cancelQueuedRequests(env, loaded.ownerEmail, loaded.site);
  return jsonNoStore({
    ok: true,
    cancelled,
    ...(await reviewRequestState(env, loaded.ownerEmail, loaded.site, loaded.kit))
  });
}

/** @param {Request} request @param {Env} env */
async function accountAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!(await hasSubscriptionPlan(env, access.ownerEmail || "", access)))
    return { response: jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402) };
  return { access };
}

/** @param {Request} request @param {Env} env */
export async function saveSmsSender(request, env) {
  const loaded = await accountAccess(request, env);
  if (loaded.response) return loaded.response;
  const body = /** @type {Record<string, unknown> | null} client JSON */ (await request.json().catch(() => ({})));
  return guarded(async () => ({ sms: await saveSmsConnection(env, loaded.access.ownerEmail, body) }));
}

/** @param {Request} request @param {Env} env */
export async function removeSmsSender(request, env) {
  const loaded = await accountAccess(request, env);
  if (loaded.response) return loaded.response;
  await deleteSmsConnection(env, loaded.access.ownerEmail);
  return jsonNoStore({ ok: true });
}

/** @param {Request} request @param {Env} env */
export async function followReviewLink(request, env) {
  const token = new URL(request.url).pathname.split("/").pop();
  const target = reviewTarget(await recordReviewClick(env, token));
  if (!target)
    return new Response("This review link has expired.", {
      status: 404,
      headers: secureHeaders({ "cache-control": "no-store" })
    });
  return new Response(null, {
    status: 302,
    headers: secureHeaders({ location: target, "cache-control": "no-store", "referrer-policy": "no-referrer" })
  });
}
