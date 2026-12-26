import { envLimit } from "./quota-rules.js";
import { alertFreeChecksPausedOnce, browserSpentTodayUsd, freeCheckBrowserCeiling } from "./spend-budget.js";

export const FREE_CHECK_CAPS = { hourly: 200, daily: 1500 };
export const BROWSERS_KEPT_FOR_PAID = 2;

/** @param {Env} env */
export function freeCheckCaps(env) {
  return {
    hourly: envLimit(env, "PUBLIC_CHECK_HOURLY_CAP", FREE_CHECK_CAPS.hourly),
    daily: envLimit(env, "PUBLIC_CHECK_DAILY_CAP", FREE_CHECK_CAPS.daily)
  };
}

/** @param {Env} env */
async function browserLimits(env) {
  if (!env?.BROWSER) return null;
  return (await import("@cloudflare/puppeteer")).default.limits(env.BROWSER);
}

/** @param {{ maxConcurrentSessions?: unknown, activeSessions?: unknown, allowedBrowserAcquisitions?: unknown } | null | undefined} limits */
export function browsersLeftForFree(limits) {
  const max = Number(limits?.maxConcurrentSessions);
  if (!Number.isFinite(max)) return Infinity;
  const open = max - (Array.isArray(limits?.activeSessions) ? limits.activeSessions.length : 0);
  const launches = Number(limits?.allowedBrowserAcquisitions);
  return Math.min(open, Number.isFinite(launches) ? launches : Infinity) - BROWSERS_KEPT_FOR_PAID;
}

/** @param {Env} env */
export async function freeCheckCapacity(env, { limits = browserLimits, now = Date.now() } = {}) {
  const spent = await browserSpentTodayUsd(env, now);
  const ceiling = freeCheckBrowserCeiling(env);
  if (spent >= ceiling) {
    await alertFreeChecksPausedOnce(env, "spend", { spent: `$${spent.toFixed(2)}`, limit: `$${ceiling}` }, now);
    return { ok: false, reason: "spend" };
  }
  const seen = await Promise.resolve()
    .then(() => limits(env))
    .catch(() => null);
  if (browsersLeftForFree(seen) <= 0) return { ok: false, reason: "busy" };
  return { ok: true };
}
