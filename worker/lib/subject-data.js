import { deleteAccount } from "./account-deletion.js";
import { normalizeEmail } from "./text.js";

const EMAIL_COLUMN = /(^|_)email$/i;
const SECRET_COLUMN = /token|secret|hash|password|cookie|signature|credential|_key$|^key$/i;
const SKIP_TABLE = /^(sqlite_|_cf_|d1_)/;
const ROW_LIMIT = 1000;
const ERASE_WITHOUT_ACCOUNT = [
  ["support_messages", "email"],
  ["widget_leads", "email"],
  ["waitlist_leads", "email"],
  ["referral_discounts", "referred_email"]
];

/** @typedef {Awaited<ReturnType<typeof deleteAccount>>} AccountDeletion */

/** @param {unknown} name */
const quoted = (name) => `"${String(name).replaceAll('"', '""')}"`;

/** @param {D1Database} db */
async function emailColumnsByTable(db) {
  /** @type {D1Result<{ name: string }>} */
  const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  /** @type {{ name: string, columns: string[] }[]} */
  const found = [];
  for (const { name } of tables.results || []) {
    if (SKIP_TABLE.test(name)) continue;
    /** @type {D1Result<{ name: string }>} */
    const info = await db.prepare(`PRAGMA table_info(${quoted(name)})`).all();
    const columns = (info.results || []).map((column) => column.name).filter((column) => EMAIL_COLUMN.test(column));
    if (columns.length) found.push({ name, columns });
  }
  return found;
}

/** @param {Env} env @param {unknown} rawEmail @param {string} [now] */
async function exportSubjectData(env, rawEmail, now = new Date().toISOString()) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const db = env.WAITLIST_DB;
  /** @type {Record<string, Record<string, unknown>[]>} */
  const tables = {};
  /** @type {string[]} */
  const truncated = [];
  for (const { name, columns } of await emailColumnsByTable(db)) {
    const where = columns.map((column) => `lower(${quoted(column)}) = ?`).join(" OR ");
    /** @type {D1Result<Record<string, unknown>>} */
    const rows = await db
      .prepare(`SELECT * FROM ${quoted(name)} WHERE ${where} LIMIT ?`)
      .bind(...columns.map(() => email), ROW_LIMIT + 1)
      .all();
    const results = rows.results || [];
    if (!results.length) continue;
    if (results.length > ROW_LIMIT) truncated.push(name);
    tables[name] = results
      .slice(0, ROW_LIMIT)
      .map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [key, SECRET_COLUMN.test(key) && value ? "[withheld]" : value])
        )
      );
  }
  return {
    exportedAt: now,
    subject: email,
    note: "Every row that names this email address, in any role: account owner, waitlist, support chat, audit-widget lead, teammate, referral or notification. Secrets are withheld.",
    truncated,
    tables
  };
}

/** @param {D1Database} db @param {string} email */
async function hasAccount(db, email) {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM beta_sessions WHERE owner_email = ?) + (SELECT COUNT(*) FROM audit_reports WHERE
        owner_email = ?) + (SELECT COUNT(*) FROM fix_requests WHERE owner_email = ?) + (SELECT COUNT(*) FROM
        offer_entitlements WHERE owner_email = ?) + (SELECT COUNT(*) FROM site_claims WHERE owner_email = ?) AS count`
    )
    .bind(email, email, email, email, email)
    .first();
  return Number(row?.count || 0) > 0;
}

/** @param {Env} env @param {unknown} rawEmail @param {{ actor?: string }} [options]
 * @returns {Promise<Extract<AccountDeletion, { ok: false }> | { ok: true, account: boolean, deletionId: string, removed: Record<string, number> }>} */
async function eraseSubjectData(env, rawEmail, { actor = "admin" } = {}) {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, blockers: ["invalid_email"] };
  const db = env.WAITLIST_DB;
  let account = null;
  if (await hasAccount(db, email)) {
    account = await deleteAccount(env, email, { actor });
    if (!account.ok) return account;
  }
  /** @type {Record<string, number>} */
  const removed = {};
  for (const [table, column] of ERASE_WITHOUT_ACCOUNT) {
    const result = await db
      .prepare(`DELETE FROM ${quoted(table)} WHERE lower(${quoted(column)}) = ?`)
      .bind(email)
      .run();
    removed[table] = Number(result?.meta?.changes || 0);
  }
  return { ok: true, account: Boolean(account), deletionId: account?.deletionId || "", removed };
}

export { eraseSubjectData, exportSubjectData };
