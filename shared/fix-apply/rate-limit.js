const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const RATE_LIMIT_TRIES = 3;
export const MAX_RATE_WAIT_MS = 30_000;
export const RESTORE_WAIT_MS = 60_000;

const PACING = [
  { host: /(^|\.)storyblok\.com$/, minGapMs: 350 },
  { host: /(^|\.)webflow\.com$/, perMinute: 60 }
];

export function retryAfterMs(response, now = Date.now()) {
  const header = (name) => response?.headers?.get?.(name);
  const resetMs = Number(header("x-rate-limit-time-reset-ms"));
  if (resetMs > 0) return resetMs;
  const retryAfter = header("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return seconds * 1000;
    const at = Date.parse(retryAfter);
    if (!Number.isNaN(at)) return at - now;
  }
  const reset = Number(header("x-ratelimit-reset"));
  if (reset > 0) return reset > 1e9 ? reset * 1000 - now : reset * 1000;
  const contentfulReset = Number(header("x-contentful-ratelimit-reset"));
  if (contentfulReset > 0) return contentfulReset * 1000;
  const hubspotWindow = Number(header("x-hubspot-ratelimit-interval-milliseconds"));
  if (hubspotWindow > 0) return hubspotWindow;
  return 0;
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

export function isRateLimited(error) {
  return error?.status === 429;
}

export function rateLimitedRequest(
  request,
  { sleep = sleepFor, now = () => Date.now(), tries = RATE_LIMIT_TRIES, limits = {} } = {}
) {
  const lastCall = new Map();
  const budget = new Map();
  const gapFor = (host) => {
    const rule = PACING.find((item) => item.host.test(host));
    const seen = budget.get(host);
    const perMinute = seen?.limit || rule?.perMinute;
    if (seen && perMinute && seen.remaining <= Math.max(2, perMinute / 10)) return Math.ceil(60_000 / perMinute);
    return rule?.minGapMs || 0;
  };
  return async (url, init = {}) => {
    const host = hostOf(url);
    if (!host) return request(url, init);
    for (let attempt = 0; ; attempt += 1) {
      const gap = gapFor(host);
      const since = now() - (lastCall.get(host) || 0);
      if (gap && since < gap) await sleep(gap - since);
      lastCall.set(host, now());
      const response = await request(url, init);
      const remaining = Number(response?.headers?.get?.("x-ratelimit-remaining"));
      const limit = Number(response?.headers?.get?.("x-ratelimit-limit"));
      if (Number.isFinite(remaining) && response?.headers?.get?.("x-ratelimit-remaining") !== null)
        budget.set(host, { remaining, limit: limit > 0 ? limit : budget.get(host)?.limit });
      if (response?.status !== 429) return response;
      const told = retryAfterMs(response, now());
      limits.waitMs = told;
      const wait = told || 1000 * 2 ** attempt;
      if (attempt + 1 >= tries) return response;
      await sleep(Math.min(MAX_RATE_WAIT_MS, Math.max(250, wait)));
    }
  };
}
