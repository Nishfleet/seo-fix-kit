import { KEYWORD_MARKETS, marketFromLang } from "../../shared/keyword-volume.js";
import { chosenMarket, domainMarket, saveSiteMarket, siteMarket } from "../lib/site-market.js";
import { registrableDomain } from "../../shared/link-graph.js";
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
  dataForSeoRouted
} from "../lib/rank-tracking.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

/** @typedef {{ url?: string, pages?: { static?: { lang?: unknown } | null }[] | null } | null | undefined} DevicesReport */
/** @typedef {Record<string, unknown>} MarketTable */

/** @param {string} rawUrl */
const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {DevicesReport} report */
async function settings(env, ownerEmail, site, report) {
  const chosen = await chosenMarket(env, ownerEmail, site);
  const fromDomain = domainMarket(env, site);
  const fromPage = marketFromLang(report?.pages?.[0]?.static?.lang);
  const place = await rankPlaceFor(env, ownerEmail, site);
  const address =
    !place && rankQueueOn(env) ? await businessProfileAddress(env, ownerEmail, site).catch(() => null) : null;
  const businessPlace = address ? address.locality || address.postalCode : null;
  return {
    site,
    devices: await rankDevicesFor(env, ownerEmail, site),
    mobileReady: dataForSeoRouted(env),
    engines: await rankEnginesFor(env, ownerEmail, site),
    enginesReady: rankQueueOn(env),
    place,
    businessPlace,
    market: chosen || fromDomain,
    marketChosen: Boolean(chosen),
    domainMarket: fromDomain,
    suggestedMarket: !chosen && fromPage && fromPage !== fromDomain ? fromPage : null,
    markets: Object.keys(KEYWORD_MARKETS)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {unknown} value
 * @returns {Promise<{ place: { code: number, name: string } | null, error?: undefined, suggestions?: undefined, status?: undefined } | { error: string, status: number, suggestions?: unknown[], place?: undefined }>} */
async function placeFromInput(env, ownerEmail, site, value) {
  const query = cleanPlaceQuery(value);
  if (!query) return { place: null };
  if (!rankQueueOn(env)) return { error: "City and ZIP checks aren’t available yet.", status: 409 };
  const found = await findPlace(env, await siteMarket(env, ownerEmail, site), query);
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

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {DevicesReport} report */
async function respond(request, env, ownerEmail, report) {
  const site = registrableDomain(report?.url || "");
  if (!site) return jsonNoStore({ error: "This audit has no site." }, 400);
  if (request.method === "PUT") {
    const input = /** @type {{ devices?: unknown, engines?: unknown, place?: unknown, market?: unknown } | null} */ (
      await request.json().catch(() => null)
    );
    const hasDevices = input?.devices !== undefined;
    const hasEngines = input?.engines !== undefined;
    const hasPlace = input?.place !== undefined;
    const hasMarket = input?.market !== undefined;
    const market = String(input?.market ?? "").toUpperCase();
    if (hasMarket && market && !(/** @type {MarketTable} */ (KEYWORD_MARKETS)[market])) {
      return jsonNoStore(
        {
          error: `Send market as one of ${Object.keys(KEYWORD_MARKETS).join(", ")}, or an empty string for the domain's own.`
        },
        400
      );
    }
    if (hasPlace && input?.place !== null && typeof input?.place !== "string") {
      return jsonNoStore({ error: "Send place as a city or ZIP code, or an empty string to stop." }, 400);
    }
    if (
      (!hasDevices && !hasEngines && !hasPlace && !hasMarket) ||
      (hasDevices && !RANK_DEVICES.includes(/** @type {string} */ (input?.devices)))
    ) {
      return jsonNoStore(
        { error: `Send devices as one of ${RANK_DEVICES.join(", ")}, engines, place or market.` },
        400
      );
    }
    if (hasEngines && (!Array.isArray(input.engines) || cleanEngines(input.engines).length !== input.engines.length)) {
      return jsonNoStore({ error: `Send engines as a list drawn from ${EXTRA_ENGINES.join(", ")}.` }, 400);
    }
    if (hasMarket) {
      const before = await siteMarket(env, ownerEmail, site);
      await saveSiteMarket(env, ownerEmail, site, market);
      if ((await siteMarket(env, ownerEmail, site)) !== before && !hasPlace) {
        await saveRankPlace(env, ownerEmail, site, null);
      }
    }
    const placed = hasPlace ? await placeFromInput(env, ownerEmail, site, input.place) : null;
    if (placed?.error) {
      return jsonNoStore({ error: placed.error, suggestions: placed.suggestions || [] }, placed.status);
    }
    if (hasPlace) await saveRankPlace(env, ownerEmail, site, placed?.place);
    if (hasDevices) await saveRankDevices(env, ownerEmail, site, input.devices);
    if (hasEngines) await saveRankEngines(env, ownerEmail, site, input.engines);
  }
  return jsonNoStore({ ok: true, rankDevices: await settings(env, ownerEmail, site, report) });
}

/** @param {Request} request @param {Env} env */
export async function reportRankDevices(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return json({ error: "Report not found." }, 404);
  return respond(request, env, row.owner_email || access.ownerEmail, reportWithAuditRow(parsed, row, reportId));
}

/** @param {Request} request @param {Env} env */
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
