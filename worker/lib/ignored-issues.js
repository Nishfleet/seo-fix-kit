import { cleanText, normalizeEmail } from "./text.js";

export async function ignoreRulesFor(env, ownerEmail, targetHost) {
  const owner = normalizeEmail(ownerEmail || "");
  const host = String(targetHost || "").toLowerCase();
  if (!owner || !host) return [];
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT pattern, page_url, note FROM ignored_issues WHERE owner_email = ? AND target_host = ? ORDER BY created_at
        ASC LIMIT 500`
    )
      .bind(owner, host)
      .all();
    return (rows.results || []).map((row) => ({
      pattern: row.pattern,
      pageUrl: row.page_url || "",
      note: row.note || ""
    }));
  } catch {
    return [];
  }
}

export async function saveIgnoreRule(env, { ownerEmail, targetHost, rule, byEmail }) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO ignored_issues (owner_email, target_host, pattern, page_url, note, created_by_email, created_at) VALUES
      (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host, pattern, page_url) DO UPDATE SET note = excluded.note`
  )
    .bind(
      normalizeEmail(ownerEmail),
      String(targetHost).toLowerCase(),
      cleanText(rule.pattern, 300),
      String(rule.pageUrl || "").slice(0, 2000),
      cleanText(rule.note || "", 300),
      normalizeEmail(byEmail || "") || null,
      new Date().toISOString()
    )
    .run();
}

export async function deleteIgnoreRule(env, { ownerEmail, targetHost, pattern, pageUrl }) {
  const result = await env.WAITLIST_DB.prepare(
    `DELETE FROM ignored_issues WHERE owner_email = ? AND target_host = ? AND pattern = ? AND page_url = ?`
  )
    .bind(normalizeEmail(ownerEmail), String(targetHost).toLowerCase(), String(pattern || ""), String(pageUrl || ""))
    .run();
  return Number(result?.meta?.changes || 0);
}
