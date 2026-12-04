import { normalizeEmail } from "./text.js";

const OWNER_COLUMNS = ["owner_email", "email"];
const SECRET_COLUMN = /token|secret|hash|password|cookie|signature|credential|_key$|^key$/i;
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
    const ownerColumn = OWNER_COLUMNS.find((column) => columns.includes(column));
    if (!ownerColumn) continue;
    const rows = await db
      .prepare(`SELECT * FROM ${quoted(name)} WHERE lower(${quoted(ownerColumn)}) = ? LIMIT ?`)
      .bind(email, ROW_LIMIT + 1)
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
