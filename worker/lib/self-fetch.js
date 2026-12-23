import { safeFetch } from "../../shared/url-safety.js";
let selfHandler = null;

export function registerSelfFetch(handler) {
  selfHandler = handler;
}

function appHost(env) {
  try {
    return new URL(String(env?.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")).hostname;
  } catch {
    return "seofixkit.com";
  }
}

export function selfHosts(env) {
  const host = appHost(env);
  const bare = host.replace(/^www\./, "");
  return new Set([bare, `www.${bare}`]);
}

export function selfAwareFetch(env, base = safeFetch) {
  const hosts = selfHosts(env);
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
