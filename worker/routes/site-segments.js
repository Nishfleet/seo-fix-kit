import { siteKey } from "../../shared/chart-notes.js";
import { cleanSegments } from "../../shared/page-segments.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";

const PATH = /^\/(api|v1)\/sites\/([^/]+)\/segments$/;

async function access(/** @type {Request} */ request, /** @type {Env} */ env, /** @type {boolean} */ api) {
  const status = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!status.ok) return { error: api ? apiAccessResponse(status) : betaAccessResponse(status) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = match ? siteKey(decodeURIComponent(match[2])) : "";
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  return { ownerEmail: status.ownerEmail, host };
}

export async function savedSegments(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ host
) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT segments_json FROM site_segments WHERE owner_email = ? AND site_host = ?`
  )
    .bind(ownerEmail, host)
    .first()
    .catch(() => null);
  if (!row) return null;
  try {
    return cleanSegments(JSON.parse(/** @type {string} */ (row.segments_json))).segments || null;
  } catch {
    return null;
  }
}

const read = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const segments = await savedSegments(env, owned.ownerEmail, owned.host);
  return jsonNoStore({ ok: true, site: owned.host, custom: Boolean(segments), segments: segments || [] });
};

export async function saveSegments(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ host,
  /** @type {unknown} */ input
) {
  const cleaned = cleanSegments(input);
  if (cleaned.error) return { error: cleaned.error };
  if (!(/** @type {{ name: string, pattern: string }[]} */ (cleaned.segments).length)) {
    await env.WAITLIST_DB.prepare(`DELETE FROM site_segments WHERE owner_email = ? AND site_host = ?`)
      .bind(ownerEmail, host)
      .run();
    return { custom: false, segments: [] };
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_segments (owner_email, site_host, segments_json, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (owner_email, site_host) DO UPDATE SET segments_json = excluded.segments_json, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, host, JSON.stringify(cleaned.segments), new Date().toISOString())
    .run();
  return { custom: true, segments: cleaned.segments };
}

const write = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const saved = await saveSegments(env, owned.ownerEmail, owned.host, await request.json().catch(() => null));
  if ("error" in saved) return jsonNoStore({ error: saved.error }, 400);
  return jsonNoStore({ ok: true, site: owned.host, ...saved });
};

export const getSiteSegments = read(false);
export const putSiteSegments = write(false);
export const apiGetSiteSegments = read(true);
export const apiPutSiteSegments = write(true);
