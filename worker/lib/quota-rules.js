import { dayWindow, hourWindow } from "./text.js";

/** @typedef {{ name: string, per: string, key?: string | string[], error?: string | ((when: string) => string), [field: string]: unknown }} QuotaRuleInput */

export function tryAgainIn(/** @type {string | number | Date} */ resetAt, now = new Date()) {
  const minutes = Math.max(1, Math.ceil((new Date(resetAt).getTime() - now.getTime()) / 60_000));
  if (minutes === 1) return "in a minute";
  if (minutes < 10) return `in ${minutes} minutes`;
  if (minutes < 55) return `in about ${Math.round(minutes / 5) * 5} minutes`;
  if (minutes < 90) return "in about an hour";
  return `in about ${Math.round(minutes / 60)} hours`;
}

/** @template {QuotaRuleInput} R
 * @param {string} prefix @param {R[]} rules
 * @returns {Array<Omit<R, "name" | "per" | "key" | "error"> & { bucket: string, windowStart: string, resetAt: Date, error: string }>} */
export function quotaRules(prefix, rules, now = new Date()) {
  const windows = { hour: hourWindow(now), day: dayWindow(now) };
  return rules.map(({ name, per, key = [], error, ...rest }) => {
    const window = windows[/** @type {keyof typeof windows} */ (per)];
    return {
      bucket: [prefix, name, window.key, ...[key].flat()].join(":"),
      windowStart: window.key,
      resetAt: window.resetAt,
      error: /** @type {string} every caller words its rules */ (
        typeof error === "function" ? error(tryAgainIn(window.resetAt, now)) : error
      ),
      ...rest
    };
  });
}

export function envLimit(/** @type {Env} */ env, /** @type {string} */ name, /** @type {number} */ fallback) {
  const text = String(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (env))?.[name] ?? "").trim();
  const value = Number(text);
  return text && Number.isInteger(value) && value > 0 ? value : fallback;
}
