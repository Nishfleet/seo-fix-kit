import { parseDataForSeoBacklinks, VENDOR_BACKLINKS_LIMIT } from "../../shared/backlinks.js";
import { dataForSeoOn } from "./rank-tracking.js";
import { monthlyAllowance, jobScope, paidPlanKey, recordSpend } from "./spend-budget.js";
import { vendorCallBilled } from "../../shared/spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

const BACKLINKS_URL = "https://api.dataforseo.com/v3/backlinks/backlinks/live";
const TIMEOUT_MS = 60_000;
const CACHE_MS = 7 * 86_400_000;
export const BACKLINKS_CALL_COST_USD = 0.03;

/** @param {string} domain */
export const vendorBacklinksKey = (domain) => `link-cache/dataforseo-backlinks/${domain}.json`;

/** @param {Env} env */
export function vendorBacklinksOn(env) {
  return dataForSeoOn(env) && String(env?.PAID_BACKLINKS ?? "").trim() !== "false";
}

/** @param {Env} env
 * @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} domain */
async function askBacklinks(env, domain, fetcher) {
  const auth = btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`);
  const response = await fetcher(BACKLINKS_URL, {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
    body: JSON.stringify([
      {
        target: domain,
        mode: "one_per_domain",
        limit: VENDOR_BACKLINKS_LIMIT,
        order_by: ["domain_from_rank,desc"],
        backlinks_status_type: "live",
        exclude_internal_backlinks: true,
        rank_scale: "one_hundred"
      }
    ]),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  const task = payload?.tasks?.[0];
  if (!response.ok || !task || Number(task.status_code) !== 20000) {
    throw new Error(`Backlinks API answered ${task?.status_code || response.status}`);
  }
  return payload;
}

/** @param {Env} env
 * @param {{ owner_email?: string | null, access_mode?: string | null }} job
 * @param {string} domain */
export async function vendorBacklinksFor(env, job, domain, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!vendorBacklinksOn(env) || !env.REPORTS || !domain) return null;
  const ownerEmail = String(job?.owner_email || "");
  const plan = await paidPlanKey(env, ownerEmail, String(job?.access_mode || ""), jobScope(job));
  if (!plan) return null;
  const key = vendorBacklinksKey(domain);
  const cached = await env.REPORTS.get(key);
  if (cached) {
    const body = await cached.json().catch(() => null);
    if (body && now - Date.parse(body.checkedAt) < CACHE_MS) return { ...body, cached: true };
  }
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(BACKLINKS_CALL_COST_USD))) return null;
  try {
    const answer = await askBacklinks(env, domain, fetcher).catch((error) => {
      if (!vendorCallBilled(error)) allowance.refund(BACKLINKS_CALL_COST_USD);
      throw error;
    });
    const parsed = parseDataForSeoBacklinks(answer, now);
    if (!parsed) return null;
    const result = { ...parsed, checkedAt: new Date(now).toISOString() };
    await env.REPORTS.put(key, JSON.stringify(result), { httpMetadata: { contentType: "application/json" } }).catch(
      () => null
    );
    return { ...result, cached: false };
  } finally {
    await recordSpend(env, ownerEmail, "dataforseo-backlinks", allowance, now);
  }
}
