/** @description The single page check and the link profile lookup through the API. */
import { hasFullReportAccess } from "../../lib/plan-access.js";
import { apiAccessResponse, apiAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { paidApiCheckQuotaChecks, runPageCheck } from "../public-check.js";
import { linkProfile } from "../../lib/link-graph.js";
import { linkProfileTeaser } from "../../../shared/link-graph.js";
import { backlinksFor, refPairs } from "../../lib/backlinks.js";
import { teaserLock } from "./common.js";

/** @param {Request} request @param {Env} env */
export async function apiPageCheck(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const fullAccess = await hasFullReportAccess(env, access);
  if (!fullAccess) return runPageCheck(request, env, { teaser: true });
  return runPageCheck(request, env, {
    teaser: false,
    quotaChecks: (/** @type {string} */ hostname) => paidApiCheckQuotaChecks(access.apiTokenId, hostname)
  });
}

/** @param {Request} request @param {Env} env */
export async function apiLinkProfile(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const domain = String(params.get("domain") || "").slice(0, 300);
  const competitors = String(params.get("competitors") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 5);
  if (!domain) return jsonNoStore({ error: "Pass ?domain=example.com." }, 400);
  const profile = await linkProfile(env, domain, competitors);
  if (!profile) return jsonNoStore({ error: "Link data is not published yet." }, 503);
  if (profile.status !== "ready") return jsonNoStore({ error: profile.warnings?.[0] || "Link data failed." }, 502);
  if (!(await hasFullReportAccess(env, access))) {
    return jsonNoStore({ ok: true, ...teaserLock(request), links: linkProfileTeaser(profile) });
  }
  const backlinks = await backlinksFor(env, profile.target.domain, refPairs(profile));
  return jsonNoStore({ ok: true, links: backlinks ? { ...profile, backlinks } : profile });
}
