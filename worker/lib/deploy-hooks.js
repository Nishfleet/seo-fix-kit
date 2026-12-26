import { DEPLOY_PROVIDERS, deployDelta } from "../../shared/deploy-hooks.js";
import { constantTimeEqual, sha256Hex } from "./security.js";

const encoder = new TextEncoder();

/** @param {ArrayBuffer} bytes */
const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** @param {string} text */
function base64UrlBytes(text) {
  const normalized = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** @param {string} secret @param {string} hash @param {"sign" | "verify"} usage */
const hmacKey = (secret, hash, usage) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash }, false, [usage]);

/** @param {string} rawBody @param {string | null} header @param {string} secret */
export async function verifyVercelSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret, "SHA-1", "sign"), encoder.encode(rawBody));
  return constantTimeEqual(hex(signature), String(header).trim().toLowerCase());
}

/** @param {string} rawBody @param {string | null} header @param {string} secret */
export async function verifyNetlifySignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const [head, claims, signature] = String(header).trim().split(".");
  if (!head || !claims || !signature) return false;
  try {
    if (JSON.parse(new TextDecoder().decode(base64UrlBytes(head))).alg !== "HS256") return false;
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret, "SHA-256", "verify"),
      base64UrlBytes(signature),
      encoder.encode(`${head}.${claims}`)
    );
    if (!valid) return false;
    const body = JSON.parse(new TextDecoder().decode(base64UrlBytes(claims)));
    return body.iss === "netlify" && constantTimeEqual(body.sha256, await sha256Hex(rawBody));
  } catch {
    return false;
  }
}

/** @param {Env} env @param {string | null | undefined} jobId @param {{ id?: string | null, score?: number | null, reportDelta?: import("../../shared/deploy-hooks.js").ReportDelta | null } | null | undefined} saved */
export async function deployAuditFinished(env, jobId, saved) {
  if (!jobId) return null;
  /** @type {{ schedule_id: string, last_deploy_provider: string | null, last_deploy_url: string | null } | null} */
  const hook = await env.WAITLIST_DB.prepare(
    `SELECT schedule_id, last_deploy_provider, last_deploy_url FROM deploy_hooks WHERE last_job_id = ? LIMIT 1`
  )
    .bind(jobId)
    .first();
  if (!hook) return null;
  const delta = deployDelta(saved?.reportDelta, saved?.score ?? null);
  await env.WAITLIST_DB.prepare(
    `UPDATE deploy_hooks SET last_report_id = ?, last_delta_json = ?, updated_at = ? WHERE schedule_id = ?`
  )
    .bind(saved?.id || null, JSON.stringify(delta), new Date().toISOString(), hook.schedule_id)
    .run();
  return {
    provider: hook.last_deploy_provider || "",
    label:
      /** @type {Readonly<Record<string, string | undefined>>} */ (DEPLOY_PROVIDERS)[hook.last_deploy_provider || ""] ||
      "your",
    url: hook.last_deploy_url || "",
    delta
  };
}
