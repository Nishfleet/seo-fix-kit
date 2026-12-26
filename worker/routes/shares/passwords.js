import { stringifySetCookie } from "cookie";
import { cookieValue } from "../../lib/http.js";
import {
  checkQuotaSet,
  constantTimeEqual,
  hmacSha256Hex,
  releaseQuotaSet,
  sha256Hex,
  requestNetworkHash
} from "../../lib/security.js";
import { hourWindow, randomHex } from "../../lib/text.js";
import { parseJsonBody } from "../../lib/validation.js";
import { ClientReportUnlockBody } from "./bodies.js";

export const REPORT_SHARE_PASSWORD_PBKDF2_ITERATIONS = 120_000;

/** @typedef {{ id?: unknown, password_hash?: unknown }} SharePasswordRow The parts of a report_share_links row passwords use */

/** @param {SharePasswordRow} share */
export const clientReportCookieName = (share) =>
  `sfk_report_${String(share.id || "")
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 36)}`;

/** @param {Env} env
 * @param {SharePasswordRow} share */
export async function clientReportCookieValue(env, share) {
  const secret = String(env.SEOFIXKIT_COOKIE_SECRET || "");
  if (!secret) throw new Error("Report cookie signing is not configured. Set the SEOFIXKIT_COOKIE_SECRET secret.");
  return hmacSha256Hex(secret, `${share.id}:${share.password_hash || ""}:client-report`);
}

/** @param {Request} request
 * @param {Env} env
 * @param {SharePasswordRow} share */
export const clientReportCookie = async (request, env, share) =>
  stringifySetCookie({
    name: clientReportCookieName(share),
    value: await clientReportCookieValue(env, share),
    path: "/r",
    httpOnly: true,
    sameSite: "strict",
    maxAge: 60 * 60 * 24 * 30,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request
 * @param {Env} env
 * @param {SharePasswordRow} share */
export async function clientReportUnlocked(request, env, share) {
  const value = cookieValue(request, clientReportCookieName(share));
  return Boolean(value) && constantTimeEqual(value, await clientReportCookieValue(env, share));
}

/** @param {Request} request */
export async function passwordFromRequest(request) {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) return parseJsonBody(request, ClientReportUnlockBody);
  let fields;
  if (contentType.includes("form")) {
    const form = await request.formData().catch(() => null);
    fields = form ? Object.fromEntries(form) : {};
  } else {
    fields = Object.fromEntries(new URLSearchParams(await request.text().catch(() => "")));
  }
  const result = ClientReportUnlockBody.safeParse(fields);
  if (result.success) return { data: result.data };
  return { error: { error: "password must be text.", field: "password" } };
}

const CLIENT_REPORT_UNLOCK_LIMITS = { network: 10, share: 50 };

const CLIENT_REPORT_UNLOCK_ERROR = "Too many wrong password attempts for this report link. Try again in an hour.";

/** @description Counts a password attempt against the link before it is checked. Only wrong passwords stay counted:
 * the caller releases the count when the password is right. The per-link cap only stops networks that have already
 * guessed wrong this hour, so strangers guessing cannot lock the client out.
 * @param {Request} request
 * @param {Env} env
 * @param {SharePasswordRow} [share]
 * @returns {Promise<{ ok: true, release: () => Promise<void> } | { ok: false, error: string, resetAt: string }>}
 */
export async function clientReportUnlockQuotaStatus(request, env, share = {}) {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  const shareKey = String(share.id || "")
    .replace(/[^a-f0-9-]/gi, "")
    .slice(0, 40);
  const quotaCheck = (/** @type {string} */ bucket, /** @type {number} */ limit) => ({
    bucket,
    limit,
    windowStart: hour.key,
    resetAt: hour.resetAt,
    error: CLIENT_REPORT_UNLOCK_ERROR
  });
  const networkCheck = quotaCheck(
    `client-report-unlock:ip:${hour.key}:${shareKey}:${ipHash}`,
    CLIENT_REPORT_UNLOCK_LIMITS.network
  );
  const shareBucket = `client-report-unlock:share:${hour.key}:${shareKey}`;
  const network = await checkQuotaSet(env, [networkCheck]);
  if (!network.ok) return network;
  const counted = await env.WAITLIST_DB.prepare(`SELECT count FROM audit_usage WHERE bucket = ? LIMIT 1`)
    .bind(networkCheck.bucket)
    .first();
  const guessedWrongBefore = Number(counted?.count || 0) > 1;
  const shareCheck = quotaCheck(
    shareBucket,
    guessedWrongBefore ? CLIENT_REPORT_UNLOCK_LIMITS.share : Number.MAX_SAFE_INTEGER
  );
  const shared = await checkQuotaSet(env, [shareCheck]);
  if (!shared.ok) {
    await releaseQuotaSet(env, [networkCheck]);
    return shared;
  }
  return { ok: true, release: () => releaseQuotaSet(env, [networkCheck, shareCheck]) };
}

/** @description Rehashes a share password still stored as unsalted SHA-256 with the PBKDF2 scheme new passwords use,
 * once the right password has been typed. Returns the share as it is now stored.
 * @template {SharePasswordRow} T
 * @param {Env} env
 * @param {T} share
 * @param {string} password
 */
export async function upgradeLegacySharePassword(env, share, password) {
  if (String(share.password_hash || "").startsWith("pbkdf2$")) return share;
  const passwordHash = await hashReportSharePassword(password);
  const saved = await env.WAITLIST_DB.prepare(
    `UPDATE report_share_links SET password_hash = ? WHERE id = ? AND password_hash = ?`
  )
    .bind(passwordHash, share.id, share.password_hash)
    .run();
  return Number(saved?.meta?.changes || 0) === 1 ? { ...share, password_hash: passwordHash } : share;
}

export async function hashReportSharePassword(password = "") {
  const salt = randomHex(16);
  const hash = await deriveReportSharePasswordHash(password, salt, REPORT_SHARE_PASSWORD_PBKDF2_ITERATIONS);
  return `pbkdf2$sha256$${REPORT_SHARE_PASSWORD_PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

export async function verifyReportSharePassword(password = "", storedHash = "") {
  const stored = String(storedHash || "");
  if (stored.startsWith("pbkdf2$")) {
    const [, algorithm, iterations, salt, expected] = stored.split("$");
    const iterationCount = Number(iterations || 0);
    if (algorithm !== "sha256" || !iterationCount || !salt || !expected) return false;
    const actual = await deriveReportSharePasswordHash(password, salt, iterationCount);
    return constantTimeEqual(actual, expected);
  }
  return constantTimeEqual(await sha256Hex(password), stored);
}

export async function deriveReportSharePasswordHash(
  password = "",
  saltHex = "",
  iterations = REPORT_SHARE_PASSWORD_PBKDF2_ITERATIONS
) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(password || "")), "PBKDF2", false, [
    "deriveBits"
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export function hexToBytes(hex = "") {
  const clean = String(hex || "").replace(/[^a-f0-9]/gi, "");
  const bytes = new Uint8Array(Math.floor(clean.length / 2));
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export const bytesToHex = (bytes = new Uint8Array()) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
