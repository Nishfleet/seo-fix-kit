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

// eslint-disable-next-line no-restricted-properties -- transport only: the audit engine still sends every customer URL through fetchPublicUrl
export function selfAwareFetch(env, base = (input, init) => globalThis.fetch(input, init)) {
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
