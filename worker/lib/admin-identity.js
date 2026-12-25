import { isFounderEmail } from "./founder-access.js";
import { sha256Hex } from "./security.js";
import { safeFetch } from "../../shared/url-safety.js";

// upstream: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
const ACCESS_JWT_HEADER = "cf-access-jwt-assertion";
const CERTS_TTL_MS = 10 * 60_000;
const VERIFIED_SIGN_INS = new Set(["passkey", "email-link", "google", "microsoft", "sso"]);

/** @type {Map<string, { keys: any[], fetchedAt: number }>} */
const certsCache = new Map();

/** @param {any} env worker env
 * @returns {boolean} */
export const adminIdentityRequired = (env) => String(env?.ADMIN_REQUIRE_VERIFIED_IDENTITY || "") === "1";

/** @param {string} value
 * @returns {Uint8Array} */
function base64UrlBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** @param {string} value */
const base64UrlJson = (value) => JSON.parse(new TextDecoder().decode(base64UrlBytes(value)));

/** @param {string} teamDomain
 * @param {boolean} refresh */
async function accessCerts(teamDomain, refresh) {
  const cached = certsCache.get(teamDomain);
  if (!refresh && cached && Date.now() - cached.fetchedAt < CERTS_TTL_MS) return cached.keys;
  const response = await safeFetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) return cached?.keys || [];
  const payload = /** @type {any} */ (await response.json());
  const keys = Array.isArray(payload?.keys) ? payload.keys : [];
  certsCache.set(teamDomain, { keys, fetchedAt: Date.now() });
  return keys;
}

/** @param {Request} request
 * @param {any} env worker env
 * @returns {Promise<string>} */
export async function accessJwtEmail(request, env) {
  const teamDomain = String(env?.CF_ACCESS_TEAM_DOMAIN || "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  const audience = String(env?.CF_ACCESS_AUD || "").trim();
  const jwt = String(request.headers.get(ACCESS_JWT_HEADER) || "").trim();
  if (!teamDomain || !audience || !jwt) return "";
  const parts = jwt.split(".");
  if (parts.length !== 3) return "";
  try {
    const header = base64UrlJson(parts[0]);
    const payload = base64UrlJson(parts[1]);
    if (header?.alg !== "RS256" || !header?.kid) return "";
    let jwk = (await accessCerts(teamDomain, false)).find((/** @type {any} */ key) => key?.kid === header.kid);
    if (!jwk) jwk = (await accessCerts(teamDomain, true)).find((/** @type {any} */ key) => key?.kid === header.kid);
    if (!jwk) return "";
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
      "verify"
    ]);
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64UrlBytes(parts[2]), signed);
    if (!valid) return "";
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(payload?.aud) ? payload.aud : [payload?.aud];
    if (!audiences.includes(audience)) return "";
    if (payload?.iss !== `https://${teamDomain}`) return "";
    if (!Number.isFinite(payload?.exp) || payload.exp <= now) return "";
    if (Number.isFinite(payload?.nbf) && payload.nbf > now + 60) return "";
    return String(payload?.email || "")
      .trim()
      .toLowerCase();
  } catch {
    return "";
  }
}

/** @param {any} env worker env
 * @param {string} sessionToken the caller's own sign-in session token
 * @returns {Promise<string>} */
async function founderSessionEmail(env, sessionToken) {
  if (!sessionToken) return "";
  const row = /** @type {any} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT owner_email, sign_in_method, expires_at, revoked_at FROM beta_sessions WHERE token_hash = ? LIMIT 1`
    )
      .bind(await sha256Hex(sessionToken))
      .first()
  );
  if (!row?.owner_email || row.revoked_at || String(row.expires_at) <= new Date().toISOString()) return "";
  if (!VERIFIED_SIGN_INS.has(String(row.sign_in_method))) return "";
  return String(row.owner_email).trim().toLowerCase();
}

/** @param {Request} request
 * @param {any} env worker env
 * @param {string} sessionToken the caller's own sign-in session token
 * @returns {Promise<{ email: string, verifiedBy: "access" | "account-sign-in" } | null>} */
export async function verifiedAdminIdentity(request, env, sessionToken) {
  const accessEmail = await accessJwtEmail(request, env);
  if (accessEmail && (await isFounderEmail(env, accessEmail))) return { email: accessEmail, verifiedBy: "access" };
  const sessionEmail = await founderSessionEmail(env, sessionToken);
  if (sessionEmail && (await isFounderEmail(env, sessionEmail)))
    return { email: sessionEmail, verifiedBy: "account-sign-in" };
  return null;
}
