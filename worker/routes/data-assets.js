import {
  buildDataAssetIdeas,
  dataAssetsTeaser,
  playbookAssetPages,
  reportDataAssetInput
} from "../../shared/data-assets.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { playbookKey } from "./competitor-playbook.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const reportIdFromPath = (/** @type {string} */ rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

async function competitorPages(/** @type {Env} */ env, /** @type {string} */ reportId) {
  if (!reportId || !env?.REPORTS) return [];
  const object = await env.REPORTS.get(playbookKey(reportId)).catch(() => null);
  const stored = object ? await object.json().catch(() => null) : null;
  return playbookAssetPages(stored);
}

export async function dataAssetsFor(
  /** @type {Env} */ env,
  /** @type {string} */ reportId,
  /** @type {Parameters<typeof reportDataAssetInput>[0]} */ report,
  now = Date.now()
) {
  return buildDataAssetIdeas(reportDataAssetInput(report, await competitorPages(env, reportId), now));
}

export async function getReportDataAssets(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return json({ error: "Report not found." }, 404);
  const report = reportWithAuditRow(parsed, row, reportId);
  return jsonNoStore({ ok: true, assets: await dataAssetsFor(env, reportId, report) });
}

export async function apiGetDataAssets(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/data-assets");
  const owner =
    /** @type {{ ownerEmail: string, accessMode?: unknown }} @description apiAccessStatus returned ok, so access names the key owner */ (
      access
    );
  const resolved = await resolveApiAuditReport(env, owner, id, { allowTeaser: true });
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  const assets = await dataAssetsFor(env, resolved.report.id || id, resolved.report);
  if (resolved.locked) return jsonNoStore({ ok: true, ...teaserLock(request), assets: dataAssetsTeaser(assets) });
  return jsonNoStore({ ok: true, assets });
}
