import { normalizeEmail } from "./text.js";

export async function contentPolicyFor(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ targetHost
) {
  const owner = normalizeEmail(ownerEmail || "");
  const host = String(targetHost || "").toLowerCase();
  if (!owner || !host) return "";
  try {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT rules_text FROM content_policies WHERE owner_email = ? AND target_host = ? LIMIT 1`
    )
      .bind(owner, host)
      .first();
    return String(row?.rules_text || "");
  } catch {
    return "";
  }
}

export async function saveContentPolicy(
  /** @type {Env} */ env,
  /** @type {{ ownerEmail: string, targetHost: string, rulesText: string, byEmail?: string }} */ {
    ownerEmail,
    targetHost,
    rulesText,
    byEmail
  }
) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO content_policies (owner_email, target_host, rules_text, updated_by_email, updated_at) VALUES
      (?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host) DO UPDATE SET rules_text = excluded.rules_text,
      updated_by_email = excluded.updated_by_email, updated_at = excluded.updated_at`
  )
    .bind(
      normalizeEmail(ownerEmail),
      String(targetHost).toLowerCase(),
      rulesText,
      normalizeEmail(byEmail || "") || null,
      new Date().toISOString()
    )
    .run();
}
