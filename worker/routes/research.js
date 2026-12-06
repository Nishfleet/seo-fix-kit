import { KEYWORD_MARKETS, marketFor } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { keywordGap } from "../../shared/research-data.js";
import { publicUrlStatus } from "../../shared/url-safety.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ResearchError, backlinkDepth, keywordResearch, researchOn } from "../lib/paid-research.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

function domainFrom(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const status = publicUrlStatus(/^https?:\/\//i.test(text) ? text : `https://${text}/`);
  return status.ok ? registrableDomain(status.url) : "";
}

const cleanSeed = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

function failure(error) {
  if (error instanceof ResearchError) return jsonNoStore({ error: error.message }, error.status);
  console.error("Research call failed", error);
  return jsonNoStore({ error: "The data provider didn't answer. Try again in a minute." }, 502);
}

async function runKeywords(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  const mode = input?.mode === "related" ? "related" : "ranked";
  const asked = String(input?.country || "").toUpperCase();
  const market = KEYWORD_MARKETS[asked] ? asked : marketFor(own, env.KEYWORD_VOLUME_COUNTRY);
  try {
    if (mode === "related") {
      const seed = cleanSeed(input?.seed);
      if (!seed) return jsonNoStore({ error: "Enter a seed keyword." }, 400);
      return jsonNoStore({ ok: true, research: await keywordResearch(env, who, { mode, seed, market }, options) });
    }
    const target = input?.target ? domainFrom(input.target) : own;
    if (!target) return jsonNoStore({ error: "Enter a domain, like rival.com." }, 400);
    const research = await keywordResearch(env, who, { mode, target, market }, options);
    if (target === own || !own) return jsonNoStore({ ok: true, research });
    const mine = await keywordResearch(env, who, { mode, target: own, market }, options);
    return jsonNoStore({ ok: true, research: { ...research, gap: keywordGap(mine.keywords, research.keywords) } });
  } catch (error) {
    return failure(error);
  }
}

async function runBacklinks(env, who, report, input, options) {
  const target = input?.target ? domainFrom(input.target) : registrableDomain(report?.url || "");
  if (!target) return jsonNoStore({ error: "Enter a domain, like rival.com." }, 400);
  try {
    return jsonNoStore({ ok: true, backlinks: await backlinkDepth(env, who, { target }, options) });
  } catch (error) {
    return failure(error);
  }
}

async function ownedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: json({ error: "Report not found." }, 404) };
  return {
    who: { ownerEmail: row.owner_email || access.ownerEmail, accessMode: access.accessMode },
    report: reportWithAuditRow(parsed, row, reportId)
  };
}

async function apiReport(request, env, suffix) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  const resolved = await resolveApiAuditReport(env, access, apiAuditIdFromPath(request.url, "/v1/audits/", suffix));
  if (!resolved.ok)
    return {
      response: jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status)
    };
  return { who: { ownerEmail: access.ownerEmail, accessMode: access.accessMode }, report: resolved.report };
}

export async function getResearchStatus(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, available: researchOn(env) });
}

export async function postKeywordResearch(request, env, options = {}) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return runKeywords(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

export async function postBacklinkDepth(request, env, options = {}) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return runBacklinks(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

export async function apiKeywordResearch(request, env, options = {}) {
  const loaded = await apiReport(request, env, "/keyword-research");
  if (loaded.response) return loaded.response;
  return runKeywords(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

export async function apiBacklinkDepth(request, env, options = {}) {
  const loaded = await apiReport(request, env, "/backlink-depth");
  if (loaded.response) return loaded.response;
  return runBacklinks(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}
