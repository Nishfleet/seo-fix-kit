import { registrableDomain } from "../../shared/link-graph.js";
import { RANK_DEVICES } from "../../shared/rank-devices.js";
import { EXTRA_ENGINES, cleanEngines } from "../../shared/rank-engines.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { rankQueueOn } from "../lib/rank-queue.js";
import {
  rankDevicesFor,
  rankEnginesFor,
  saveRankDevices,
  saveRankEngines,
  serpProvider
} from "../lib/rank-tracking.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

async function settings(env, ownerEmail, site) {
  return {
    site,
    devices: await rankDevicesFor(env, ownerEmail, site),
    mobileReady: serpProvider(env) === "dataforseo",
    engines: await rankEnginesFor(env, ownerEmail, site),
    enginesReady: rankQueueOn(env)
  };
}

async function respond(request, env, ownerEmail, report) {
  const site = registrableDomain(report?.url || "");
  if (!site) return jsonNoStore({ error: "This audit has no site." }, 400);
  if (request.method === "PUT") {
    const input = await request.json().catch(() => null);
    const hasDevices = input?.devices !== undefined;
    const hasEngines = input?.engines !== undefined;
    if ((!hasDevices && !hasEngines) || (hasDevices && !RANK_DEVICES.includes(input.devices))) {
      return jsonNoStore({ error: `Send devices as one of ${RANK_DEVICES.join(", ")}, or engines.` }, 400);
    }
    if (hasEngines && (!Array.isArray(input.engines) || cleanEngines(input.engines).length !== input.engines.length)) {
      return jsonNoStore({ error: `Send engines as a list drawn from ${EXTRA_ENGINES.join(", ")}.` }, 400);
    }
    if (hasDevices) await saveRankDevices(env, ownerEmail, site, input.devices);
    if (hasEngines) await saveRankEngines(env, ownerEmail, site, input.engines);
  }
  return jsonNoStore({ ok: true, rankDevices: await settings(env, ownerEmail, site) });
}

export async function reportRankDevices(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return json({ error: "Report not found." }, 404);
  return respond(request, env, row.owner_email || access.ownerEmail, reportWithAuditRow(parsed, row, reportId));
}

export async function apiRankDevices(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/rank-devices");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  return respond(request, env, access.ownerEmail, resolved.report);
}
