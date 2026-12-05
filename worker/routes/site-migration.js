import { buildCrawlInventory } from "../../shared/crawl-inventory.js";
import { MIGRATION_URL_LIMIT, buildRedirectMap, legacyUrls, stagingDiff } from "../../shared/migration-kit.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasFullReportAccess, planRequiredResponse } from "../lib/plan-access.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";

const PASTED_LIMIT = 200_000;
const SITEMAP_TIME_MS = 15_000;

const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/migration$/)?.[1] || "");

async function ownedReport(env, access, reportId) {
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  return parsed ? reportWithAuditRow(parsed, row, reportId) : null;
}

const hostOf = (value) => {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

async function oldSitemapUrls(report, options) {
  const deadline = Date.now() + SITEMAP_TIME_MS;
  const fetcher = options.fetcher;
  try {
    const inventory = await buildCrawlInventory(report.url, {
      maxUrls: MIGRATION_URL_LIMIT,
      maxSitemaps: 25,
      fetcher:
        fetcher &&
        ((input, init) =>
          Date.now() > deadline ? Promise.reject(new Error("Sitemap time limit reached.")) : fetcher(input, init)),
      privateAddressResolver: options.privateAddressResolver ?? resolvesToPrivateAddress,
      includeUrls: true
    });
    return (inventory.urls || []).map((item) => item.url);
  } catch {
    return [];
  }
}

export async function buildSiteMigration(request, env, options = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") return jsonNoStore({ error: "Send a JSON body." }, 400);
  const compareId = String(input.compareReportId || "");
  if (!compareId || compareId === reportId)
    return jsonNoStore({ error: "Pick the report of the new or staging site to compare with." }, 400);
  const pasted = String(input.extraUrls || "");
  if (pasted.length > PASTED_LIMIT) return jsonNoStore({ error: "Paste up to 200 KB of addresses at a time." }, 413);
  const [oldReport, newReport] = await Promise.all([
    ownedReport(env, access, reportId),
    ownedReport(env, access, compareId)
  ]);
  if (!oldReport || !newReport) return json({ error: "Report not found." }, 404);
  if (!(await hasFullReportAccess(env, access, reportId))) return planRequiredResponse();
  const sitemapUrls = input.includeSitemaps === false ? [] : await oldSitemapUrls(oldReport, options);
  const legacy = legacyUrls(oldReport, { sitemapUrls, extraUrls: pasted.split(/[\s,]+/).filter(Boolean) });
  const sameSite = hostOf(oldReport.url) === hostOf(newReport.url);
  const redirects = buildRedirectMap(legacy, newReport, { sameSite });
  return jsonNoStore({
    ok: true,
    oldSite: { id: reportId, url: oldReport.url, createdAt: oldReport.createdAt || "" },
    newSite: { id: compareId, url: newReport.url, createdAt: newReport.createdAt || "" },
    legacyCount: legacy.length,
    sources: {
      crawl: legacy.filter((item) => item.sources.includes("crawl")).length,
      search: legacy.filter((item) => item.sources.includes("search")).length,
      links: legacy.filter((item) => item.sources.includes("links")).length,
      sitemap: legacy.filter((item) => item.sources.includes("sitemap")).length,
      list: legacy.filter((item) => item.sources.includes("list")).length
    },
    redirects,
    diff: stagingDiff(oldReport, newReport, redirects.rows)
  });
}
