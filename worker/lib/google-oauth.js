import { base64UrlDecode } from "./google-config.js";
import { cleanText } from "./text.js";
import { googleError, googleFetch } from "./google-http.js";

/** @typedef {keyof typeof GOOGLE_SCOPES} GoogleScopeKey */
/** @typedef {{ redirectUri: string, state: string, challenge: string, loginHint?: string, extras?: string[] }} AuthorizationOptions */

export const GOOGLE_SCOPES = {
  searchConsole: "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
  business: "https://www.googleapis.com/auth/business.manage",
  merchant: "https://www.googleapis.com/auth/content",
  ads: "https://www.googleapis.com/auth/adwords",
  indexing: "https://www.googleapis.com/auth/indexing",
  youtube: "https://www.googleapis.com/auth/youtube.readonly",
  youtubeAnalytics: "https://www.googleapis.com/auth/yt-analytics.readonly",
  sitemaps: "https://www.googleapis.com/auth/webmasters",
  docs: "https://www.googleapis.com/auth/drive.file"
};
/** @type {string[]} */
export const OPTIONAL_GOOGLE_SCOPES = [
  "business",
  "merchant",
  "ads",
  "indexing",
  "youtube",
  "youtubeAnalytics",
  "sitemaps",
  "docs"
];
/** @param {{ GOOGLE_SITEMAP_SCOPE_READY?: string } | undefined} env */
export const sitemapScopeReady = (env) => String(env?.GOOGLE_SITEMAP_SCOPE_READY || "").toLowerCase() === "true";
export const GOOGLE_CALLBACK_PATH = "/api/google/callback";
export const GOOGLE_STATE_COOKIE = "sfk_google_oauth";
export const GOOGLE_STATE_TTL_SECONDS = 600;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** @param {Env} env @param {AuthorizationOptions} options */
export function authorizationUrl(env, { redirectUri, state, challenge, loginHint = "", extras = [] }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: String(env.GOOGLE_OAUTH_CLIENT_ID || ""),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [
      "openid",
      "email",
      GOOGLE_SCOPES.searchConsole,
      GOOGLE_SCOPES.analytics,
      ...extras
        .filter((key) => OPTIONAL_GOOGLE_SCOPES.includes(key))
        .map(
          (key) =>
            GOOGLE_SCOPES[/** @type {GoogleScopeKey} OPTIONAL_GOOGLE_SCOPES lists only GOOGLE_SCOPES keys */ (key)]
        )
    ].join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(loginHint ? { login_hint: loginHint } : {})
  }).toString();
  return url.toString();
}

/** @param {Env} env @param {Record<string, string>} params @returns {Promise<any>} Google's token response (vendor JSON) */
export async function tokenRequest(env, params) {
  const response = await googleFetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: String(env.GOOGLE_OAUTH_CLIENT_ID || ""),
      client_secret: String(env.GOOGLE_OAUTH_CLIENT_SECRET || ""),
      ...params
    }).toString()
  });
  if (!response.ok) throw await googleError(response);
  return response.json();
}

/** @param {unknown} idToken */
function idTokenEmail(idToken) {
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(String(idToken || "").split(".")[1] || "")));
    return payload?.email_verified === false ? "" : cleanText(payload?.email || "", 200);
  } catch {
    return "";
  }
}

/** @param {Env} env @param {{ code: string, verifier: string, redirectUri: string }} grant */
export async function exchangeCode(env, { code, verifier, redirectUri }) {
  const payload = await tokenRequest(env, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri
  });
  return {
    accessToken: String(payload.access_token || ""),
    refreshToken: String(payload.refresh_token || ""),
    scope: String(payload.scope || ""),
    googleEmail: idTokenEmail(payload.id_token)
  };
}

/** @param {unknown} scope @returns {Record<string, boolean>} */
export function grantedScopes(scope) {
  const granted = new Set(String(scope || "").split(/\s+/));
  return Object.fromEntries(Object.entries(GOOGLE_SCOPES).map(([key, scope]) => [key, granted.has(scope)]));
}
