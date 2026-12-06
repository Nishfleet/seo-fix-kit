import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { replyToBusinessReview, unansweredBusinessReviews } from "../lib/google.js";
import { jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { ReviewDraftError, draftReviewReplies } from "../lib/review-replies.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { parseJson, safeHostname } from "../lib/text.js";

async function loadReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: jsonNoStore({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, reportId);
  return { access, ownerEmail: row.owner_email || access.ownerEmail, report, host: safeHostname(report.url || "") };
}

export async function getReportReviews(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded.response;
  if (!(await hasAnyPaidPlan(env, loaded.ownerEmail, { accessMode: loaded.access.accessMode }))) {
    return jsonNoStore({ ok: true, connected: false, locked: true, reviews: [] });
  }
  const result = await unansweredBusinessReviews(env, loaded.ownerEmail, loaded.host).catch(() => ({
    connected: false,
    reviews: []
  }));
  return jsonNoStore({ ok: true, ...result });
}

export async function draftReportReviewReplies(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  try {
    const replies = await draftReviewReplies(env, {
      ownerEmail: loaded.ownerEmail,
      accessMode: loaded.access.accessMode,
      business: loaded.report.localSeoAudit?.input?.businessName || loaded.host,
      reviews: body?.reviews,
      reportId: loaded.report.id
    });
    return jsonNoStore({ ok: true, replies });
  } catch (error) {
    if (error instanceof ReviewDraftError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The reply writer didn't answer. Try again." }, 502);
  }
}

export async function postReportReviewReply(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded.response;
  if (!(await hasAnyPaidPlan(env, loaded.ownerEmail, { accessMode: loaded.access.accessMode }))) {
    return jsonNoStore({ error: "Posting replies comes with a paid plan.", code: "PAID_FEATURE_LOCKED" }, 402);
  }
  const reviewId = decodeURIComponent(new URL(request.url).pathname.split("/")[5] || "");
  const body = await request.json().catch(() => ({}));
  const comment = String(body?.comment || "").trim();
  if (!comment || comment.length > 4000) return jsonNoStore({ error: "Write a reply of up to 4,000 characters." }, 400);
  const result = await replyToBusinessReview(env, loaded.ownerEmail, loaded.host, reviewId, comment).catch((error) => ({
    ok: false,
    error: String(error?.message || "Google didn't take the reply.")
  }));
  return result.ok ? jsonNoStore({ ok: true }) : jsonNoStore({ error: result.error }, 400);
}
