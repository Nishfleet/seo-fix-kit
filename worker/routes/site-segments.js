import { siteKey } from "../../shared/chart-notes.js";
import { cleanSegments } from "../../shared/page-segments.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";

const PATH = /^\/(api|v1)\/sites\/([^/]+)\/segments$/;

async function access(request, env, api) {
  const status = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!status.ok) return { error: api ? apiAccessResponse(status) : betaAccessResponse(status) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = match ? siteKey(decodeURIComponent(match[2])) : "";
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  return { ownerEmail: status.ownerEmail, host };
}

export async function savedSegments(env, ownerEmail, host) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT segments_json FROM site_segments WHERE owner_email = ? AND site_host = ?`
  )
    .bind(ownerEmail, host)
    .first()
    .catch(() => null);
  if (!row) return null;
  try {
    return cleanSegments(JSON.parse(row.segments_json)).segments || null;
  } catch {
    return null;
  }
}

const read = (api) => async (request, env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const segments = await savedSegments(env, owned.ownerEmail, owned.host);
  return jsonNoStore({ ok: true, site: owned.host, custom: Boolean(segments), segments: segments || [] });
};

const write = (api) => async (request, env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const cleaned = cleanSegments(await request.json().catch(() => null));
  if (cleaned.error) return jsonNoStore({ error: cleaned.error }, 400);
  if (!cleaned.segments.length) {
    await env.WAITLIST_DB.prepare(`DELETE FROM site_segments WHERE owner_email = ? AND site_host = ?`)
      .bind(owned.ownerEmail, owned.host)
      .run();
    return jsonNoStore({ ok: true, site: owned.host, custom: false, segments: [] });
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_segments (owner_email, site_host, segments_json, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (owner_email, site_host) DO UPDATE SET segments_json = excluded.segments_json, updated_at = excluded.updated_at`
  )
    .bind(owned.ownerEmail, owned.host, JSON.stringify(cleaned.segments), new Date().toISOString())
    .run();
  return jsonNoStore({ ok: true, site: owned.host, custom: true, segments: cleaned.segments });
};

export const getSiteSegments = read(false);
export const putSiteSegments = write(false);
export const apiGetSiteSegments = read(true);
export const apiPutSiteSegments = write(true);
