import { normalizeKeyword } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { addRankKeywords, cleanKeywordList, removeRankKeywords, savedRankKeywords } from "../lib/rank-keywords.js";
import { rankPlanFor } from "../lib/rank-tracking.js";
import { ownerReportRow } from "../lib/report-data.js";
import { addKeywordTags } from "../lib/serp-snapshots.js";
import { paidPlanKey } from "../lib/spend-budget.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

/** @param {string} rawUrl */
const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

/** @param {{ keyword: string }[]} saved @param {string[]} add @param {string[]} remove @param {number} cap */
export function planKeywordChange(saved, add, remove, cap) {
  const removeSet = new Set(remove);
  const current = saved.filter((row) => !removeSet.has(row.keyword));
  const known = new Set(current.map((row) => row.keyword));
  const fresh = add.filter((keyword) => !known.has(keyword));
  if (fresh.length && current.length + fresh.length > cap) {
    return {
      error: `Your plan tracks up to ${cap} keywords for this site. Remove some first, or track ${Math.max(0, cap - current.length)} more.`
    };
  }
  return { fresh };
}

/** @param {unknown} add @returns {{ keyword: string, tags: unknown[] }[]} */
export function taggedKeywords(add) {
  if (!Array.isArray(add)) return [];
  return add
    .filter((item) => item && typeof item === "object" && Array.isArray(item.tags) && item.tags.length)
    .map((item) => ({ keyword: normalizeKeyword(item.keyword), tags: item.tags }))
    .filter((/** @type {{ keyword: string }} */ item) => item.keyword);
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {number} cap */
async function listFor(env, ownerEmail, site, cap) {
  const keywords = await savedRankKeywords(env, ownerEmail, site);
  return { site, keywords, cap, searchConsoleFill: Math.max(0, cap - keywords.length) };
}

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {string | undefined} accessMode @param {{ id?: string, url?: string } | null | undefined} report */
async function respond(request, env, ownerEmail, accessMode, report) {
  const site = registrableDomain(report?.url || "");
  if (!site) return jsonNoStore({ error: "This audit has no site." }, 400);
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id, host: site });
  const cap = (await rankPlanFor(env, ownerEmail, plan)).keywords;
  if (request.method === "PUT") {
    const input = /** @type {{ add?: unknown, remove?: unknown } | null} */ (await request.json().catch(() => null));
    const add = cleanKeywordList(input?.add ?? []);
    const remove = cleanKeywordList(input?.remove ?? []);
    if (!add.length && !remove.length)
      return jsonNoStore({ error: "Send add and/or remove as lists of keywords." }, 400);
    if (add.length && !cap) return jsonNoStore({ error: "Tracking keywords needs a paid plan." }, 402);
    const change = planKeywordChange(await savedRankKeywords(env, ownerEmail, site), add, remove, cap);
    if (change.error) return jsonNoStore({ error: change.error }, 422);
    await removeRankKeywords(env, ownerEmail, site, remove);
    await addRankKeywords(env, ownerEmail, site, change.fresh, "manual");
    const tagged = taggedKeywords(input?.add);
    if (tagged.length) await addKeywordTags(env, ownerEmail, site, tagged);
  }
  return jsonNoStore({ ok: true, rankKeywords: await listFor(env, ownerEmail, site, cap) });
}

/** @param {Request} request @param {Env} env */
export async function reportRankKeywords(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return json({ error: "Report not found." }, 404);
  return respond(
    request,
    env,
    row.owner_email || access.ownerEmail,
    access.accessMode,
    reportWithAuditRow(parsed, row, reportId)
  );
}

/** @param {Request} request @param {Env} env */
export async function apiRankKeywords(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/rank-keywords");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  return respond(request, env, access.ownerEmail, access.accessMode, resolved.report);
}
