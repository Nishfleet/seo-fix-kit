import {
  MAX_VIEWS_PER_WORKSPACE,
  cleanFilters,
  cleanViewName,
  filtersAreDefault,
  isViewScope
} from "../../shared/saved-views.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { parseJson } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }> & { memberEmail?: string, userEmail?: string, teamRole?: string }} ViewAccess */

const ViewBody = body({
  scope: z.string().max(20),
  name: z.string().max(200),
  filters: z.record(z.string(), z.unknown()),
  shared: z.boolean().optional()
});

const actorOf = (/** @type {ViewAccess} */ access) =>
  String(access.memberEmail || access.userEmail || access.ownerEmail).toLowerCase();
const canManageShared = (/** @type {ViewAccess} */ access) => !access.teamRole || access.teamRole === "admin";

function viewResponse(/** @type {Record<string, unknown>} */ row, /** @type {string} */ actor) {
  return {
    id: row.id,
    scope: row.scope,
    name: row.name,
    filters: parseJson(row.filters_json, {}),
    shared: Boolean(row.shared),
    createdBy: row.created_by,
    mine: row.created_by === actor,
    createdAt: row.created_at
  };
}

async function visibleViews(/** @type {Env} */ env, /** @type {ViewAccess} */ access) {
  const actor = actorOf(access);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM saved_views WHERE owner_email = ? AND (shared = 1 OR created_by = ?) ORDER BY name COLLATE NOCASE
      LIMIT ?`
  )
    .bind(access.ownerEmail, actor, MAX_VIEWS_PER_WORKSPACE)
    .all();
  return (rows.results || []).map((row) => viewResponse(row, actor));
}

export async function listSavedViews(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({ ok: true, views: await visibleViews(env, access) });
}

export async function createSavedView(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, ViewBody);
  if (parsed.error) return json(parsed.error, 400);
  const { scope, filters, shared = false } = parsed.data;
  const name = cleanViewName(parsed.data.name);
  if (!isViewScope(scope)) return json({ error: "Pick the problem list or the repair board." }, 400);
  if (!name) return json({ error: "Give the view a name." }, 400);
  const clean = cleanFilters(scope, filters);
  if (filtersAreDefault(scope, clean)) return json({ error: "Set a filter first, then save it as a view." }, 400);
  if (shared && access.teamRole === "viewer")
    return json({ error: "Viewers can save views for themselves but not share them." }, 403);
  const count = await env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS total FROM saved_views WHERE owner_email = ?`)
    .bind(access.ownerEmail)
    .first();
  if (Number(count?.total || 0) >= MAX_VIEWS_PER_WORKSPACE)
    return json({ error: `This workspace has ${MAX_VIEWS_PER_WORKSPACE} saved views. Delete one first.` }, 409);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO saved_views (id, owner_email, created_by, scope, name, filters_json, shared, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, access.ownerEmail, actorOf(access), scope, name, JSON.stringify(clean), shared ? 1 : 0, now, now)
    .run();
  return jsonNoStore({ ok: true, views: await visibleViews(env, access), id });
}

export async function deleteSavedView(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM saved_views WHERE id = ? AND owner_email = ?`)
    .bind(id, access.ownerEmail)
    .first();
  if (!row) return json({ error: "That view is already gone." }, 404);
  if (row.created_by !== actorOf(access) && !(row.shared && canManageShared(access)))
    return json({ error: "Only the person who saved this view, the owner or an admin can delete it." }, 403);
  await env.WAITLIST_DB.prepare(`DELETE FROM saved_views WHERE id = ?`).bind(id).run();
  return jsonNoStore({ ok: true, views: await visibleViews(env, access) });
}
