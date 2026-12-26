import {
  contentBriefKey,
  readBriefDraft,
  readBriefIndex,
  readDraftHistory,
  readDraftVersionBody,
  readJson
} from "./content-briefs.js";
import { normalizeEmail } from "./text.js";

const OWNER_COLUMNS = ["owner_email", "email", "user_email", "member_email"];
const CHILD_TABLES = {
  agent_desk_questions: "target_host IN (SELECT target_host FROM agent_desks WHERE lower(owner_email) = ?)",
  post_stack_posts: "stack_id IN (SELECT id FROM post_stacks WHERE lower(owner_email) = ?)"
};
const SECRET_COLUMN = /token|secret|hash|password|cookie|signature|credential|_key$|^key$|^auth$|^p256dh$/i;
const SKIP_TABLE = /^(sqlite_|_cf_|d1_)/;
const ROW_LIMIT = 1000;
const BRIEF_VERSION_BODIES = 5;
const BRIEF_EXPORT_BYTES = 5_000_000;
const BRIEF_EXPORT_READS = 6000;
const DRAFT_UNREADABLE = "We couldn't read this brief's saved text just now. Try again later.";

/** @typedef {{ shared: string | null, draft: unknown, history: any[], customisations?: unknown, error?: string, [field: string]: unknown }} ExportedBrief A brief as the export lists it; history holds scrubbed draft versions (JSON) */

/** @param {unknown} name */
const quoted = (name) => `"${String(name).replaceAll('"', '""')}"`;

/** @param {unknown} value @returns {any} the same JSON value with secret-named keys dropped */
const scrub = (value) =>
  Array.isArray(value)
    ? value.map(scrub)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([key]) => !SECRET_COLUMN.test(key))
            .map(([key, item]) => [key, scrub(item)])
        )
      : value;

/** @param {Env} env @param {string} email @param {{ maxBytes: number, maxReads: number }} limits */
async function exportContentBriefs(env, email, { maxBytes, maxReads }) {
  /** @type {ExportedBrief[]} */
  const briefs = [];
  let bytes = 0;
  let reads = 0;
  let truncated = false;
  /** @param {unknown} value */
  const fits = (value) => {
    const size = value ? JSON.stringify(value).length : 0;
    if (truncated || bytes + size > maxBytes) return !(truncated = true);
    bytes += size;
    return true;
  };
  /** @template T @param {() => Promise<T>} load @returns {Promise<T> | null} */
  const read = (load) => {
    if (truncated || reads >= maxReads) {
      truncated = true;
      return null;
    }
    reads += 1;
    return load();
  };
  let index;
  try {
    index = await read(() => readBriefIndex(env, email));
  } catch {
    return { truncated, briefs, error: "Your content briefs couldn't be read just now. Try again later." };
  }
  for (const { share, ...entry } of index || []) {
    /** @type {ExportedBrief} */
    const brief = { ...scrub(entry), shared: share?.mode || null, draft: null, history: [] };
    briefs.push(brief);
    if (truncated) continue;
    try {
      const unflagged = !entry.draftAt && Boolean(entry.checkedAt);
      if (entry.customised || unflagged) {
        const key = await contentBriefKey(email, entry.id);
        const overrides = (
          await read(
            () => /** @type {Promise<{ overrides?: unknown } | null>} */ (readJson(env, key, { strict: true }))
          )
        )?.overrides;
        if (truncated) continue;
        if ((overrides || entry.customised) && fits(overrides))
          brief.customisations = overrides ? scrub(overrides) : null;
      }
      if (!entry.draftAt && !unflagged) continue;
      const draft = await read(() => readBriefDraft(env, email, entry.id, { strict: true }));
      if (truncated) continue;
      if (!draft && entry.draftAt) brief.error = DRAFT_UNREADABLE;
      if (!draft && unflagged) continue;
      if (!fits(draft)) continue;
      brief.draft = draft && scrub(draft);
      const history = await read(() => readDraftHistory(env, email, entry.id));
      if (truncated) continue;
      brief.history =
        /** @type {Awaited<ReturnType<typeof readDraftHistory>>} read gives null only once truncated, checked above */ (
          history
        ).map(scrub);
      for (const version of brief.history.slice(0, BRIEF_VERSION_BODIES)) {
        const body = await read(() => readDraftVersionBody(env, email, entry.id, version.at));
        if (!fits(body)) break;
        if (body) version.draft = scrub(body);
      }
    } catch {
      brief.error = DRAFT_UNREADABLE;
    }
  }
  return { truncated, briefs };
}

/** @param {Env} env @param {unknown} ownerEmail @param {string} [now] @param {{ briefBytes?: number, briefReads?: number }} [limits] */
export async function exportAccountData(
  env,
  ownerEmail,
  now = new Date().toISOString(),
  { briefBytes = BRIEF_EXPORT_BYTES, briefReads = BRIEF_EXPORT_READS } = {}
) {
  const email = normalizeEmail(ownerEmail);
  const db = env.WAITLIST_DB;
  /** @type {D1Result<{ name: string }>} */
  const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  /** @type {Record<string, Record<string, unknown>[]>} */
  const data = {};
  /** @type {string[]} */
  const truncated = [];
  for (const { name } of tables.results || []) {
    if (SKIP_TABLE.test(name)) continue;
    /** @type {D1Result<{ name: string }>} */
    const info = await db.prepare(`PRAGMA table_info(${quoted(name)})`).all();
    const columns = (info.results || []).map((column) => column.name);
    const ownerColumns = OWNER_COLUMNS.filter((column) => columns.includes(column));
    const where = ownerColumns.length
      ? ownerColumns.map((column) => `lower(${quoted(column)}) = ?`).join(" OR ")
      : CHILD_TABLES[/** @type {keyof typeof CHILD_TABLES} other tables find no entry, as before */ (name)];
    if (!where) continue;
    const bindings = ownerColumns.length ? ownerColumns.map(() => email) : [email];
    /** @type {D1Result<Record<string, unknown>>} */
    const rows = await db
      .prepare(`SELECT * FROM ${quoted(name)} WHERE ${where} LIMIT ?`)
      .bind(...bindings, ROW_LIMIT + 1)
      .all();
    const results = rows.results || [];
    if (!results.length) continue;
    if (results.length > ROW_LIMIT) truncated.push(name);
    data[name] = results
      .slice(0, ROW_LIMIT)
      .map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [key, SECRET_COLUMN.test(key) && value ? "[withheld]" : value])
        )
      );
  }
  const contentBriefs = await exportContentBriefs(env, email, { maxBytes: briefBytes, maxReads: briefReads });
  const missing =
    contentBriefs.error || contentBriefs.briefs.some((brief) => brief.error)
      ? " Some of your content briefs couldn't be read just now, so they're missing or listed without text; download again later to get them."
      : "";
  return {
    exportedAt: now,
    account: email,
    note: `Every row stored under your email, plus your content briefs with your changes to them, their current drafts and draft history. The latest ${BRIEF_VERSION_BODIES} earlier versions of each draft include their text, up to ${BRIEF_EXPORT_BYTES / 1_000_000} MB of draft text in all; past that, or in a very large account, briefs are listed without text. Sign-in tokens, share links, key hashes and other secrets are withheld. Full report files open from your dashboard.${missing}`,
    truncated,
    tables: data,
    contentBriefs
  };
}
