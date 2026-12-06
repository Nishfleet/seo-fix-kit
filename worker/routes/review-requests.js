import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { reviewLink } from "../../shared/review-requests.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import {
  ReviewRequestError,
  cancelQueuedRequests,
  deleteSmsConnection,
  queueReviewRequests,
  recordReviewClick,
  reviewRequestState,
  saveSmsConnection
} from "../lib/review-request-send.js";
import { parseJson, safeHostname } from "../lib/text.js";

const LOCKED = "Sending review requests comes with the Pro and Agency Workspace plans.";

async function loadSite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: jsonNoStore({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, reportId);
  const ownerEmail = row.owner_email || access.ownerEmail;
  return {
    access,
    ownerEmail,
    kit: report.reviewRequest || null,
    site: safeHostname(report.url || "").replace(/^www\./, ""),
    allowed: await hasSubscriptionPlan(env, ownerEmail, access)
  };
}

async function guarded(work) {
  try {
    return jsonNoStore({ ok: true, ...(await work()) });
  } catch (error) {
    if (error instanceof ReviewRequestError) return jsonNoStore({ error: error.message }, error.status);
    throw error;
  }
}

export async function getReportReviewRequests(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ ok: true, locked: true });
  return jsonNoStore({ ok: true, ...(await reviewRequestState(env, loaded.ownerEmail, loaded.site, loaded.kit)) });
}

export async function sendReportReviewRequests(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  const body = await request.json().catch(() => ({}));
  return guarded(async () => ({
    queued: await queueReviewRequests(env, loaded.ownerEmail, loaded.site, loaded.kit, body),
    ...(await reviewRequestState(env, loaded.ownerEmail, loaded.site, loaded.kit))
  }));
}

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

async function accountAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!(await hasSubscriptionPlan(env, access.ownerEmail || "", access)))
    return { response: jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402) };
  return { access };
}

export async function saveSmsSender(request, env) {
  const loaded = await accountAccess(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  return guarded(async () => ({ sms: await saveSmsConnection(env, loaded.access.ownerEmail, body) }));
}

export async function removeSmsSender(request, env) {
  const loaded = await accountAccess(request, env);
  if (loaded.response) return loaded.response;
  await deleteSmsConnection(env, loaded.access.ownerEmail);
  return jsonNoStore({ ok: true });
}

export async function followReviewLink(request, env) {
  const token = new URL(request.url).pathname.split("/").pop();
  const target = reviewLink({ newReviewUri: await recordReviewClick(env, token) });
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
