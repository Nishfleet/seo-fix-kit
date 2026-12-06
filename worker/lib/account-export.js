import { normalizeEmail } from "./text.js";

const OWNER_COLUMNS = ["owner_email", "email", "user_email", "member_email"];
const CHILD_TABLES = {
  agent_desk_questions: "target_host IN (SELECT target_host FROM agent_desks WHERE lower(owner_email) = ?)",
  post_stack_posts: "stack_id IN (SELECT id FROM post_stacks WHERE lower(owner_email) = ?)"
};
const SECRET_COLUMN = /token|secret|hash|password|cookie|signature|credential|_key$|^key$|^auth$|^p256dh$/i;
const SKIP_TABLE = /^(sqlite_|_cf_|d1_)/;
const ROW_LIMIT = 1000;

const quoted = (name) => `"${String(name).replaceAll('"', '""')}"`;

export async function exportAccountData(env, ownerEmail, now = new Date().toISOString()) {
  const email = normalizeEmail(ownerEmail);
  const db = env.WAITLIST_DB;
  const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  const data = {};
  const truncated = [];
  for (const { name } of tables.results || []) {
    if (SKIP_TABLE.test(name)) continue;
    const info = await db.prepare(`PRAGMA table_info(${quoted(name)})`).all();
    const columns = (info.results || []).map((column) => column.name);
    const ownerColumns = OWNER_COLUMNS.filter((column) => columns.includes(column));
    const where = ownerColumns.length
      ? ownerColumns.map((column) => `lower(${quoted(column)}) = ?`).join(" OR ")
      : CHILD_TABLES[name];
    if (!where) continue;
    const bindings = ownerColumns.length ? ownerColumns.map(() => email) : [email];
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
  return {
    exportedAt: now,
    account: email,
    note: "Every row stored under your email. Sign-in tokens, key hashes and other secrets are withheld. Full report files open from your dashboard.",
    truncated,
    tables: data
  };
}
