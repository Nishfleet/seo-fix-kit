import { registrableDomain } from "../../shared/link-graph.js";
import { marketFor } from "../../shared/keyword-volume.js";
import { RANK_DEVICES } from "../../shared/rank-devices.js";
import { EXTRA_ENGINES, cleanEngines } from "../../shared/rank-engines.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { cleanPlaceQuery } from "../../shared/rank-places.js";
import { businessProfileAddress } from "../lib/google.js";
import { findPlace, rankQueueOn } from "../lib/rank-queue.js";
import {
  rankDevicesFor,
  rankEnginesFor,
  rankPlaceFor,
  saveRankDevices,
  saveRankEngines,
  saveRankPlace,
  serpProvider
} from "../lib/rank-tracking.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

async function settings(env, ownerEmail, site) {
  const place = await rankPlaceFor(env, ownerEmail, site);
  const address =
    !place && rankQueueOn(env) ? await businessProfileAddress(env, ownerEmail, site).catch(() => null) : null;
  const businessPlace = address ? address.locality || address.postalCode : null;
  return {
    site,
    devices: await rankDevicesFor(env, ownerEmail, site),
    mobileReady: serpProvider(env) === "dataforseo",
    engines: await rankEnginesFor(env, ownerEmail, site),
    enginesReady: rankQueueOn(env),
    place,
    businessPlace
  };
}

async function placeFromInput(env, site, value) {
  const query = cleanPlaceQuery(value);
  if (!query) return { place: null };
  if (!rankQueueOn(env)) return { error: "City and ZIP checks aren’t available yet.", status: 409 };
  const found = await findPlace(env, marketFor(site, env.KEYWORD_VOLUME_COUNTRY), query);
  if (found.unavailable) return { error: "The place list couldn’t be read. Try again in a minute.", status: 503 };
  if (found.place) return { place: found.place };
  return {
    error: found.suggestions.length
      ? `More than one place matches “${query}”. Pick one of the suggestions.`
      : `No city or ZIP code matches “${query}”.`,
    suggestions: found.suggestions,
    status: 422
  };
}

async function respond(request, env, ownerEmail, report) {
  const site = registrableDomain(report?.url || "");
  if (!site) return jsonNoStore({ error: "This audit has no site." }, 400);
  if (request.method === "PUT") {
    const input = await request.json().catch(() => null);
    const hasDevices = input?.devices !== undefined;
    const hasEngines = input?.engines !== undefined;
    const hasPlace = input?.place !== undefined;
    if (hasPlace && input.place !== null && typeof input.place !== "string") {
      return jsonNoStore({ error: "Send place as a city or ZIP code, or an empty string to stop." }, 400);
    }
    if ((!hasDevices && !hasEngines && !hasPlace) || (hasDevices && !RANK_DEVICES.includes(input.devices))) {
      return jsonNoStore({ error: `Send devices as one of ${RANK_DEVICES.join(", ")}, engines or place.` }, 400);
    }
    if (hasEngines && (!Array.isArray(input.engines) || cleanEngines(input.engines).length !== input.engines.length)) {
      return jsonNoStore({ error: `Send engines as a list drawn from ${EXTRA_ENGINES.join(", ")}.` }, 400);
    }
    const placed = hasPlace ? await placeFromInput(env, site, input.place) : null;
    if (placed?.error) {
      return jsonNoStore({ error: placed.error, suggestions: placed.suggestions || [] }, placed.status);
    }
    if (hasPlace) await saveRankPlace(env, ownerEmail, site, placed.place);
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
