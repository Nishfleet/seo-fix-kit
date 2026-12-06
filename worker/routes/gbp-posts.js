import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { GbpPostError, cancelGbpPost, createGbpPost, listGbpPosts } from "../lib/gbp-posts.js";
import { jsonNoStore } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson, safeHostname } from "../lib/text.js";

async function loadSite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: jsonNoStore({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, reportId);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (!(await hasAnyPaidPlan(env, ownerEmail, { accessMode: access.accessMode }))) {
    return {
      response: jsonNoStore({ error: "Google posts come with a paid plan.", code: "PAID_FEATURE_LOCKED" }, 402)
    };
  }
  return { ownerEmail, site: safeHostname(report.url || "").replace(/^www\./, "") };
}

export async function getReportGbpPosts(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, posts: await listGbpPosts(env, loaded.ownerEmail, loaded.site) });
}

export async function createReportGbpPost(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  try {
    const post = await createGbpPost(env, loaded.ownerEmail, loaded.site, body || {});
    if (post.status === "failed")
      return jsonNoStore({ error: post.error || "Google didn't take the post.", post }, 400);
    return jsonNoStore({ ok: true, post });
  } catch (error) {
    if (error instanceof GbpPostError) return jsonNoStore({ error: error.message }, error.status);
    throw error;
  }
}

export async function cancelReportGbpPost(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  const id = decodeURIComponent(new URL(request.url).pathname.split("/")[5] || "");
  const cancelled = await cancelGbpPost(env, loaded.ownerEmail, loaded.site, id);
  return cancelled ? jsonNoStore({ ok: true }) : jsonNoStore({ error: "That post isn't scheduled any more." }, 404);
}
