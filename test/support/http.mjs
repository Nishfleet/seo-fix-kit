export function betaRequest(path, token, body, method = body === undefined ? "GET" : "POST") {
  const headers = { "x-beta-session": token };
  if (body === undefined) return new Request(`https://seofixkit.test${path}`, { method, headers });
  headers["content-type"] = "application/json";
  return new Request(`https://seofixkit.test${path}`, { method, headers, body: JSON.stringify(body) });
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function stubDodoCheckout(payload, status = 200) {
  const dodoRequests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/checkouts/preview")) return new Response("{}", { status: 404 });
    dodoRequests.push({ url: String(url), body: JSON.parse(options.body || "{}") });
    return jsonResponse(payload, status);
  };
  return { dodoRequests, originalFetch };
}
