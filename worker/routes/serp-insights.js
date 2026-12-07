import { registrableDomain } from "../../shared/link-graph.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { serpInsightsTeaser } from "../../shared/serp-insights.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { saveAlertRules, saveTagRule, saveTags, serpInsightsFor } from "../lib/serp-snapshots.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

async function ownedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: json({ error: "Report not found." }, 404) };
  return { ownerEmail: row.owner_email || access.ownerEmail, report: reportWithAuditRow(parsed, row, reportId) };
}

async function writeSettings(request, env, ownerEmail, report) {
  const input = await request.json().catch(() => null);
  const site = registrableDomain(report.url || "");
  if (!input || typeof input !== "object" || !site) return jsonNoStore({ error: "Send a JSON body." }, 400);
  if (["dropBy", "notifyGains", "bands", "notifyPageChanges"].some((key) => input[key] !== undefined)) {
    const saved = await saveAlertRules(env, ownerEmail, site, input);
    if (!saved.ok) return jsonNoStore({ error: saved.error }, 400);
  }
  let tagged;
  if (input.keyword !== undefined || input.keywords !== undefined) {
    if (input.keywords !== undefined && !Array.isArray(input.keywords)) {
      return jsonNoStore({ error: "Send keywords as a list." }, 400);
    }
    const saved = await saveTags(env, ownerEmail, site, input);
    if (!saved.ok) return jsonNoStore({ error: saved.error }, 400);
    if (input.keywords) tagged = { keywords: saved.keywords, skipped: saved.skipped, added: saved.added };
  }
  if (input.addRule !== undefined || input.deleteRule !== undefined) {
    const saved = await saveTagRule(env, ownerEmail, site, input);
    if (!saved.ok) return jsonNoStore({ error: saved.error }, 400);
  }
  return jsonNoStore({ ok: true, ...(tagged ? { tagged } : {}), serp: await serpInsightsFor(env, ownerEmail, report) });
}

export async function getReportSerpInsights(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, serp: await serpInsightsFor(env, loaded.ownerEmail, loaded.report) });
}

export async function saveReportSerpSettings(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return writeSettings(request, env, loaded.ownerEmail, loaded.report);
}

export async function apiGetSerpInsights(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/serp-insights");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  const serp = await serpInsightsFor(env, access.ownerEmail, resolved.report);
  if (resolved.locked) return jsonNoStore({ ok: true, ...teaserLock(request), serp: serpInsightsTeaser(serp) });
  return jsonNoStore({ ok: true, serp });
}

export async function apiSaveSerpSettings(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/serp-insights");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  return writeSettings(request, env, access.ownerEmail, resolved.report);
}

export async function apiGetTagRules(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/tag-rules");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  const serp = await serpInsightsFor(env, access.ownerEmail, resolved.report);
  return jsonNoStore({ ok: true, site: serp.site || "", rules: serp.tagRules || [] });
}
