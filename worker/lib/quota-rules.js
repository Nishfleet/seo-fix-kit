import { dayWindow, hourWindow } from "./text.js";

export function quotaRules(prefix, rules, now = new Date()) {
  const windows = { hour: hourWindow(now), day: dayWindow(now) };
  return rules.map(({ name, per, key = [], ...rest }) => {
    const window = windows[per];
    return {
      bucket: [prefix, name, window.key, ...[key].flat()].join(":"),
      windowStart: window.key,
      resetAt: window.resetAt,
      ...rest
    };
  });
}

export function envLimit(env, name, fallback) {
  const text = String(env?.[name] ?? "").trim();
  const value = Number(text);
  return text && Number.isInteger(value) && value > 0 ? value : fallback;
}
