/** @description Listing and claiming projects through the API, one at a time or in bulk. */
import { apiAccessResponse, apiAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { BULK_SITE_MAX_ROWS, bulkClaimSites, claimSiteForOwner, parseSiteList } from "../../lib/site-claims.js";
import { apiProjectResponse } from "../../lib/serializers.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";

const ApiProjectBody = body({ host: text(500) }, { url: "host" });

const ApiProjectsBulkBody = body({
  hosts: z.array(z.unknown()).max(500).optional(),
  text: z.string().max(20_000).optional()
});

/** @param {Request} request @param {Env} env */
export async function apiListProjects(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 100`
  )
    .bind(access.ownerEmail)
    .all();
  return jsonNoStore({ ok: true, projects: rows.results.map(apiProjectResponse) });
}

/** @param {Request} request @param {Env} env */
export async function apiCreateProject(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiProjectBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claim = await claimSiteForOwner(env, access.ownerEmail, parsed.data.host);
  if ("error" in claim)
    return jsonNoStore({ error: claim.error, ...(claim.code ? { code: claim.code } : {}) }, claim.code ? 402 : 400);
  return jsonNoStore({ ok: true, project: apiProjectResponse(claim.row) }, claim.created ? 201 : 200);
}

/** @param {Request} request @param {Env} env */
export async function apiCreateProjectsBulk(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiProjectsBulkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const entries = parseSiteList(parsed.data.text, parsed.data.hosts);
  if (!entries.length) return jsonNoStore({ error: "Send at least one domain in hosts." }, 400);
  if (entries.length > BULK_SITE_MAX_ROWS)
    return jsonNoStore({ error: `Send up to ${BULK_SITE_MAX_ROWS} domains at a time.` }, 400);
  const outcome = await bulkClaimSites(env, access.ownerEmail, entries);
  return jsonNoStore({
    ok: true,
    results: outcome.results.map(({ input, host, status, reason, row }) => ({
      input,
      host,
      status,
      reason,
      project: row ? apiProjectResponse(row) : null
    })),
    summary: {
      added: outcome.summary.added,
      existing: outcome.summary.existing,
      duplicate: outcome.summary.duplicate,
      invalid: outcome.summary.invalid,
      over_limit: outcome.summary.overLimit
    },
    limit: outcome.limit
  });
}
