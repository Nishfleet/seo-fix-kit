import { cleanText, normalizeEmail } from "./text.js";
import { ruleIdFor } from "../../shared/rule-ids.js";

/** @description Gives rules saved before rule ids existed their id, once, so they keep matching when the check is
 * reworded. Best effort: a rule without an id still matches through its title pattern. */
async function backfillRuleIds(env, owner, host, rows) {
  const missing = rows.filter((row) => !row.rule_id && ruleIdFor(row.pattern));
  if (!missing.length) return;
  await env.WAITLIST_DB.batch(
    missing.map((row) =>
      env.WAITLIST_DB.prepare(
        `UPDATE ignored_issues SET rule_id = ? WHERE owner_email = ? AND target_host = ? AND pattern = ? AND page_url = ?
          AND rule_id = ''`
      ).bind(ruleIdFor(row.pattern), owner, host, row.pattern, row.page_url || "")
    )
  ).catch(() => {});
}

export async function ignoreRulesFor(env, ownerEmail, targetHost) {
  const owner = normalizeEmail(ownerEmail || "");
  const host = String(targetHost || "").toLowerCase();
  if (!owner || !host) return [];
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT pattern, page_url, note, rule_id FROM ignored_issues WHERE owner_email = ? AND target_host = ? ORDER BY
        created_at ASC LIMIT 500`
    )
      .bind(owner, host)
      .all();
    const results = rows.results || [];
    await backfillRuleIds(env, owner, host, results);
    return results.map((row) => ({
      ruleId: row.rule_id || ruleIdFor(row.pattern),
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
    `INSERT INTO ignored_issues (owner_email, target_host, pattern, page_url, note, created_by_email, created_at, rule_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host, pattern, page_url) DO UPDATE SET note =
      excluded.note, rule_id = excluded.rule_id`
  )
    .bind(
      normalizeEmail(ownerEmail),
      String(targetHost).toLowerCase(),
      cleanText(rule.pattern, 300),
      String(rule.pageUrl || "").slice(0, 2000),
      cleanText(rule.note || "", 300),
      normalizeEmail(byEmail || "") || null,
      new Date().toISOString(),
      String(rule.ruleId || "").slice(0, 120)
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
