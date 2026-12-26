import { cleanNote, isNoteDay, notesBetween, NOTES_PER_SITE, siteKey } from "../../shared/chart-notes.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { loadUpcomingGoogleUpdates, siteNotes } from "../lib/site-notes.js";

const OWNER_NOTE_LIMIT = 2000;
const PATH = /^\/(api|v1)\/sites\/([^/]+)\/notes(?:\/([^/]+))?$/;

function parts(/** @type {Request} */ request) {
  const match = new URL(request.url).pathname.match(PATH);
  if (!match) return { host: "", id: "" };
  return { host: siteKey(decodeURIComponent(match[2])), id: match[3] ? decodeURIComponent(match[3]) : "" };
}

async function access(/** @type {Request} */ request, /** @type {Env} */ env, /** @type {boolean} */ api) {
  const status = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!status.ok) return { error: api ? apiAccessResponse(status) : betaAccessResponse(status) };
  const { host, id } = parts(request);
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  return { ownerEmail: status.ownerEmail, host, id };
}

const listNotes = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const params = new URL(request.url).searchParams;
  const from = isNoteDay(params.get("from")) ? params.get("from") : "";
  const to = isNoteDay(params.get("to")) ? params.get("to") : "";
  const [all, upcoming] = await Promise.all([
    siteNotes(env, owned.ownerEmail, owned.host),
    loadUpcomingGoogleUpdates(env).catch(() => [])
  ]);
  return jsonNoStore({ ok: true, site: owned.host, notes: notesBetween(all, from, to), upcoming });
};

const createNote = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const input = await request.json().catch(() => null);
  const note = cleanNote(input);
  if (note.error) return jsonNoStore({ error: note.error }, 400);
  const counts = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN site_host = ? THEN 1 ELSE 0 END) AS site FROM site_notes WHERE owner_email
      = ?`
  )
    .bind(owned.host, owned.ownerEmail)
    .first();
  if (Number(counts?.site || 0) >= NOTES_PER_SITE || Number(counts?.total || 0) >= OWNER_NOTE_LIMIT)
    return jsonNoStore({ error: `This site already has ${NOTES_PER_SITE} notes. Delete an old one first.` }, 409);
  const row = {
    id: crypto.randomUUID(),
    day: note.day,
    text: note.text,
    created_at: new Date().toISOString()
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_notes (id, owner_email, site_host, day, text, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(row.id, owned.ownerEmail, owned.host, row.day, row.text, row.created_at)
    .run();
  return jsonNoStore(
    { ok: true, site: owned.host, note: { id: row.id, kind: "note", day: row.day, text: row.text, editable: true } },
    201
  );
};

const deleteNote = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const result = await env.WAITLIST_DB.prepare(
    `DELETE FROM site_notes WHERE id = ? AND owner_email = ? AND site_host = ?`
  )
    .bind(owned.id, owned.ownerEmail, owned.host)
    .run();
  if (!Number(result?.meta?.changes || 0)) return jsonNoStore({ error: "Note not found." }, 404);
  return jsonNoStore({ ok: true, id: owned.id, deleted: true });
};

export const getSiteNotes = listNotes(false);
export const postSiteNote = createNote(false);
export const removeSiteNote = deleteNote(false);
export const apiGetSiteNotes = listNotes(true);
export const apiPostSiteNote = createNote(true);
export const apiRemoveSiteNote = deleteNote(true);
