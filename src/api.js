/** @typedef {{ status?: number, payload?: Record<string, any>, fallback?: string }} ApiErrorDetails */

/** @typedef {{
 *   method?: string,
 *   body?: unknown,
 *   headers?: Record<string, string>,
 *   signal?: AbortSignal,
 *   credentials?: RequestCredentials,
 *   keepalive?: boolean,
 *   init?: RequestInit,
 *   fallbackError?: string,
 *   errorKeys?: string[],
 *   requireOkFlag?: boolean
 * }} ApiRequestOptions */

export class ApiError extends Error {
  /** @param {string} message
   * @param {ApiErrorDetails} [details]
   */
  constructor(message, { status = 0, payload = {}, fallback = "" } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
    this.fallback = fallback;
  }
}

/** @param {ApiRequestOptions} options */
function buildInit({ method, body, headers, signal, credentials = "same-origin", keepalive }) {
  const hasBody = body !== undefined;
  const init = {
    method: method || (hasBody ? "POST" : "GET"),
    credentials,
    headers: {
      ...(hasBody ? { "content-type": "application/json" } : { accept: "application/json" }),
      ...(headers || {})
    }
  };
  if (hasBody) init.body = JSON.stringify(body);
  if (signal) init.signal = signal;
  if (keepalive) init.keepalive = true;
  return init;
}

export const SIGNED_OUT_EVENT = "seofixkit:signed-out";
const SIGNED_OUT_CODES = new Set(["SIGNED_OUT", "SSO_REQUIRED"]);

const OFFLINE_MESSAGE = "We couldn’t reach SEO Fix Kit. Check your connection and try again.";

/** @param {string} path
 * @param {ApiRequestOptions} [options]
 */
export async function apiRequest(path, options = {}) {
  const init = options.init
    ? { ...options.init, ...(options.signal ? { signal: options.signal } : {}) }
    : buildInit(options);
  let response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (isAbortError(error)) throw error;
    const offline = { ok: false, status: 0 };
    return { response: offline, payload: { error: OFFLINE_MESSAGE }, ok: false, status: 0 };
  }
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401 && SIGNED_OUT_CODES.has(payload?.code) && typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT));
  return { response, payload, ok: response.ok, status: response.status };
}

/** @param {string} path
 * @param {ApiRequestOptions} [options]
 */
export async function apiFetch(path, options = {}) {
  const { fallbackError = "Request failed.", errorKeys = ["error"], requireOkFlag = true } = options;
  const { response, payload } = await apiRequest(path, options);
  if (!response.ok || (requireOkFlag && payload.ok !== true)) {
    throw new ApiError(apiErrorMessage(payload, fallbackError, errorKeys), {
      status: response.status,
      payload,
      fallback: options.fallbackError || ""
    });
  }
  return payload;
}

export function apiErrorMessage(payload, fallbackError, errorKeys = ["error"]) {
  for (const key of errorKeys) {
    if (payload && payload[key]) return payload[key];
  }
  return fallbackError;
}

export function isAbortError(error) {
  return Boolean(error) && error.name === "AbortError";
}

/** @param {string} path
 * @param {string} [fallbackName]
 */
export async function downloadFile(path, fallbackName) {
  const response = await fetch(path, { credentials: "same-origin" });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(
      apiErrorMessage(
        payload,
        response.status === 401 ? "Your session expired. Sign in again." : "The download didn’t start. Try again."
      ),
      { status: response.status, payload }
    );
  }
  const disposition = response.headers.get("content-disposition") || "";
  const named = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];
  const name = named ? decodeURIComponent(named) : fallbackName || path.split("?")[0].split("/").pop() || "download";
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
