import { AI_PROVIDER_HOSTS } from "../../shared/ai-pricing.js";

export const AI_PAUSED_MESSAGE =
  "AI features are paused until midnight UTC because today's AI budget is used up. Everything else works as usual.";

export class AiBudgetError extends Error {
  constructor(message = AI_PAUSED_MESSAGE, reason = "ceiling") {
    super(message);
    this.name = "AiBudgetError";
    this.code = "AI_BUDGET_PAUSED";
    this.reason = reason;
    this.status = 503;
  }
}

export const isAiBudgetError = (error) => error?.name === "AiBudgetError" || error?.code === "AI_BUDGET_PAUSED";

export const AI_METERED = Symbol.for("seofixkit.aiMetered");
export const AI_SPEND_RESERVED = Symbol.for("seofixkit.aiSpendReserved");

export function requestUrl(input) {
  try {
    return new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  } catch {
    return null;
  }
}

export const aiProviderOf = (input) => {
  const url = requestUrl(input);
  return url ? AI_PROVIDER_HOSTS[url.hostname] || "" : "";
};

export function installAiFetchGuard(target = globalThis) {
  const original = target.fetch;
  if (typeof original !== "function" || original[AI_METERED]) return;
  const guarded = function (input, init) {
    if (aiProviderOf(input) && !init?.[AI_SPEND_RESERVED]) {
      return Promise.reject(new AiBudgetError("AI provider calls must go through the spend meter.", "unmetered"));
    }
    return original.call(this, input, init);
  };
  guarded[AI_METERED] = true;
  target.fetch = guarded;
}

export function aiPausedResponse() {
  return new Response(JSON.stringify({ error: AI_PAUSED_MESSAGE, code: "AI_BUDGET_PAUSED" }), {
    status: 503,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "retry-after": "3600" }
  });
}
