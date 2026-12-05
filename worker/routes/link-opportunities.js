import { registrableDomain } from "../../shared/link-graph.js";
import { linkOpportunitiesTeaser } from "../../shared/link-opportunities.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { linkOpportunitiesFor, saveOutreach } from "../lib/link-opportunities.js";
import { ownerReportRow } from "../lib/report-data.js";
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
  return {
    ownerEmail: row.owner_email || access.ownerEmail,
    report: reportWithAuditRow(parsed, row, reportId)
  };
}

async function writeOutreach(request, env, ownerEmail, report) {
  const input = await request.json().catch(() => null);
  const site = registrableDomain(report.url || "");
  if (!input || typeof input !== "object" || !site) return jsonNoStore({ error: "Send a JSON body." }, 400);
  const saved = await saveOutreach(env, ownerEmail, site, input);
  return saved.ok ? jsonNoStore({ ok: true, outreach: saved.outreach }) : jsonNoStore({ error: saved.error }, 400);
}

export async function getReportLinkOpportunities(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, links: await linkOpportunitiesFor(env, loaded.ownerEmail, loaded.report) });
}

export async function saveReportOutreach(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return writeOutreach(request, env, loaded.ownerEmail, loaded.report);
}

export async function apiGetLinkOpportunities(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/link-opportunities");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  const links = await linkOpportunitiesFor(env, access.ownerEmail, resolved.report);
  if (resolved.locked) return jsonNoStore({ ok: true, ...teaserLock(request), links: linkOpportunitiesTeaser(links) });
  return jsonNoStore({ ok: true, links });
}

export async function apiSaveOutreach(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/outreach");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  return writeOutreach(request, env, access.ownerEmail, resolved.report);
}
