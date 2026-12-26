import { replyToBusinessReview, unansweredBusinessReviews } from "../lib/google.js";
import { BUSINESS_PROFILE, pausedWriteResponse } from "../lib/fix-apply-controls.js";
import { jsonNoStore } from "../lib/http.js";
import { ownedLocalReport, pathPart } from "./local-report.js";
import { ReviewDraftError, draftReviewReplies } from "../lib/review-replies.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { ensureReviewWatch, listAutoReplies, saveReviewWatch, undoAutoReply } from "../lib/review-watch.js";
import { paidPlanKey } from "../lib/spend-budget.js";
import { ReviewThemesError, latestReviewThemes, runReviewThemes } from "../lib/review-themes.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";

const loadReport = ownedLocalReport;

/** @param {Request} request @param {Env} env */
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

/** @param {Request} request @param {Env} env */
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
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof ReviewDraftError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The reply writer didn't answer. Try again." }, 502);
  }
}

/** @param {Request} request @param {Env} env */
export async function postReportReviewReply(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded.response;
  if (!(await hasAnyPaidPlan(env, loaded.ownerEmail, { accessMode: loaded.access.accessMode }))) {
    return jsonNoStore({ error: "Posting replies comes with a paid plan.", code: "PAID_FEATURE_LOCKED" }, 402);
  }
  const reviewId = pathPart(request, 5);
  const body = await request.json().catch(() => ({}));
  const comment = String(body?.comment || "").trim();
  if (!comment || comment.length > 4000) return jsonNoStore({ error: "Write a reply of up to 4,000 characters." }, 400);
  const paused = await pausedWriteResponse(env, BUSINESS_PROFILE.provider, BUSINESS_PROFILE.label);
  if (paused) return paused;
  const result = await replyToBusinessReview(env, loaded.ownerEmail, loaded.host, reviewId, comment).catch((error) => ({
    ok: false,
    error: String(error?.message || "Google didn't take the reply.")
  }));
  return result.ok ? jsonNoStore({ ok: true }) : jsonNoStore({ error: result.error }, 400);
}

const WATCH_PLANS = new Set(["agency_workspace", "proof_monitoring", "founder"]);

/** @param {Request} request @param {Env} env */
async function loadWatchSite(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded;
  const plan = await paidPlanKey(env, loaded.ownerEmail, loaded.access.accessMode, null);
  return { ...loaded, plan, site: loaded.host.replace(/^www\./, ""), allowed: WATCH_PLANS.has(plan) };
}

/** @param {{ mode?: string | null, checked_at?: string | null } | null | undefined} watch @param {string} plan */
const watchView = (watch, plan) => ({
  mode: watch?.mode || "off",
  checkedAt: watch?.checked_at || "",
  every: plan === "agency_workspace" ? "hour" : "day"
});

/** @param {Request} request @param {Env} env */
export async function getReportReviewWatch(request, env) {
  const loaded = await loadWatchSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ ok: true, locked: true, watch: watchView(null, ""), replies: [] });
  const watch = await ensureReviewWatch(env, loaded.ownerEmail, loaded.site);
  const replies = await listAutoReplies(env, loaded.ownerEmail, loaded.site);
  return jsonNoStore({ ok: true, watch: watchView(watch, loaded.plan), replies });
}

/** @param {Request} request @param {Env} env */
export async function putReportReviewWatch(request, env) {
  const loaded = await loadWatchSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) {
    return jsonNoStore(
      { error: "Review alerts come with the Pro and Agency Workspace plans.", code: "PAID_FEATURE_LOCKED" },
      402
    );
  }
  const body = await request.json().catch(() => ({}));
  const result = await saveReviewWatch(env, loaded.ownerEmail, loaded.site, String(body?.mode || ""));
  if (result.error) return jsonNoStore({ error: result.error }, 400);
  return jsonNoStore({ ok: true, watch: watchView(result.watch, loaded.plan) });
}

/** @param {Request} request @param {Env} env */
export async function undoReportAutoReply(request, env) {
  const loaded = await loadWatchSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) {
    return jsonNoStore(
      { error: "Review alerts come with the Pro and Agency Workspace plans.", code: "PAID_FEATURE_LOCKED" },
      402
    );
  }
  const reviewId = pathPart(request, 6);
  const result = await undoAutoReply(env, loaded.ownerEmail, loaded.site, reviewId);
  return result.ok ? jsonNoStore({ ok: true }) : jsonNoStore({ error: result.error }, result.status || 400);
}

/** @param {Request} request @param {Env} env */
export async function getReportReviewThemes(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded.response;
  if (!(await hasAnyPaidPlan(env, loaded.ownerEmail, { accessMode: loaded.access.accessMode }))) {
    return jsonNoStore({ ok: true, locked: true, themes: null });
  }
  return jsonNoStore({ ok: true, themes: await latestReviewThemes(env, loaded.ownerEmail, loaded.host) });
}

/** @param {Request} request @param {Env} env */
export async function runReportReviewThemes(request, env) {
  const loaded = await loadReport(request, env);
  if (loaded.response) return loaded.response;
  try {
    const themes = await runReviewThemes(env, {
      ownerEmail: loaded.ownerEmail,
      accessMode: loaded.access.accessMode,
      host: loaded.host,
      report: loaded.report
    });
    return jsonNoStore({ ok: true, themes });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof ReviewThemesError)
      return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The theme reader didn't answer. Try again." }, 502);
  }
}
