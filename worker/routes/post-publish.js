import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import {
  PublishError,
  deletePublishAccount,
  finishLinkedinConnect,
  linkedinConnectUrl,
  publishStatus,
  saveGistToken
} from "../lib/post-publish.js";

const failure = (/** @type {unknown} */ error) =>
  error instanceof PublishError
    ? jsonNoStore({ error: error.message, code: error.code, ...error.extra }, error.status)
    : jsonNoStore({ error: "That didn't work. Try again." }, 502);

const safeReturn = (/** @type {unknown} */ value) =>
  /^\/beta\/[A-Za-z0-9/_-]*$/.test(String(value || "")) ? String(value) : "/beta/reports";

/** @param {Request} request
 * @param {Env} env */
export async function postPublishAccounts(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const channel = url.pathname.split("/").filter(Boolean)[2] || "";
  try {
    if (request.method === "GET" && !channel) {
      return jsonNoStore({ ok: true, accounts: await publishStatus(env, access.ownerEmail) });
    }
    if (request.method === "PUT" && channel === "github_gist") {
      const body = await request.json().catch(() => ({}));
      const saved = await saveGistToken(env, access.ownerEmail, body?.token);
      return jsonNoStore({ ok: true, ...saved, accounts: await publishStatus(env, access.ownerEmail) });
    }
    if (request.method === "DELETE" && ["github_gist", "linkedin"].includes(channel)) {
      await deletePublishAccount(env, access.ownerEmail, channel);
      return jsonNoStore({ ok: true, accounts: await publishStatus(env, access.ownerEmail) });
    }
    if (request.method === "POST" && channel === "linkedin" && url.pathname.endsWith("/connect")) {
      const body = await request.json().catch(() => ({}));
      const connectUrl = await linkedinConnectUrl(env, access.ownerEmail, url.origin, safeReturn(body?.returnTo));
      return jsonNoStore({ ok: true, url: connectUrl });
    }
  } catch (error) {
    return failure(error);
  }
  return jsonNoStore({ error: "Not found." }, 404);
}

/** @param {Request} request
 * @param {Env} env */
export async function finishLinkedinPublishConnect(request, env) {
  const url = new URL(request.url);
  const back = (/** @type {string} */ returnTo, /** @type {string} */ outcome) =>
    new Response(null, {
      status: 303,
      headers: secureHeaders({
        location: `${url.origin}${safeReturn(returnTo)}?linkedin=${outcome}`,
        "cache-control": "no-store",
        "referrer-policy": "no-referrer"
      })
    });
  if (url.searchParams.get("error")) return back("", "cancelled");
  try {
    const { returnTo } = await finishLinkedinConnect(env, {
      code: url.searchParams.get("code") || "",
      state: url.searchParams.get("state") || "",
      origin: url.origin
    });
    return back(returnTo, "connected");
  } catch {
    return back("", "failed");
  }
}
