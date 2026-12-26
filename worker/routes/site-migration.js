import { buildCrawlInventory } from "../../shared/crawl-inventory.js";
import {
  MIGRATION_URL_LIMIT,
  buildRedirectMap,
  legacyUrls,
  parseWaybackUrls,
  stagingDiff,
  waybackListUrl
} from "../../shared/migration-kit.js";
import { shopifyGraphql } from "../../shared/fix-apply/shopify.js";
import { listConnections, loadConnection, vendorRequest } from "../lib/fix-connections.js";
import { resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasFullReportAccess, planRequiredResponse } from "../lib/plan-access.js";
import { readOwnedReport } from "../lib/report-store.js";

const PASTED_LIMIT = 200_000;
const SITEMAP_TIME_MS = 15_000;

/** @typedef {import("../lib/report-data.js").ReportAccess} ReportAccess */
/** @typedef {import("../../shared/audit/types").AuditFetcher} AuditFetcher */
/** @typedef {{ fetcher?: AuditFetcher, privateAddressResolver?: import("../../shared/audit/types").PrivateDnsGuard,
 *   archiveFetcher?: (url: string, init?: RequestInit) => Promise<Response>,
 *   shopifyRequest?: typeof vendorRequest }} MigrationOptions Network stand-ins for tests */

/** @param {string} rawUrl */
const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/migration$/)?.[1] || "");

/** @param {Env} env @param {ReportAccess} access @param {string} reportId */
async function ownedReport(env, access, reportId) {
  return (await readOwnedReport(env, access, reportId))?.report ?? null;
}

/** @param {string} value */
const hostOf = (value) => {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {{ url?: string }} report @param {MigrationOptions} options */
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

const ARCHIVE_TIME_MS = 12_000;
const SHOPIFY_PUSH_LIMIT = 500;
const SHOPIFY_PUSH_PARALLEL = 4;

/** @param {string} host @param {MigrationOptions} options */
async function archivedUrls(host, options) {
  const fetcher = options.archiveFetcher || safeFetch;
  try {
    const response = await fetcher(waybackListUrl(host), {
      headers: { accept: "application/json", "user-agent": "SEOFixKit/1.0 (+https://seofixkit.com/bot)" },
      signal: AbortSignal.timeout(ARCHIVE_TIME_MS)
    });
    return response.ok ? parseWaybackUrls(await response.json()) : [];
  } catch {
    return [];
  }
}

/** @param {Request} request @param {Env} env @param {MigrationOptions} [options] */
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
  const [sitemapUrls, archiveUrls] = await Promise.all([
    input.includeSitemaps === false ? [] : oldSitemapUrls(oldReport, options),
    input.includeArchive === false ? [] : archivedUrls(hostOf(oldReport.url), options)
  ]);
  const legacy = legacyUrls(oldReport, {
    sitemapUrls,
    archiveUrls,
    extraUrls: pasted.split(/[\s,]+/).filter(Boolean)
  });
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
      archive: legacy.filter((item) => item.sources.includes("archive")).length,
      list: legacy.filter((item) => item.sources.includes("list")).length
    },
    shopify: (await listConnections(env, access.ownerEmail))
      .filter((row) => row.provider === "shopify" && hostOf(`https://${row.siteHost}`) === hostOf(oldReport.url))
      .map((row) => ({ id: row.id, label: row.accountLabel || row.siteHost }))
      .slice(0, 1),
    redirects,
    diff: stagingDiff(oldReport, newReport, redirects.rows)
  });
}

/** @param {string} rawUrl */
const reportIdForShopify = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/migration\/shopify$/)?.[1] || "");

const REDIRECT_CREATE = `mutation($redirect: UrlRedirectInput!) {
  urlRedirectCreate(urlRedirect: $redirect) { urlRedirect { id } userErrors { field message } }
}`;

/** @param {unknown} rows */
function cleanRedirects(rows) {
  const seen = new Set();
  /** @type {{ from: string, to: string }[]} */
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const from = String(row?.from || "").trim();
    const to = String(row?.to || "").trim();
    if (!from.startsWith("/") || from.length > 500 || !to || to.length > 1000 || from === to || seen.has(from))
      continue;
    if (!to.startsWith("/") && !/^https:\/\//i.test(to)) continue;
    seen.add(from);
    out.push({ from, to });
  }
  return out;
}

/** @param {Request} request @param {Env} env @param {MigrationOptions} [options] */
export async function pushShopifyRedirects(request, env, options = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdForShopify(request.url);
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") return jsonNoStore({ error: "Send a JSON body." }, 400);
  const report = await ownedReport(env, access, reportId);
  if (!report) return json({ error: "Report not found." }, 404);
  if (!(await hasFullReportAccess(env, access, reportId))) return planRequiredResponse();
  const redirects = cleanRedirects(input.redirects);
  if (!redirects.length) return jsonNoStore({ error: "There are no redirects to send." }, 400);
  if (redirects.length > SHOPIFY_PUSH_LIMIT)
    return jsonNoStore(
      { error: `Send up to ${SHOPIFY_PUSH_LIMIT} redirects at a time, or import the Shopify CSV.` },
      413
    );
  let connection;
  try {
    connection = await loadConnection(env, access.ownerEmail, String(input.connectionId || ""));
  } catch {
    return jsonNoStore({ error: "We couldn’t open your Shopify connection. Reconnect the store and try again." }, 409);
  }
  if (!connection || connection.provider !== "shopify")
    return jsonNoStore({ error: "Connect your Shopify store first." }, 404);
  if (hostOf(`https://${connection.siteHost}`) !== hostOf(report.url))
    return jsonNoStore(
      { error: `That store is ${connection.siteHost}, but the old site is ${hostOf(report.url)}.` },
      409
    );
  const request_ = options.shopifyRequest || vendorRequest;
  /** @type {{ from: string, error: string }[]} */
  const failed = [];
  let created = 0;
  const queue = [...redirects];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      try {
        const data = await shopifyGraphql(request_, connection, REDIRECT_CREATE, {
          redirect: { path: row.from, target: row.to }
        });
        const errors = data?.urlRedirectCreate?.userErrors || [];
        if (errors.length)
          failed.push({
            from: row.from,
            error: errors
              .map((item) => item.message)
              .join("; ")
              .slice(0, 200)
          });
        else created += 1;
      } catch (error) {
        failed.push({
          from: row.from,
          error: [401, 403].includes(
            /** @type {number} */ (/** @type {{ status?: unknown } | undefined} */ (error)?.status)
          )
            ? "Reconnect Shopify to allow redirects (the store must grant URL redirect access)."
            : "Shopify didn’t accept this redirect. Try again, or import the Shopify CSV."
        });
      }
    }
  };
  await Promise.all(Array.from({ length: SHOPIFY_PUSH_PARALLEL }, worker));
  return jsonNoStore({ ok: true, created, failed: failed.slice(0, 50), failedCount: failed.length });
}
