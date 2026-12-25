/** @description The hourly and daily audit limits per network, account and site, plus the daily limit on sites the owner has not connected. */
import { checkQuotaSet, quotaTargetKey, requestNetworkHash } from "../../lib/security.js";
import { dayWindow, hourWindow, normalizeEmail } from "../../lib/text.js";

/** @param {Request} request @param {Env} env @param {{ sessionHash: string, ownerEmail: string }} access @param {string} targetUrl
 * @param {{ lite?: boolean }} [options] */
export async function auditQuotaStatus(request, env, access, targetUrl, { lite = false } = {}) {
  const now = new Date();
  const hour = hourWindow(now);
  const day = dayWindow(now);
  const ipHash = await requestNetworkHash(request, env);
  const sessionKey = access.sessionHash.slice(0, 24);
  const targetKey = await quotaTargetKey(new URL(targetUrl).hostname);

  return checkQuotaSet(env, [
    {
      bucket: `audit:ip:${hour.key}:${ipHash}`,
      limit: 12,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "You have reached this hour's audit limit for your network. Try again in an hour."
    },
    {
      bucket: `audit:session-hour:${hour.key}:${sessionKey}`,
      limit: 8,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "You have reached this hour's audit limit for your account. Try again in an hour."
    },
    {
      bucket: `audit:session-day:${day.key}:${sessionKey}`,
      limit: 30,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "You have reached today's audit limit. Try again tomorrow."
    },
    {
      bucket: `audit:target:${hour.key}:${targetKey}`,
      limit: 4,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "That site has already been audited several times this hour. Try again in an hour."
    },
    ...(lite ? [liteAuditQuota(access)] : [])
  ]);
}

/** @param {{ ownerEmail: string }} access */
function liteAuditQuota(access) {
  const day = dayWindow(new Date());
  return {
    bucket: `audit:lite-day:${day.key}:${normalizeEmail(access.ownerEmail)}`,
    limit: 3,
    windowStart: day.key,
    resetAt: day.resetAt,
    error:
      "You have run 3 audits on sites you have not connected today. Connect Search Console or your CMS to run more, or try again tomorrow."
  };
}
