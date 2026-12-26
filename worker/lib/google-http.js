import { safeFetch } from "../../shared/url-safety.js";
import { cleanText } from "./text.js";

const REQUEST_TIMEOUT_MS = 15_000;

export class GoogleApiError extends Error {
  /** @param {string} message @param {{ status?: number, code?: string, cause?: unknown }} [options] */
  constructor(message, { status = 0, code = "", cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "GoogleApiError";
    this.status = status;
    this.code = code;
  }
}

const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [300, 900];
const MAX_RETRY_AFTER_MS = 3_000;
const MAX_CONCURRENT_REQUESTS = 6;
const READ_ONLY_POST =
  /^https:\/\/(?:oauth2\.googleapis\.com\/token|analyticsdata\.googleapis\.com\/v1beta\/properties\/\d+:run(?:Report|RealtimeReport)|searchconsole\.googleapis\.com\/(?:webmasters\/v3\/sites\/[^/]+\/searchAnalytics\/query|v1\/urlInspection\/index:inspect))$/;

let activeRequests = 0;
/** @type {((value?: unknown) => void)[]} */
const waitingRequests = [];

/** @template T @param {() => Promise<T>} run @returns {Promise<T>} */
async function withRequestSlot(run) {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) await new Promise((resolve) => waitingRequests.push(resolve));
  activeRequests += 1;
  try {
    return await run();
  } finally {
    activeRequests -= 1;
    waitingRequests.shift()?.();
  }
}

/** @param {Response} response @param {number} [now] */
export function retryAfterMs(response, now = Date.now()) {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/** @param {unknown} url @param {string} [method] */
export function canRetryGoogleRequest(url, method = "GET") {
  return method === "GET" || READ_ONLY_POST.test(String(url));
}

/** @param {number} ms */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {string} url @param {RequestInit} [init] @returns {Promise<Response>} */
export async function googleFetch(url, init = {}) {
  const retries = canRetryGoogleRequest(url, init.method || "GET") ? RETRY_DELAYS_MS.length : 0;
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await withRequestSlot(() =>
        safeFetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      );
    } catch (error) {
      if (attempt < retries && /** @type {{ name?: unknown } | null} */ (error)?.name !== "TimeoutError") {
        await pause(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw new GoogleApiError("Google did not answer in time. Try again.", { code: "network", cause: error });
    }
    if (attempt >= retries || !RETRY_STATUSES.has(response.status)) return response;
    const asked = retryAfterMs(response);
    if (asked !== null && asked > MAX_RETRY_AFTER_MS) return response;
    response.body?.cancel().catch(() => {});
    await pause(Math.max(asked ?? 0, RETRY_DELAYS_MS[attempt] + Math.floor(Math.random() * 100)));
  }
}

/** @param {Response} response */
export async function googleError(response) {
  const payload = await response.json().catch(() => ({}));
  const code = String(payload?.error?.status || payload?.error || "");
  const message = cleanText(payload?.error?.message || payload?.error_description || "", 240);
  return new GoogleApiError(message || `Google answered ${response.status}.`, { status: response.status, code });
}

/** @param {string | undefined} accessToken @param {string} url @param {unknown} [body] @returns {Promise<any>} Google's JSON answer (vendor JSON) */
export async function googleApi(accessToken, url, body) {
  const response = await googleFetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (!response.ok) throw await googleError(response);
  return response.json();
}
