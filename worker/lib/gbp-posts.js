import { cleanPostInput, localPostBody } from "../../shared/gbp-posts.js";
import { publishBusinessPost } from "./google.js";
import { cleanText, parseJson } from "./text.js";

const DUE_BATCH = 20;
const MAX_ATTEMPTS = 3;
const LIST_LIMIT = 50;
const STUCK_MS = 15 * 60_000;

export class GbpPostError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function rowOut(row) {
  return {
    id: row.id,
    summary: row.summary,
    action: row.action,
    actionUrl: row.action_url,
    imageUrl: row.image_url,
    topic: parseJson(row.topic_json, null) || { type: "STANDARD" },
    publishAt: row.publish_at,
    status: row.status,
    url: row.google_url,
    error: row.error
  };
}

export async function listGbpPosts(env, ownerEmail, site) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM gbp_posts WHERE owner_email = ? AND site = ? ORDER BY publish_at DESC LIMIT ?`
  )
    .bind(ownerEmail, site, LIST_LIMIT)
    .all();
  return (rows.results || []).map(rowOut);
}

async function publishRow(env, row, now) {
  const post = {
    summary: row.summary,
    action: row.action,
    actionUrl: row.action_url,
    imageUrl: row.image_url,
    topic: parseJson(row.topic_json, null)
  };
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
  return { ...row, status, google_url: result.url || "", error: result.ok ? "" : cleanText(result.error || "", 300) };
}

export async function createGbpPost(env, ownerEmail, site, input, now = Date.now()) {
  const cleaned = cleanPostInput(input, now);
  if (cleaned.error) throw new GbpPostError(cleaned.error);
  const { post } = cleaned;
  const stamp = new Date(now).toISOString();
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
    attempts: 0
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO gbp_posts (id, owner_email, site, summary, action, action_url, image_url, topic_json, publish_at,
      status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      ownerEmail,
      site,
      row.summary,
      row.action,
      row.action_url,
      row.image_url,
      row.topic_json,
      row.publish_at,
      row.status,
      stamp,
      stamp
    )
    .run();
  if (row.status === "scheduled") return rowOut(row);
  return rowOut(await publishRow(env, row, now));
}

export async function cancelGbpPost(env, ownerEmail, site, id, now = Date.now()) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE gbp_posts SET status = 'cancelled', updated_at = ? WHERE id = ? AND owner_email = ? AND site = ? AND status = 'scheduled'`
  )
    .bind(new Date(now).toISOString(), id, ownerEmail, site)
    .run();
  return Number(result?.meta?.changes || 0) > 0;
}

export async function publishDueGbpPosts(env, now = Date.now()) {
  await env.WAITLIST_DB.prepare(
    `UPDATE gbp_posts SET status = 'scheduled' WHERE status = 'publishing' AND updated_at < ?`
  )
    .bind(new Date(now - STUCK_MS).toISOString())
    .run();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM gbp_posts WHERE status = 'scheduled' AND publish_at <= ? ORDER BY publish_at LIMIT ?`
  )
    .bind(new Date(now).toISOString(), DUE_BATCH)
    .all();
  let posted = 0;
  for (const row of rows.results || []) {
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
