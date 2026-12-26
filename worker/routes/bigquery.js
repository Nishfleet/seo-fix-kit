import { cleanText } from "../../shared/text.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  BigQueryError,
  bigQueryClient,
  bigQueryIncluded,
  cleanDestination,
  ensureSchema,
  mintAccessToken,
  parseServiceAccountKey,
  runExport,
  sealContext
} from "../lib/bigquery.js";
import { json, jsonNoStore } from "../lib/http.js";
import { sealJson, secretBoxConfigured } from "../lib/secret-box.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {import("../lib/bigquery.js").ExportRow} ExportRow */
/** @typedef {{ fetcher?: import("../lib/bigquery.js").BigQueryFetcher, now?: number }} ExportRouteOptions */
/** @typedef {{ key?: unknown, host?: unknown, allSites?: unknown, projectId?: unknown, datasetId?: unknown, location?: unknown }} SaveBody */

const PLAN_MESSAGE = "BigQuery export comes with the Pro and Agency Workspace plans.";
const OFF_MESSAGE = "BigQuery export is switching on soon.";
const EXPORT_NOW_COOLDOWN_MS = 10 * 60_000;

/** @param {Request} request @param {Env} env */
async function signedIn(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  return { access };
}

const planLocked = () => json({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);

/** @param {ExportRow | null} row */
function connectionView(row) {
  if (!row) return null;
  return {
    host: row.target_host || "",
    projectId: row.project_id,
    datasetId: row.dataset_id,
    location: row.location,
    serviceAccount: row.client_email,
    lastExportAt: row.last_export_at || null,
    lastRows: row.last_rows || 0,
    lastError: row.last_error || null,
    nextExportAt: row.next_export_at
  };
}

/** @param {Env} env @param {string} ownerEmail */
const loadRow = (env, ownerEmail) =>
  /** @type {Promise<ExportRow | null>} */ (
    env.WAITLIST_DB.prepare(`SELECT * FROM bigquery_exports WHERE owner_email = ? LIMIT 1`).bind(ownerEmail).first()
  );

/** @param {Request} request @param {Env} env */
export async function getBigQueryExport(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  const included = await bigQueryIncluded(env, access);
  return jsonNoStore({
    ok: true,
    available: secretBoxConfigured(env),
    included,
    connection: included ? connectionView(await loadRow(env, access.ownerEmail)) : null
  });
}

/** @param {Request} request @param {Env} env @param {unknown} _params @param {ExportRouteOptions} [options] */
export async function saveBigQueryExport(request, env, _params, options = {}) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!secretBoxConfigured(env)) return jsonNoStore({ error: OFF_MESSAGE }, 503);
  if (!(await bigQueryIncluded(env, access))) return planLocked();
  const body = /** @type {SaveBody | null} */ (await request.json().catch(() => ({})));
  const parsed = parseServiceAccountKey(body?.key);
  if (parsed.error) return jsonNoStore({ error: parsed.error }, 400);
  const cleaned = cleanDestination(
    /** @type {SaveBody} a null body has no key, so it was turned down above */ (body),
    parsed.key.projectId
  );
  if (cleaned.error) return jsonNoStore({ error: cleaned.error }, 400);
  const host = body?.allSites
    ? ""
    : cleanText(body?.host, 253)
        .toLowerCase()
        .replace(/^www\./, "");
  if (!body?.allSites && !/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host))
    return jsonNoStore({ error: "Pick this site or all your sites." }, 400);
  const fetcher = options.fetcher || safeFetch;
  try {
    const token = await mintAccessToken(parsed.key, fetcher);
    await ensureSchema(bigQueryClient(token, fetcher), cleaned.destination);
  } catch (error) {
    const message = error instanceof BigQueryError ? error.message : "Google didn't answer. Try again in a minute.";
    return jsonNoStore({ error: message }, 400);
  }
  const now = new Date().toISOString();
  const { projectId, datasetId, location } = cleaned.destination;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO bigquery_exports (owner_email, access_mode, target_host, key_sealed, client_email, project_id,
      dataset_id, location, cursors_json, next_export_at, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?,
      ?, ?, '{}', ?, NULL, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET access_mode = excluded.access_mode, target_host =
      excluded.target_host, key_sealed = excluded.key_sealed, client_email = excluded.client_email, project_id =
      excluded.project_id, dataset_id = excluded.dataset_id, location = excluded.location, cursors_json = CASE WHEN
      bigquery_exports.project_id = excluded.project_id AND bigquery_exports.dataset_id = excluded.dataset_id AND
      bigquery_exports.target_host = excluded.target_host THEN bigquery_exports.cursors_json ELSE '{}' END,
      next_export_at = excluded.next_export_at, last_error = NULL, updated_at = excluded.updated_at`
  )
    .bind(
      access.ownerEmail,
      access.accessMode === "founder-override" ? "founder-override" : "self-serve",
      host,
      await sealJson(env, parsed.key, sealContext(access.ownerEmail)),
      parsed.key.clientEmail,
      projectId,
      datasetId,
      location,
      now,
      now,
      now
    )
    .run();
  return jsonNoStore({ ok: true, connection: connectionView(await loadRow(env, access.ownerEmail)) });
}

/** @param {Request} request @param {Env} env @param {unknown} _params @param {ExportRouteOptions} [options] */
export async function exportBigQueryNow(request, env, _params, options = {}) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!secretBoxConfigured(env)) return jsonNoStore({ error: OFF_MESSAGE }, 503);
  if (!(await bigQueryIncluded(env, access))) return planLocked();
  const row = await loadRow(env, access.ownerEmail);
  if (!row) return jsonNoStore({ error: "Connect BigQuery first." }, 400);
  const now = options.now || Date.now();
  if (row.last_export_at && now - Date.parse(row.last_export_at) < EXPORT_NOW_COOLDOWN_MS && !row.last_error)
    return jsonNoStore({ error: "Exported a few minutes ago. Try again in 10 minutes." }, 429);
  const result = await runExport(env, row, { fetcher: options.fetcher, now });
  const connection = connectionView(await loadRow(env, access.ownerEmail));
  if (!result.ok) return jsonNoStore({ ok: false, error: result.error, connection }, 502);
  return jsonNoStore({ ok: true, rows: result.rows, more: result.more, connection });
}

/** @param {Request} request @param {Env} env */
export async function deleteBigQueryExport(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  const result = await env.WAITLIST_DB.prepare(`DELETE FROM bigquery_exports WHERE owner_email = ?`)
    .bind(access.ownerEmail)
    .run();
  return jsonNoStore({ ok: true, removed: result.meta?.changes || 0 });
}
