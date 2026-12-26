import { cleanPostInput, localPostBody, nextRepeat } from "../../shared/gbp-posts.js";
import { publishingPaused } from "./gbp-status.js";
import { publishBusinessPost } from "./google.js";
import { BUSINESS_PROFILE, pausedWriteHold } from "./fix-apply-controls.js";
import { cleanText, parseJson } from "./text.js";

const DUE_BATCH = 20;
const MAX_ATTEMPTS = 3;
const LIST_LIMIT = 50;
const STUCK_MS = 15 * 60_000;
const PAUSE_RETRY_MS = 86_400_000;
const PAUSED_NOTE =
  "Paused: Google has this Business Profile suspended or disabled. It goes out once the profile is back.";

/** @typedef {{ id: string, owner_email: string, site: string, summary: string, action: string, action_url: string, image_url: string, topic_json: string, publish_at: string, status: string, repeat: string, repeat_until: string, google_name: string, google_url: string, error: string, attempts: number, created_at?: string, updated_at?: string, scheduled?: boolean }} GbpPostRow A gbp_posts row (every column is NOT NULL); scheduled marks a row the cron claimed */
/** @typedef {{ ok: boolean, error?: string, name?: string, url?: string }} GbpPublishResult */
/** @typedef {Extract<ReturnType<typeof cleanPostInput>, { post: object }>["post"]} CleanPostResult */
/** @typedef {CleanPostResult & { topic: NonNullable<CleanPostResult["topic"]> }} CleanPost cleanPostInput returns early on a topic error, so a returned post always has its topic */

export class GbpPostError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** @param {GbpPostRow} row */
function rowOut(row) {
  return {
    id: row.id,
    summary: row.summary,
    action: row.action,
    actionUrl: row.action_url,
    imageUrl: row.image_url,
    topic: parseJson(row.topic_json, null) || { type: "STANDARD" },
    publishAt: row.publish_at,
    repeat: row.repeat || "",
    repeatUntil: row.repeat_until || "",
    status: row.status,
    url: row.google_url,
    error: row.error
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site */
export async function listGbpPosts(env, ownerEmail, site) {
  /** @type {D1Result<GbpPostRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM gbp_posts WHERE owner_email = ? AND site = ? ORDER BY publish_at DESC LIMIT ?`
  )
    .bind(ownerEmail, site, LIST_LIMIT)
    .all();
  return (rows.results || []).map(rowOut);
}

/** @param {Env} env @param {GbpPostRow} row @param {string} stamp */
async function insertRow(env, row, stamp) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO gbp_posts (id, owner_email, site, summary, action, action_url, image_url, topic_json, publish_at,
      status, repeat, repeat_until, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      row.owner_email,
      row.site,
      row.summary,
      row.action,
      row.action_url,
      row.image_url,
      row.topic_json,
      row.publish_at,
      row.status,
      row.repeat || "",
      row.repeat_until || "",
      stamp,
      stamp
    )
    .run();
}

/** @param {Env} env @param {GbpPostRow} row @param {number} now */
async function queueRepeat(env, row, now) {
  const next = nextRepeat(
    {
      repeat: row.repeat,
      repeatUntil: row.repeat_until,
      publishAt: row.publish_at,
      topic: parseJson(row.topic_json, null)
    },
    now
  );
  if (!next) return null;
  const copy = {
    ...row,
    id: crypto.randomUUID(),
    topic_json: next.topic && next.topic.type !== "STANDARD" ? JSON.stringify(next.topic) : "",
    publish_at: next.publishAt,
    status: "scheduled"
  };
  await insertRow(env, copy, new Date(now).toISOString());
  return copy;
}

/** @param {Env} env @param {GbpPostRow} row @param {number} now @returns {Promise<GbpPostRow>} */
async function publishRow(env, row, now) {
  const post = {
    summary: row.summary,
    action: row.action,
    actionUrl: row.action_url,
    imageUrl: row.image_url,
    topic: parseJson(row.topic_json, null)
  };
  /** @type {GbpPublishResult} */
  const result = await publishBusinessPost(env, row.owner_email, row.site, localPostBody(post)).catch((error) => ({
    ok: false,
    error: String(error?.message || "Google didn't answer.")
  }));
  const attempts = Number(row.attempts || 0) + 1;
  const status = result.ok ? "posted" : attempts >= MAX_ATTEMPTS || !row.scheduled ? "failed" : "scheduled";
  await env.WAITLIST_DB.prepare(
    `UPDATE gbp_posts SET status = ?, google_name = ?, google_url = ?, error = ?, attempts = ?, updated_at = ? WHERE id = ?`
  )
    .bind(
      status,
      result.name || "",
      result.url || "",
      result.ok ? "" : cleanText(result.error || "", 300),
      attempts,
      new Date(now).toISOString(),
      row.id
    )
    .run();
  if (status !== "scheduled" && row.repeat) await queueRepeat(env, row, now);
  return { ...row, status, google_url: result.url || "", error: result.ok ? "" : cleanText(result.error || "", 300) };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {Parameters<typeof cleanPostInput>[0]} input @param {number} [now] */
export async function createGbpPost(env, ownerEmail, site, input, now = Date.now()) {
  const cleaned = cleanPostInput(input, now);
  if (cleaned.error) throw new GbpPostError(cleaned.error);
  const { post } = /** @type {{ post: CleanPost }} cleanPostInput returns post on every path that sets no error */ (
    cleaned
  );
  const stamp = new Date(now).toISOString();
  /** @type {GbpPostRow} */
  const row = {
    id: crypto.randomUUID(),
    owner_email: ownerEmail,
    site,
    summary: post.summary,
    action: post.action,
    action_url: post.actionUrl,
    image_url: post.imageUrl,
    topic_json: post.topic.type === "STANDARD" ? "" : JSON.stringify(post.topic),
    publish_at: post.publishAt || stamp,
    status: post.publishAt && Date.parse(post.publishAt) > now + 60_000 ? "scheduled" : "publishing",
    google_name: "",
    google_url: "",
    error: "",
    attempts: 0,
    repeat: post.repeat || "",
    repeat_until: post.repeatUntil || ""
  };
  if (row.status === "publishing" && (await publishingPaused(env, ownerEmail, site))) {
    throw new GbpPostError(PAUSED_NOTE, 409);
  }
  const hold =
    row.status === "publishing" && (await pausedWriteHold(env, BUSINESS_PROFILE.provider, BUSINESS_PROFILE.label));
  if (hold) throw new GbpPostError(hold.error, hold.status);
  await insertRow(env, row, stamp);
  if (row.status === "scheduled") return rowOut(row);
  return rowOut(await publishRow(env, row, now));
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {string} id @param {number} [now] */
export async function cancelGbpPost(env, ownerEmail, site, id, now = Date.now()) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE gbp_posts SET status = 'cancelled', updated_at = ? WHERE id = ? AND owner_email = ? AND site = ? AND status = 'scheduled'`
  )
    .bind(new Date(now).toISOString(), id, ownerEmail, site)
    .run();
  return Number(result?.meta?.changes || 0) > 0;
}

/** @param {Env} env @param {number} [now] */
export async function publishDueGbpPosts(env, now = Date.now()) {
  await env.WAITLIST_DB.prepare(
    `UPDATE gbp_posts SET status = 'scheduled' WHERE status = 'publishing' AND updated_at < ?`
  )
    .bind(new Date(now - STUCK_MS).toISOString())
    .run();
  if (await pausedWriteHold(env, BUSINESS_PROFILE.provider, BUSINESS_PROFILE.label)) return { due: 0, posted: 0 };
  /** @type {D1Result<GbpPostRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM gbp_posts WHERE status = 'scheduled' AND publish_at <= ? ORDER BY publish_at LIMIT ?`
  )
    .bind(new Date(now).toISOString(), DUE_BATCH)
    .all();
  let posted = 0;
  const paused = new Map();
  for (const row of rows.results || []) {
    const key = `${row.owner_email}\n${row.site}`;
    if (!paused.has(key)) paused.set(key, await publishingPaused(env, row.owner_email, row.site));
    if (paused.get(key)) {
      await env.WAITLIST_DB.prepare(
        `UPDATE gbp_posts SET publish_at = ?, error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'`
      )
        .bind(new Date(now + PAUSE_RETRY_MS).toISOString(), PAUSED_NOTE, new Date(now).toISOString(), row.id)
        .run();
      continue;
    }
    const claimed = await env.WAITLIST_DB.prepare(
      `UPDATE gbp_posts SET status = 'publishing', updated_at = ? WHERE id = ? AND status = 'scheduled'`
    )
      .bind(new Date(now).toISOString(), row.id)
      .run();
    if (!Number(claimed?.meta?.changes || 0)) continue;
    const done = await publishRow(env, { ...row, scheduled: true }, now);
    if (done.status === "posted") posted += 1;
  }
  return { due: (rows.results || []).length, posted };
}
