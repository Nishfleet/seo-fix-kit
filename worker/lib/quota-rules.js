import { dayWindow, hourWindow } from "./text.js";

export function tryAgainIn(resetAt, now = new Date()) {
  const minutes = Math.max(1, Math.ceil((new Date(resetAt).getTime() - now.getTime()) / 60_000));
  if (minutes === 1) return "in a minute";
  if (minutes < 10) return `in ${minutes} minutes`;
  if (minutes < 55) return `in about ${Math.round(minutes / 5) * 5} minutes`;
  if (minutes < 90) return "in about an hour";
  return `in about ${Math.round(minutes / 60)} hours`;
}

export function quotaRules(prefix, rules, now = new Date()) {
  const windows = { hour: hourWindow(now), day: dayWindow(now) };
  return rules.map(({ name, per, key = [], error, ...rest }) => {
    const window = windows[per];
    return {
      bucket: [prefix, name, window.key, ...[key].flat()].join(":"),
      windowStart: window.key,
      resetAt: window.resetAt,
      error: typeof error === "function" ? error(tryAgainIn(window.resetAt, now)) : error,
      ...rest
    };
  });
}

export function envLimit(env, name, fallback) {
  const text = String(env?.[name] ?? "").trim();
  const value = Number(text);
  return text && Number.isInteger(value) && value > 0 ? value : fallback;
}
