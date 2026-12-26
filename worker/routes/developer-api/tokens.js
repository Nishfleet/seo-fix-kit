/** @description API keys: the expiry choices and scopes, creating, capping and revoking keys, the key response shape and the key secret format. */
import { CMS_READ_SCOPE, CMS_WRITE_SCOPE } from "../../../shared/cms-scopes.js";
import { betaAccessResponse, betaAccessStatus, revokeOwnedRoute, READ_ONLY_SCOPE } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { sha256Hex } from "../../lib/security.js";
import { API_KEY_MONTHLY_LIMIT_MAX, apiKeyMonthlyLimit, apiKeyUsage } from "../../lib/api-key-caps.js";
import { isSafeUuid, parseJson, randomHex } from "../../lib/text.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";

/** @typedef {{ id?: string, monthly_limit?: number | null, label?: string, token_prefix?: string, scopes_json?: string, status?: string, created_at?: string, updated_at?: string, last_used_at?: string | null, refresh_expires_at?: string | null, expires_at?: string | null, revoked_at?: string | null }} ApiTokenView The api_tokens columns a key response shows */

export const API_KEY_EXPIRY_DAYS = [30, 90, 365];

const DeveloperApiTokenBody = body({
  label: text(80),
  access: z.enum(["read_write", "read_only"]).nullish(),
  cms_write: z.boolean().nullish(),
  expires_in_days: z
    .number()
    .int()
    .refine((days) => API_KEY_EXPIRY_DAYS.includes(days))
    .nullish()
});

const DeveloperApiTokenCapBody = body({
  monthly_limit: z.number().int().min(0).max(API_KEY_MONTHLY_LIMIT_MAX).nullable()
});

const API_TOKEN_SCOPES = [
  "audits:read",
  "audits:write",
  CMS_READ_SCOPE,
  "large_crawls:read",
  "large_crawls:write",
  "projects:read",
  "projects:write",
  "search_console:read"
];

const READ_ONLY_TOKEN_SCOPES = [...API_TOKEN_SCOPES.filter((scope) => scope.endsWith(":read")), READ_ONLY_SCOPE];

/** @param {Env} env @param {string} ownerEmail @param {string} label @param {string[]} [extraScopes]
 * @param {{ only?: boolean, expiresInDays?: number | null, expiresInSeconds?: number | null, viaSso?: boolean }} [options] only keeps just extraScopes */
export async function insertApiToken(
  env,
  ownerEmail,
  label,
  extraScopes = [],
  { only = false, expiresInDays = null, expiresInSeconds = null, viaSso = false } = {}
) {
  const now = new Date().toISOString();
  const lifetimeMs = expiresInSeconds ? expiresInSeconds * 1000 : expiresInDays ? expiresInDays * 86_400_000 : 0;
  const expiresAt = lifetimeMs ? new Date(Date.now() + lifetimeMs).toISOString() : null;
  const tokenSecret = randomApiTokenSecret();
  const row = {
    id: crypto.randomUUID(),
    owner_email: ownerEmail,
    token_hash: await sha256Hex(tokenSecret),
    token_prefix: `${tokenSecret.slice(0, 12)}...${tokenSecret.slice(-4)}`,
    label,
    scopes_json: JSON.stringify(only ? extraScopes : [...API_TOKEN_SCOPES, ...extraScopes]),
    status: "active",
    created_at: now,
    updated_at: now,
    last_used_at: "",
    revoked_at: "",
    expires_at: expiresAt
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO api_tokens (id, owner_email, token_hash, token_prefix, label, scopes_json, status, created_at,
      updated_at, last_used_at, revoked_at, expires_at, created_via_sso) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      ownerEmail,
      row.token_hash,
      row.token_prefix,
      label,
      row.scopes_json,
      "active",
      now,
      now,
      null,
      null,
      expiresAt,
      viaSso ? 1 : 0
    )
    .run();
  return { row, tokenSecret };
}

/** @param {Request} request @param {Env} env */
export async function createDeveloperApiToken(request, env) {
  const parsed = await parseJsonBody(request, DeveloperApiTokenBody);
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;

  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM api_tokens WHERE owner_email = ? AND status = 'active' AND scopes_json NOT LIKE
      '%"mcp:oauth"%' AND scopes_json <> '["extension"]' AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .first();
  if (Number(count?.count || 0) >= 5) {
    return jsonNoStore({ error: "You already have 5 active API keys. Revoke one before creating another." }, 429);
  }

  const readOnly = body.access === "read_only";
  if (readOnly && body.cms_write)
    return jsonNoStore({ error: "A read-only key can't change connected sites. Pick one or the other." }, 400);
  const { row, tokenSecret } = await insertApiToken(
    env,
    access.ownerEmail,
    body.label || (readOnly ? "Read-only key" : "API key"),
    readOnly ? READ_ONLY_TOKEN_SCOPES : body.cms_write ? [CMS_WRITE_SCOPE] : [],
    { only: readOnly, expiresInDays: body.expires_in_days || null, viaSso: access.signInMethod === "sso" }
  );

  return jsonNoStore({
    ok: true,
    token: apiTokenResponse(row),
    tokenSecret,
    message: readOnly
      ? "Copy this read-only key now. You will not be able to see it again. It can read and look things up, but it can't apply fixes or change anything."
      : body.cms_write
        ? "Copy this API key now. You will not be able to see it again. It can change titles, descriptions and redirects on your connected sites, so keep it out of shared places."
        : "Copy this API key now. You will not be able to see it again. It can read your connected sites but not change them."
  });
}

/** @param {Request} request @param {Env} env */
export async function updateDeveloperApiToken(request, env) {
  const parsed = await parseJsonBody(request, DeveloperApiTokenCapBody);
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  if (!isSafeUuid(id)) return jsonNoStore({ error: "API key not found." }, 404);
  const limit = apiKeyMonthlyLimit(parsed.data.monthly_limit);
  const now = new Date().toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE api_tokens SET monthly_limit = ?, updated_at = ? WHERE id = ? AND owner_email = ? AND status = 'active'`
  )
    .bind(limit || null, now, id, access.ownerEmail)
    .run();
  if (!Number(result?.meta?.changes || 0)) return jsonNoStore({ error: "API key not found." }, 404);
  /** @type {ApiTokenView | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM api_tokens WHERE id = ?`).bind(id).first();
  if (!row) return jsonNoStore({ error: "API key not found." }, 404);
  const usage = await apiKeyUsage(env, [id]);
  return jsonNoStore({
    ok: true,
    token: apiTokenResponse(/** @type {ApiTokenView} the update above just matched this id */ (row), usage[id] || 0),
    message: limit
      ? `This key is capped at ${limit.toLocaleString("en-US")} API units a month.`
      : "This key has no monthly cap."
  });
}

export const revokeDeveloperApiToken = revokeOwnedRoute("/api/developer/tokens/", "api_tokens", "API key not found.");

/** @param {ApiTokenView} [row] @param {number} [unitsThisMonth] */
export const apiTokenResponse = (row = {}, unitsThisMonth = 0) => ({
  id: row.id || "",
  monthlyLimit: apiKeyMonthlyLimit(row.monthly_limit) || null,
  unitsThisMonth,
  label: row.label || "API key",
  tokenPrefix: row.token_prefix || "",
  scopes: parseJson(row.scopes_json, []),
  readOnly: parseJson(row.scopes_json, []).includes(READ_ONLY_SCOPE),
  cmsWrite: parseJson(row.scopes_json, []).includes(CMS_WRITE_SCOPE),
  status: row.status || "active",
  createdAt: row.created_at || "",
  updatedAt: row.updated_at || "",
  lastUsedAt: row.last_used_at || "",
  expiresAt: row.refresh_expires_at || row.expires_at || "",
  revokedAt: row.revoked_at || ""
});

export const randomApiTokenSecret = () => `sfk_live_${randomHex(24)}`;
