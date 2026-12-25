/** @description Large crawl limits: active and latest crawls for a target, the monthly quota check and the plan and billing status that set the page budget. */
import { largeCrawlPlanFor } from "../../../shared/crawl-depth.js";
import { LARGE_RENDERED_CRAWL_TARGET_PAGES } from "../../../shared/large-rendered-crawl.js";
import { checkQuotaSet } from "../../lib/security.js";
import { dayWindow, safeHostname } from "../../lib/text.js";
import { offerEntitlementsForOwner } from "../../lib/offers.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */

/** @typedef {{ ok: true, pagesPerCrawl: number, crawlsPerMonth: number, planLabel: string, plan?: string } | { ok: false, status: number, code: string, error: string }} LargeCrawlBilling */

/** @param {Env} env @param {LargeCrawlAccess} access @param {string} targetUrl */
export async function activeLargeRenderedCrawlForTarget(env, access, targetUrl) {
  return /** @type {Promise<LargeCrawlJobRow | null>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT *
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND target_url = ?
       AND status IN ('queued', 'running', 'retrying')
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY created_at DESC
     LIMIT 1`
    )
      .bind(access.ownerEmail, targetUrl, new Date().toISOString())
      .first()
  );
}

/** @param {Env} env @param {LargeCrawlAccess} access */
export async function activeLargeRenderedCrawlCount(env, access) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND status IN ('queued', 'running', 'retrying')
       AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .first();
  return Number(row?.count || 0);
}

/** @param {Env} env @param {LargeCrawlAccess} access @param {string} targetUrl */
export async function latestLargeRenderedCrawlForTarget(env, access, targetUrl) {
  return /** @type {Promise<{ id: string } | null>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT id
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND target_url = ?
       AND status IN ('ready_to_merge', 'completed')
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY updated_at DESC
     LIMIT 1`
    )
      .bind(access.ownerEmail, targetUrl, new Date().toISOString())
      .first()
  );
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {string} targetUrl
 * @param {{ crawlsPerMonth?: number, planLabel?: string }} [billing] */
export async function largeCrawlQuotaStatus(request, env, access, targetUrl, billing = {}) {
  const day = dayWindow(new Date());
  const month = monthWindow(new Date());
  const targetKey = safeHostname(targetUrl)
    .replace(/[^a-z0-9.-]/gi, "")
    .slice(0, 120);
  const sessionKey = String(access.sessionHash || access.apiTokenId || access.ownerEmail || "").slice(0, 32);
  return checkQuotaSet(env, [
    {
      bucket: `large-crawl:session-day:${day.key}:${sessionKey}`,
      limit: 2,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "You have reached today's large crawl limit. Try again tomorrow."
    },
    {
      bucket: `large-crawl:target-day:${day.key}:${targetKey}`,
      limit: 1,
      windowStart: day.key,
      resetAt: day.resetAt,
      error:
        "That site already had a large crawl started today, from this account or another one that checks it. To protect the site, there is one a day. Try again tomorrow, or open its status below if it was yours."
    },
    ...(billing.crawlsPerMonth
      ? [
          {
            bucket: `large-crawl:owner-month:${month.key}:${String(access.ownerEmail || sessionKey).toLowerCase()}`,
            limit: billing.crawlsPerMonth,
            windowStart: month.key,
            resetAt: month.resetAt,
            error: `Your ${billing.planLabel} plan includes ${billing.crawlsPerMonth} large crawls a month, and they are used up. More arrive on the 1st.`
          }
        ]
      : [])
  ]);
}

/** @param {Date} now */
export function monthWindow(now) {
  const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { key: now.toISOString().slice(0, 7), resetAt };
}

/** @param {Env} env @param {{ ownerEmail?: string, accessMode?: string }} [access]
 * @returns {Promise<LargeCrawlBilling>} */
export async function largeCrawlBillingStatus(env, access = {}) {
  /** @type {LargeCrawlBilling} */
  const everyone = { ok: true, pagesPerCrawl: LARGE_RENDERED_CRAWL_TARGET_PAGES, crawlsPerMonth: 0, planLabel: "" };
  if (access.accessMode === "founder-override") return everyone;
  const flag = String(env.SEOFIXKIT_LARGE_CRAWL_ENABLED || "").toLowerCase();
  if (flag === "true") return everyone;
  const plan = flag === "false" ? null : await largeCrawlPlanForOwner(env, access.ownerEmail);
  if (plan)
    return {
      ok: true,
      pagesPerCrawl: plan.pagesPerCrawl,
      crawlsPerMonth: plan.crawlsPerMonth,
      planLabel: plan.label,
      plan: plan.id
    };
  return {
    ok: false,
    status: 402,
    code: "LARGE_CRAWL_PLAN_REQUIRED",
    error:
      flag === "false"
        ? "Large crawls are paused for maintenance. Try again later."
        : "Large crawls come with Pro (10,000 pages) and Agency (50,000 pages)."
  };
}

/** @param {Env} env @param {string | undefined} ownerEmail */
async function largeCrawlPlanForOwner(env, ownerEmail) {
  if (!ownerEmail) return null;
  try {
    return largeCrawlPlanFor(await offerEntitlementsForOwner(env, ownerEmail));
  } catch {
    return null;
  }
}
