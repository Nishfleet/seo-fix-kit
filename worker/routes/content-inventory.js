import { INVENTORY_PAGES, inventoryMonth, inventorySummary, previousMonth } from "../../shared/content-inventory.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { hostKey } from "../../shared/search-data.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { contentInventoryOn, inventoryRows } from "../lib/content-inventory.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { paidPlanKey } from "../lib/spend-budget.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const reportIdFromPath = (/** @type {string} */ rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

async function months(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ host) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT month FROM content_inventory_pages WHERE owner_email = ? AND site_host = ? ORDER BY month DESC LIMIT 24`
  )
    .bind(ownerEmail, host)
    .all()
    .catch(() => ({ results: [] }));
  return (rows.results || []).map((row) => row.month);
}

export async function contentInventoryFor(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {{ url?: string } | undefined} */ report,
  wanted = ""
) {
  const host = (() => {
    try {
      return hostKey(new URL(/** @type {string} */ (report?.url || "")).hostname);
    } catch {
      return "";
    }
  })();
  if (!host) return null;
  const list = await months(env, ownerEmail, host);
  const month = /** @type {string} */ (
    /^\d{4}-\d{2}$/.test(wanted) && list.includes(wanted) ? wanted : list[0] || inventoryMonth()
  );
  const [current, previous, plan] = await Promise.all([
    inventoryRows(env, ownerEmail, host, month),
    inventoryRows(env, ownerEmail, host, previousMonth(month)),
    paidPlanKey(env, ownerEmail, "")
  ]);
  const before = new Map(previous.map((row) => [row.url, row]));
  const rows = current.map((row) => {
    const old = before.get(row.url);
    const previousScore = old && Number.isFinite(old.score) ? old.score : null;
    return {
      ...row,
      previousScore,
      change:
        previousScore !== null && Number.isFinite(row.score) ? /** @type {number} */ (row.score) - previousScore : null
    };
  });
  return {
    site: host,
    month,
    previousMonth: previousMonth(month),
    months: list,
    pagesPerMonth: INVENTORY_PAGES[/** @type {keyof typeof INVENTORY_PAGES} */ (plan)] || 0,
    available: contentInventoryOn(env),
    summary: inventorySummary(current, previous),
    rows
  };
}

export async function reportContentInventory(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return json({ error: "Report not found." }, 404);
  const report = reportWithAuditRow(parsed, row, reportId);
  const month = new URL(request.url).searchParams.get("month") || "";
  const inventory = await contentInventoryFor(env, row.owner_email || access.ownerEmail, report, month);
  if (!inventory) return jsonNoStore({ error: "This audit has no site." }, 400);
  return jsonNoStore({ ok: true, inventory });
}

export async function apiContentInventory(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/content-inventory");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  const month = new URL(request.url).searchParams.get("month") || "";
  const inventory = await contentInventoryFor(env, access.ownerEmail, resolved.report, month);
  if (!inventory) return jsonNoStore({ error: "This audit has no site." }, 400);
  return jsonNoStore({ ok: true, inventory });
}
