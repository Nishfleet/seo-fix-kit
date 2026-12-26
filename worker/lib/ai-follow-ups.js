import { AI_VISIBILITY_LIMITS } from "../../shared/ai-visibility.js";
import {
  FOLLOW_UP_LIMITS,
  FOLLOW_UP_SOURCE,
  autoTrackLimit,
  autoTrackPicks,
  cleanFollowUps,
  followUpKey,
  followUpView
} from "../../shared/ai-follow-ups.js";
import { cleanText } from "../../shared/text.js";
import { parseJson } from "./text.js";

const UPSERT = `INSERT INTO ai_follow_up_questions (site_id, owner_email, question_key, text, answers, engines,
  first_prompt, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
  ON CONFLICT(site_id, question_key) DO UPDATE SET answers = answers + 1,
    last_seen_at = MAX(last_seen_at, excluded.last_seen_at),
    engines = CASE WHEN instr(engines, excluded.engines) > 0 THEN engines ELSE engines || substr(excluded.engines, 2) END`;

/** @typedef {{ id?: unknown, owner_email?: unknown, prompts_json?: unknown }} FollowUpSite The ai_visibility_sites columns read here */

/** @param {Env} env
 * @param {{ siteId: string, owner: string, engine: string, prompt: string, questions: unknown, at: string }} input1 */
export async function saveFollowUps(env, { siteId, owner, engine, prompt, questions, at }) {
  const clean = cleanFollowUps(questions);
  if (!siteId || !clean.length) return 0;
  const db = env.WAITLIST_DB;
  await db.batch(
    clean.map((text) =>
      db
        .prepare(UPSERT)
        .bind(siteId, owner || "", followUpKey(text), text, `,${engine},`, cleanText(prompt, 200), at, at)
    )
  );
  return clean.length;
}

/** @param {Array<string | { text?: string }>} prompts */
const trackedKeys = (prompts) =>
  new Set(prompts.map((prompt) => followUpKey(/** @type {{ text?: string }} */ (prompt)?.text ?? prompt)));

/** @param {Env} env
 * @param {FollowUpSite} siteRow */
export async function listFollowUps(env, siteRow) {
  const rows =
    (
      await env.WAITLIST_DB.prepare(
        `SELECT * FROM ai_follow_up_questions WHERE site_id = ? ORDER BY answers DESC, last_seen_at DESC LIMIT ?`
      )
        .bind(siteRow.id, FOLLOW_UP_LIMITS.listed)
        .all()
    ).results || [];
  const prompts = parseJson(siteRow.prompts_json, []);
  const keys = trackedKeys(prompts);
  return {
    questions: rows.map((row) => followUpView(row, keys)),
    room: Math.max(0, AI_VISIBILITY_LIMITS.prompts - prompts.length)
  };
}

/** @param {Env} env
 * @param {FollowUpSite} siteRow
 * @param {string[]} texts
 * @param {string} by
 * @param {string} at */
async function addPrompts(env, siteRow, texts, by, at) {
  const db = env.WAITLIST_DB;
  const prompts = parseJson(siteRow.prompts_json, []);
  const next = [...prompts, ...texts.map((/** @type {string} */ text) => ({ text, source: FOLLOW_UP_SOURCE }))];
  const saved = await db
    .prepare(
      `UPDATE ai_visibility_sites SET prompts_json = ?, updated_at = ? WHERE id = ? AND owner_email = ? AND
        prompts_json = ?`
    )
    .bind(JSON.stringify(next), at, siteRow.id, siteRow.owner_email, siteRow.prompts_json)
    .run();
  if (!saved.meta?.changes) return false;
  await db.batch(
    texts.map((/** @type {string} */ text) =>
      db
        .prepare(
          `UPDATE ai_follow_up_questions SET tracked_at = ?, tracked_by = ? WHERE site_id = ? AND question_key = ? AND
            tracked_at IS NULL`
        )
        .bind(at, by, siteRow.id, followUpKey(text))
    )
  );
  return true;
}

/** @param {Env} env
 * @param {FollowUpSite} siteRow
 * @param {string} question */
export async function trackFollowUp(env, siteRow, question, at = new Date().toISOString()) {
  const key = followUpKey(question);
  const row = key
    ? await env.WAITLIST_DB.prepare(`SELECT * FROM ai_follow_up_questions WHERE site_id = ? AND question_key = ?`)
        .bind(siteRow.id, key)
        .first()
    : null;
  if (!row) return { ok: false, status: 404, code: "NOT_FOUND", error: "No AI answer suggested that question yet." };
  const prompts = parseJson(siteRow.prompts_json, []);
  const room = Math.max(0, AI_VISIBILITY_LIMITS.prompts - prompts.length);
  if (trackedKeys(prompts).has(key)) return { ok: true, tracked: true, already: true, room };
  if (!room)
    return {
      ok: false,
      status: 400,
      code: "PROMPT_LIMIT",
      error: `A site can track up to ${AI_VISIBILITY_LIMITS.prompts} questions. Remove a question before adding another.`,
      limit: AI_VISIBILITY_LIMITS.prompts,
      room: 0
    };
  if (!(await addPrompts(env, siteRow, [/** @type {string} */ (row.text)], "owner", at)))
    return { ok: false, status: 409, code: "CHANGED", error: "The site's questions just changed. Try again." };
  return { ok: true, tracked: true, room: room - 1 };
}

/** @param {Env} env
 * @param {string} siteId
 * @param {{ tier?: string } | null | undefined} plan
 * @param {string} at */
export async function autoTrackFollowUps(env, siteId, plan, at) {
  const db = env.WAITLIST_DB;
  const site = await db.prepare(`SELECT * FROM ai_visibility_sites WHERE id = ?`).bind(siteId).first();
  if (!site) return [];
  await db
    .prepare(
      `DELETE FROM ai_follow_up_questions WHERE site_id = ? AND tracked_at IS NULL AND question_key NOT IN (SELECT
        question_key FROM ai_follow_up_questions WHERE site_id = ? ORDER BY answers DESC, last_seen_at DESC LIMIT ?)`
    )
    .bind(siteId, siteId, FOLLOW_UP_LIMITS.kept)
    .run();
  const limit = autoTrackLimit(plan?.tier || "");
  if (!Number(site.follow_up_auto) || !limit) return [];
  const prompts = parseJson(site.prompts_json, []);
  const rows =
    (
      await db
        .prepare(
          `SELECT * FROM ai_follow_up_questions WHERE site_id = ? AND tracked_at IS NULL AND answers >= ? ORDER BY
            answers DESC LIMIT 50`
        )
        .bind(siteId, FOLLOW_UP_LIMITS.autoMinAnswers)
        .all()
    ).results || [];
  const picks = autoTrackPicks(rows, {
    prompts,
    limit,
    room: AI_VISIBILITY_LIMITS.prompts - prompts.length
  }).map((row) => row.text);
  if (!picks.length) return [];
  return (await addPrompts(env, site, picks, "auto", at)) ? picks : [];
}
