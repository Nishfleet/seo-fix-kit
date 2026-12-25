/** @description Listing large crawls, showing one crawl and downloading an issue CSV, from the app and the API. */
import { largeCrawlIssue, largeCrawlIssueRowsSql } from "../../../shared/large-crawl-issues.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { filterVisible } from "../../lib/team-sites.js";
import { loadLargeRenderedCrawlFromRequest, loadLargeRenderedCrawl } from "./common.js";
import {
  largeCrawlSiteSummary,
  apiLargeCrawlSiteSummary,
  largeRenderedCrawlResponseForRow,
  apiLargeRenderedCrawlResponse
} from "./responses.js";
import { monthWindow, largeCrawlBillingStatus } from "./quota.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */

/** @param {Request} request @param {Env} env */
export async function listLargeRenderedCrawls(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const rows = filterVisible(
    access,
    await listLargeRenderedCrawlRows(env, access),
    (/** @type {LargeCrawlJobRow} */ row) => row.target_host
  );
  const [crawls, allowance] = await Promise.all([
    Promise.all(rows.map((row) => largeRenderedCrawlResponseForRow(env, row, { samples: false }))),
    largeCrawlAllowance(env, access)
  ]);
  return jsonNoStore({ ok: true, largeCrawls: crawls, allowance });
}

/** @param {Request} request @param {Env} env */
export async function apiListLargeRenderedCrawls(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const rows = await listLargeRenderedCrawlRows(env, /** @type {LargeCrawlAccess} */ (access));
  const crawls = await Promise.all(
    rows.map(async (row) =>
      apiLargeRenderedCrawlResponse(await largeRenderedCrawlResponseForRow(env, row, { samples: false }))
    )
  );
  return jsonNoStore({ ok: true, large_crawls: crawls });
}

/** @param {Request} request @param {Env} env */
export async function getLargeRenderedCrawl(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const loaded = await loadLargeRenderedCrawlFromRequest(request, env, access, "/api/large-crawls/");
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  return jsonNoStore({
    ok: true,
    largeCrawl: {
      ...(await largeRenderedCrawlResponseForRow(env, loaded.row)),
      siteSummary: await largeCrawlSiteSummary(env, loaded.row.id)
    }
  });
}

/** @param {Env} env @param {LargeCrawlAccess} access */
async function largeCrawlAllowance(env, access) {
  const billing = await largeCrawlBillingStatus(env, access);
  if (!billing.ok) return { included: false, message: billing.error };
  const month = monthWindow(new Date());
  const used = billing.crawlsPerMonth
    ? await env.WAITLIST_DB.prepare(`SELECT count FROM audit_usage WHERE bucket = ? LIMIT 1`)
        .bind(`large-crawl:owner-month:${month.key}:${String(access.ownerEmail || "").toLowerCase()}`)
        .first()
    : null;
  return {
    included: true,
    plan: billing.plan || "",
    planLabel: billing.planLabel || "",
    pagesPerCrawl: billing.pagesPerCrawl,
    crawlsPerMonth: billing.crawlsPerMonth,
    usedThisMonth: Number(used?.count || 0),
    resetsAt: month.resetAt.toISOString()
  };
}

/** @param {Request} request @param {Env} env */
export async function largeCrawlIssueCsv(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return largeCrawlIssueCsvForAccess(request, env, access);
}

/** @param {Request} request @param {Env} env */
export async function apiLargeCrawlIssueCsv(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return largeCrawlIssueCsvForAccess(request, env, /** @type {LargeCrawlAccess} */ (access));
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access */
async function largeCrawlIssueCsvForAccess(request, env, access) {
  const match = /\/(?:api|v1)\/large-crawls\/([^/]+)\/issues\/([a-z0-9-]+)\.csv$/.exec(new URL(request.url).pathname);
  const issue = largeCrawlIssue(match?.[2] || "");
  if (!match || !issue) return jsonNoStore({ error: "Unknown issue." }, 404);
  const loaded = await loadLargeRenderedCrawl(env, access, decodeURIComponent(match[1]));
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  const rows = await env.WAITLIST_DB.prepare(largeCrawlIssueRowsSql(issue)).bind(loaded.row.id).all();
  /** @param {unknown} value */
  const cell = (value) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [["URL", "Final URL", "Status", "Title", "Canonical", "Robots"].join(",")];
  for (const row of rows.results)
    lines.push([row.url, row.final_url, row.status_code, row.title, row.canonical, row.robots].map(cell).join(","));
  return new Response(`${lines.join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${loaded.row.target_host || "site"}-${issue.id}.csv"`,
      "cache-control": "no-store"
    }
  });
}

/** @param {Request} request @param {Env} env */
export async function apiGetLargeRenderedCrawl(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const loaded = await loadLargeRenderedCrawlFromRequest(
    request,
    env,
    /** @type {LargeCrawlAccess} */ (access),
    "/v1/large-crawls/"
  );
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  return jsonNoStore({
    ok: true,
    large_crawl: {
      ...apiLargeRenderedCrawlResponse(await largeRenderedCrawlResponseForRow(env, loaded.row)),
      site_summary: apiLargeCrawlSiteSummary(await largeCrawlSiteSummary(env, loaded.row.id), loaded.row.id)
    }
  });
}

/** @param {Env} env @param {LargeCrawlAccess} access */
export async function listLargeRenderedCrawlRows(env, access) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY updated_at DESC
     LIMIT 50`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .all();
  return /** @type {LargeCrawlJobRow[]} */ (rows.results);
}
