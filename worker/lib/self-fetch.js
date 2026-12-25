import { safeFetch } from "../../shared/url-safety.js";
/** @typedef {(request: Request, env: any, ctx: any) => Promise<Response> | Response} SelfHandler */
/** @type {SelfHandler | null} */
let selfHandler = null;

/** @param {SelfHandler} handler */
export function registerSelfFetch(handler) {
  selfHandler = handler;
}

/** @description The Worker's own fetch handler as registered by worker/index.js, or null before it loads. The cron's
 * in-process synthetic probes call it directly, so a probe of a Worker route never leaves the isolate.
 * @returns {SelfHandler | null}
 */
export function selfFetchHandler() {
  return selfHandler;
}

/** @param {{ SEOFIXKIT_APP_ORIGIN?: string } | null | undefined} env */
function appHost(env) {
  try {
    return new URL(String(env?.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")).hostname;
  } catch {
    return "seofixkit.com";
  }
}

/** @param {{ SEOFIXKIT_APP_ORIGIN?: string } | null | undefined} env */
export function selfHosts(env) {
  const host = appHost(env);
  const bare = host.replace(/^www\./, "");
  return new Set([bare, `www.${bare}`]);
}

/** @param {any} env @param {typeof safeFetch} [base] */
export function selfAwareFetch(env, base = safeFetch) {
  const hosts = selfHosts(env);
  /** @param {RequestInfo | URL} input @param {RequestInit} [init] */
  return (input, init) => {
    const request = new Request(input, init);
    if (!selfHandler || !hosts.has(new URL(request.url).hostname)) return base(input, init);
    return Promise.resolve(selfHandler(request, env, { waitUntil() {}, passThroughOnException() {} })).then(
      (response) => {
        if (response.headers.has("server")) return response;
        const headers = new Headers(response.headers);
        headers.set("server", "cloudflare");
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
    );
  };
}

/** @param {any} env
 * @param {string} url
 */
export function selfRequest(env, url) {
  if (!selfHandler) return null;
  return selfHandler(new Request(url), env, { waitUntil() {}, passThroughOnException() {} });
}
