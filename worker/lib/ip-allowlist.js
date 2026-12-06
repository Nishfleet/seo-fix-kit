import { ipAllowed, normalizeAllowlist } from "../../shared/ip-allowlist.js";
import { parseJson } from "./text.js";

const CACHE_MS = 30_000;
const caches = new WeakMap();

function cacheFor(env) {
  const db = env.WAITLIST_DB;
  if (!caches.has(db)) caches.set(db, new Map());
  return caches.get(db);
}

export const clientIp = (request) => String(request.headers.get("cf-connecting-ip") || "").trim();

export async function loadAllowlist(env, ownerEmail) {
  if (!env?.WAITLIST_DB || !ownerEmail) return [];
  const cache = cacheFor(env);
  const hit = cache.get(ownerEmail);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.cidrs;
  let cidrs = [];
  try {
    const row = await env.WAITLIST_DB.prepare(`SELECT cidrs_json FROM workspace_ip_allowlist WHERE owner_email = ?`)
      .bind(ownerEmail)
      .first();
    cidrs = normalizeAllowlist(parseJson(row?.cidrs_json, [])).cidrs;
  } catch (error) {
    if (!/no such table/i.test(String(error?.message))) throw error;
  }
  cache.set(ownerEmail, { cidrs, at: Date.now() });
  return cidrs;
}

export async function saveAllowlist(env, ownerEmail, cidrs, actor) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_ip_allowlist (owner_email, cidrs_json, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email) DO UPDATE SET cidrs_json = excluded.cidrs_json, updated_at = excluded.updated_at,
      updated_by = excluded.updated_by`
  )
    .bind(ownerEmail, JSON.stringify(cidrs), now, actor || ownerEmail)
    .run();
  cacheFor(env).delete(ownerEmail);
  return now;
}

export function blockedMessage(ip) {
  return `This workspace only allows access from approved networks, and ${ip || "your network"} isn't one of them. Connect from an approved network (such as your office or VPN), or ask the workspace owner to add it.`;
}

export async function ipAccessStatus(request, env, ownerEmail) {
  const cidrs = await loadAllowlist(env, ownerEmail);
  if (!cidrs.length) return { ok: true };
  const ip = clientIp(request);
  if (ipAllowed(ip, cidrs)) return { ok: true };
  return { ok: false, status: 403, code: "IP_BLOCKED", error: blockedMessage(ip) };
}
