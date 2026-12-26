import { registrableDomain } from "../../shared/link-graph.js";
import { linkOpportunitiesTeaser } from "../../shared/link-opportunities.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { linkOpportunitiesFor, saveOutreach } from "../lib/link-opportunities.js";
import {
  LinkOutreachError,
  checkPromisedLinks,
  contactsFor,
  draftOutreachEmail,
  rivalPageGapFor,
  journalistRequestsFor,
  unlinkedMentionsFor
} from "../lib/link-outreach.js";
import { readOwnedReport } from "../lib/report-store.js";
import { VideoFactsError, videoFactsFor, videoFactsOn } from "../lib/video-facts.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";

/** @typedef {NonNullable<Awaited<ReturnType<typeof readOwnedReport>>>["report"]} OwnedReport */

/** @param {string} rawUrl */
const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

/** @param {Request} request @param {Env} env
 * @returns {Promise<{ response: Response, ownerEmail?: undefined, report?: undefined } | { response?: undefined, ownerEmail: string, report: OwnedReport }>} */
async function ownedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = reportIdFromPath(request.url);
  const owned = await readOwnedReport(env, access, reportId);
  if (!owned) return { response: json({ error: "Report not found." }, 404) };
  const { row, report } = owned;
  return {
    ownerEmail: row.owner_email || access.ownerEmail,
    report
  };
}

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {Parameters<typeof linkOpportunitiesFor>[2] & { url?: string }} report */
async function writeOutreach(request, env, ownerEmail, report) {
  const input = await request.json().catch(() => null);
  const site = registrableDomain(report.url || "");
  if (!input || typeof input !== "object" || !site) return jsonNoStore({ error: "Send a JSON body." }, 400);
  const saved = await saveOutreach(env, ownerEmail, site, input);
  return saved.ok ? jsonNoStore({ ok: true, outreach: saved.outreach }) : jsonNoStore({ error: saved.error }, 400);
}

/** @param {Request} request @param {Env} env */
export async function getReportLinkOpportunities(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, links: await linkOpportunitiesFor(env, loaded.ownerEmail, loaded.report) });
}

/** @param {Request} request @param {Env} env */
export async function saveReportOutreach(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return writeOutreach(request, env, loaded.ownerEmail, loaded.report);
}

/** @param {Request} request @param {Env} env */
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

/** @param {Request} request @param {Env} env */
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

/** @param {unknown} error */
const outreachError = (error) =>
  isAiBudgetError(error)
    ? aiPausedResponse()
    : error instanceof LinkOutreachError || error instanceof VideoFactsError
      ? jsonNoStore({ error: error.message, code: error.code }, error.status)
      : jsonNoStore({ error: "That didn't work. Try again." }, 502);

/** @param {Request} request @param {Env} env */
export async function reportLinkOutreach(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  const url = new URL(request.url);
  const action = url.pathname.split("/").pop();
  const site = registrableDomain(loaded.report.url || "");
  try {
    if (request.method === "GET" && action === "mentions") {
      return jsonNoStore({
        ok: true,
        mentions: await unlinkedMentionsFor(env, loaded.report, { brand: url.searchParams.get("brand") || "" })
      });
    }
    if (request.method === "GET" && action === "journalist-requests") {
      return jsonNoStore({ ok: true, requests: await journalistRequestsFor(env, loaded.report) });
    }
    if (request.method === "GET" && action === "contacts") {
      return jsonNoStore({
        ok: true,
        contacts: await contactsFor(env, url.searchParams.get("domain") || "", {
          siteLanguage: loaded.report.pages?.[0]?.rendered?.lang || loaded.report.pages?.[0]?.lang || ""
        })
      });
    }
    if (request.method === "POST" && action === "check-links") {
      return jsonNoStore({ ok: true, checks: await checkPromisedLinks(env, loaded.ownerEmail, site) });
    }
    if (request.method === "POST" && action === "rival-gap") {
      const body = await request.json().catch(() => ({}));
      return jsonNoStore({
        ok: true,
        gap: await rivalPageGapFor(loaded.report, {
          rivalUrl: typeof body?.rivalUrl === "string" ? body.rivalUrl : "",
          rivalTitle: typeof body?.rivalTitle === "string" ? body.rivalTitle : ""
        })
      });
    }
    if (request.method === "GET" && action === "video-facts") {
      return jsonNoStore({ ok: true, on: videoFactsOn(env) });
    }
    if (request.method === "POST" && action === "video-facts") {
      const body = await request.json().catch(() => ({}));
      const access = await betaAccessStatus(request, env);
      const read = await videoFactsFor(env, {
        ownerEmail: loaded.ownerEmail,
        accessMode: access.accessMode,
        report: loaded.report,
        videoUrl: typeof body?.videoUrl === "string" ? body.videoUrl : "",
        prospect: typeof body?.domain === "string" ? body.domain : ""
      });
      return jsonNoStore({ ok: true, ...read });
    }
    if (request.method === "POST" && action === "draft") {
      const body = await request.json().catch(() => ({}));
      const domain = registrableDomain(body?.domain || "");
      if (!domain) return jsonNoStore({ error: "Pass the prospect's domain." }, 400);
      const links =
        /** @type {Partial<Extract<Awaited<ReturnType<typeof linkOpportunitiesFor>>, { opportunities: unknown }>>} the empty result has neither list */ (
          await linkOpportunitiesFor(env, loaded.ownerEmail, loaded.report)
        );
      const opportunity = [...(links.opportunities || []), ...(links.outreach || [])].find(
        (row) => row.domain === domain
      ) || { domain, reasons: [] };
      const access = await betaAccessStatus(request, env);
      const draft = await draftOutreachEmail(env, {
        ownerEmail: loaded.ownerEmail,
        accessMode: access.accessMode,
        report: loaded.report,
        opportunity,
        contactName: typeof body?.contactName === "string" ? body.contactName : ""
      });
      return jsonNoStore({ ok: true, draft });
    }
  } catch (error) {
    return outreachError(error);
  }
  return jsonNoStore({ error: "Not found." }, 404);
}
