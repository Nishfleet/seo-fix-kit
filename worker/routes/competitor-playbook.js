import {
  PLAYBOOK_MAX_CSV_BYTES,
  PLAYBOOK_MAX_PAGES,
  buildCompetitorPlaybook,
  parseTopPagesCsv
} from "../../shared/competitor-playbook.js";
import { buildCrawlInventory } from "../../shared/crawl-inventory.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const TOO_BIG = "That export is over 8 MB. Export the top 20,000 pages or fewer and try again.";

export const playbookKey = (reportId) => `competitor-playbooks/${reportId}.json`;

function reportIdFromPath(rawUrl) {
  const match = new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/competitor-playbook$/);
  return match ? decodeURIComponent(match[1]) : "";
}

async function load(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: json({ error: "Report not found." }, 404) };
  return { reportId, report: reportWithAuditRow(parsed, row, reportId) };
}

async function apiLoad(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  const reportId = apiAuditIdFromPath(request.url, "/v1/audits/", "/competitor-playbook");
  const resolved = await resolveApiAuditReport(env, access, reportId);
  if (!resolved.ok)
    return {
      response: jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status)
    };
  return { reportId: resolved.report.id || reportId, report: resolved.report };
}

async function storedPlaybook(env, loaded) {
  const object = await env.REPORTS?.get(playbookKey(loaded.reportId));
  const stored = object ? await object.json().catch(() => null) : null;
  return jsonNoStore({ ok: true, playbook: stored?.status === "ready" ? stored : null });
}

export async function getCompetitorPlaybook(request, env) {
  const loaded = await load(request, env);
  return loaded.response || storedPlaybook(env, loaded);
}

export async function apiGetCompetitorPlaybook(request, env) {
  const loaded = await apiLoad(request, env);
  return loaded.response || storedPlaybook(env, loaded);
}

async function ownSitemapUrls(report, options) {
  try {
    const inventory = await buildCrawlInventory(report.url, {
      maxUrls: PLAYBOOK_MAX_PAGES,
      maxSitemaps: 25,
      fetcher: options.fetcher,
      privateAddressResolver: options.privateAddressResolver ?? resolvesToPrivateAddress,
      includeUrls: true
    });
    return (inventory.urls || []).map((item) => item.url);
  } catch {
    return [];
  }
}

export async function uploadCompetitorPlaybook(request, env, options = {}) {
  const loaded = await load(request, env);
  return loaded.response || playbookFromUpload(request, env, loaded, options);
}

export async function apiUploadCompetitorPlaybook(request, env, options = {}) {
  const loaded = await apiLoad(request, env);
  return loaded.response || playbookFromUpload(request, env, loaded, options);
}

async function playbookFromUpload(request, env, loaded, options) {
  if (Number(request.headers.get("content-length") || 0) > PLAYBOOK_MAX_CSV_BYTES) {
    return jsonNoStore({ error: TOO_BIG }, 413);
  }
  const raw = await request.text();
  const text = String(request.headers.get("content-type") || "").includes("json")
    ? String(parseJson(raw, {})?.csv || "")
    : raw;
  if (text.length > PLAYBOOK_MAX_CSV_BYTES) return jsonNoStore({ error: TOO_BIG }, 413);
  const parsed = parseTopPagesCsv(text);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, 422);
  const { report, reportId } = loaded;
  if (parsed.domain === registrableDomain(report.url)) {
    return jsonNoStore(
      { error: "That export is for your own site. Export Top Pages for a competitor's domain instead." },
      422
    );
  }
  const playbook = buildCompetitorPlaybook({
    targetUrl: report.url,
    ownUrls: await ownSitemapUrls(report, options),
    ownPages: (report.pages || []).map((page) => ({ url: page.url, title: page.title })),
    competitors: [{ domain: parsed.domain, source: parsed.source, pages: parsed.pages }],
    now: options.now ?? Date.now()
  });
  if (playbook.status !== "ready") {
    return jsonNoStore({ error: "No competitor pages could be compared. Check the export has page URLs." }, 422);
  }
  playbook.upload = {
    domain: parsed.domain,
    rows: parsed.pages.length,
    assetRows: parsed.assetRows,
    otherDomainRows: parsed.otherDomainRows,
    hasTraffic: parsed.hasTraffic
  };
  await env.REPORTS?.put(playbookKey(reportId), JSON.stringify(playbook), {
    httpMetadata: { contentType: "application/json" }
  }).catch((error) => console.error("Competitor playbook was not saved", error));
  return jsonNoStore({ ok: true, playbook });
}
