import { HEARD_ABOUT_SOURCES, cleanHeardAbout } from "../../shared/heard-about.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { normalizeEmail } from "../lib/text.js";

const choices = HEARD_ABOUT_SOURCES.map(([key, label]) => ({ key, label }));

/** @param {Env} env
 * @param {string} owner */
async function answerFor(env, owner) {
  return env.WAITLIST_DB.prepare("SELECT source, other_text, asked_on FROM heard_about WHERE owner_email = ?")
    .bind(owner)
    .first();
}

/** @param {Request} request
 * @param {Env} env */
export async function getHeardAbout(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (access.teamRole || access.accessMode === "founder-override") {
    return jsonNoStore({ ok: true, ask: false, choices });
  }
  const row = await answerFor(env, normalizeEmail(access.ownerEmail));
  return jsonNoStore({
    ok: true,
    ask: !row,
    choices,
    answer: row ? { source: row.source, other: row.other_text, on: row.asked_on } : null
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function saveHeardAbout(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (access.teamRole) return json({ error: "Only the workspace owner answers this." }, 403);
  if (access.accessMode === "founder-override") return json({ error: "Founder sessions don't answer this." }, 403);
  const answer = cleanHeardAbout(await request.json().catch(() => null));
  if (!answer) return json({ error: "Pick one of the listed answers, or skip." }, 400);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO heard_about (owner_email, source, other_text, asked_on, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(owner_email) DO UPDATE SET source = excluded.source, other_text = excluded.other_text,
       asked_on = excluded.asked_on, updated_at = excluded.updated_at`
  )
    .bind(normalizeEmail(access.ownerEmail), answer.source, answer.other, answer.on, now)
    .run();
  return jsonNoStore({ ok: true, answer });
}
