import {
  DO_NOT_CONTACT_LIMIT,
  DO_NOT_CONTACT_REASONS,
  RECENT_CONTACT_DAYS,
  doNotContactEntry,
  doNotContactKeys,
  parseDoNotContact
} from "../../shared/do-not-contact.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { cleanText } from "../../shared/text.js";

/** @typedef {import("../../shared/do-not-contact.js").DoNotContactEntry} DoNotContactEntry */
/** @typedef {{ entry: string, kind: string, reason: string, source_site: string | null, note: string | null, created_at: string }} DoNotContactRow An outreach_do_not_contact row */
/** @typedef {{ reason?: string, site?: unknown, note?: unknown, now?: string }} AddOptions */

/** @type {Readonly<Record<string, string>>} */
const REASON_LABELS = DO_NOT_CONTACT_REASONS;

export const DO_NOT_CONTACT_STOP = "On your do-not-contact list, so it was not sent.";
const DAY_MS = 86_400_000;
const CHUNK = 50;

/** @param {DoNotContactRow} row */
const view = (row) => ({
  entry: row.entry,
  kind: row.kind,
  reason: row.reason,
  reasonLabel: REASON_LABELS[row.reason] || row.reason,
  sourceSite: row.source_site || "",
  note: row.note || "",
  createdAt: row.created_at
});

/** @param {Env} env @param {D1PreparedStatement[]} statements */
async function inChunks(env, statements) {
  let changes = 0;
  for (let index = 0; index < statements.length; index += CHUNK) {
    for (const result of await env.WAITLIST_DB.batch(statements.slice(index, index + CHUNK)))
      changes += Number(result?.meta?.changes || 0);
  }
  return changes;
}

/** @param {Env} env @param {string} ownerEmail */
export async function listDoNotContact(env, ownerEmail) {
  /** @type {D1Result<DoNotContactRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT entry, kind, reason, source_site, note, created_at FROM outreach_do_not_contact WHERE owner_email = ?
      ORDER BY created_at DESC, entry ASC LIMIT ?`
  )
    .bind(ownerEmail, DO_NOT_CONTACT_LIMIT)
    .all();
  return (rows.results || []).map((row) => view(row));
}

/** @param {Env} env @param {string} ownerEmail @param {DoNotContactEntry} entry */
function stopFollowUps(env, ownerEmail, entry) {
  if (entry.kind === "email") {
    return env.WAITLIST_DB.prepare(
      `UPDATE outreach_messages SET status = 'cancelled', error = ? WHERE owner_email = ? AND status = 'scheduled' AND
        lower(to_email) = ?`
    ).bind(DO_NOT_CONTACT_STOP, ownerEmail, entry.entry);
  }
  return env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET status = 'cancelled', error = ? WHERE owner_email = ? AND status = 'scheduled' AND
      (prospect_domain = ? OR lower(to_email) LIKE ? OR lower(to_email) LIKE ?)`
  ).bind(DO_NOT_CONTACT_STOP, ownerEmail, entry.entry, `%@${entry.entry}`, `%.${entry.entry}`);
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} input @param {AddOptions} [options] */
export async function addDoNotContact(
  env,
  ownerEmail,
  input,
  { reason = "manual", site = "", note = "", now = new Date().toISOString() } = {}
) {
  const parsed = parseDoNotContact(input);
  if (!parsed.entries.length) {
    return {
      ok: false,
      status: 400,
      error:
        "Add an email address or a domain, like editor@blog.com or blog.com. Gmail-style domains can't be blocked whole."
    };
  }
  const kept = REASON_LABELS[reason] ? reason : "manual";
  /** @type {{ n: number } | null} */
  const count = await env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS n FROM outreach_do_not_contact WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first();
  const room = Math.max(0, DO_NOT_CONTACT_LIMIT - Number(count?.n || 0));
  const entries = parsed.entries.slice(0, room);
  const full = {
    ok: false,
    status: 409,
    error: `Your do-not-contact list holds up to ${DO_NOT_CONTACT_LIMIT} entries.`
  };
  if (!entries.length) return full;
  const source = registrableDomain(site) || "";
  const text = cleanText(note || "", 200);
  const inserts = entries.map((entry) =>
    env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO outreach_do_not_contact (owner_email, entry, kind, reason, source_site, note, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM outreach_do_not_contact WHERE owner_email = ?) < ?`
    ).bind(ownerEmail, entry.entry, entry.kind, kept, source, text, now, ownerEmail, DO_NOT_CONTACT_LIMIT)
  );
  const added = await inChunks(env, inserts);
  await inChunks(
    env,
    entries.map((entry) => stopFollowUps(env, ownerEmail, entry))
  );
  /** @type {{ n: number } | null} */
  const after = await env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS n FROM outreach_do_not_contact WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first();
  if (!added && Number(after?.n || 0) >= DO_NOT_CONTACT_LIMIT) return full;
  return {
    ok: true,
    added,
    alreadyListed: entries.length - added,
    skipped: parsed.skipped + (parsed.entries.length - entries.length)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} value */
export async function removeDoNotContact(env, ownerEmail, value) {
  const parsed = doNotContactEntry(value);
  if (!parsed) return { ok: false, status: 400, error: "That isn't an email address or a domain." };
  const result = await env.WAITLIST_DB.prepare(
    `DELETE FROM outreach_do_not_contact WHERE owner_email = ? AND entry = ?`
  )
    .bind(ownerEmail, parsed.entry)
    .run();
  return { ok: true, removed: Number(result?.meta?.changes || 0) };
}

/** @param {Env} env @param {string} ownerEmail @param {{ to?: string | null, domain?: string | null }} target */
export async function doNotContactMatch(env, ownerEmail, target) {
  const keys = doNotContactKeys(target);
  if (!keys.length) return null;
  /** @type {DoNotContactRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT entry, kind, reason, source_site, note, created_at FROM outreach_do_not_contact WHERE owner_email = ? AND
      entry IN (${keys.map(() => "?").join(", ")}) ORDER BY kind ASC LIMIT 1`
  )
    .bind(ownerEmail, ...keys)
    .first();
  return row ? view(row) : null;
}

/** @param {Env} env @param {string} ownerEmail */
export async function blockedDomains(env, ownerEmail) {
  /** @type {D1Result<{ entry: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT entry FROM outreach_do_not_contact WHERE owner_email = ? AND kind = 'domain' LIMIT ?`
  )
    .bind(ownerEmail, DO_NOT_CONTACT_LIMIT)
    .all();
  return new Set((rows.results || []).map((row) => row.entry));
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {{ to?: string | null, domain?: string | null }} [target] @param {number} [now] */
export async function contactedElsewhere(env, ownerEmail, site, { to = "", domain = "" } = {}, now = Date.now()) {
  const prospect = registrableDomain(domain);
  const address = String(to || "")
    .trim()
    .toLowerCase();
  if (!prospect && !address) return null;
  /** @type {{ site_domain: string, to_email: string | null, prospect_domain: string, sent_at: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT site_domain, to_email, prospect_domain, sent_at FROM outreach_messages WHERE owner_email = ? AND
      site_domain != ? AND step = 0 AND sent_at >= ? AND (prospect_domain = ? OR lower(to_email) = ?)
      ORDER BY sent_at DESC LIMIT 1`
  )
    .bind(
      ownerEmail,
      site,
      new Date(now - RECENT_CONTACT_DAYS * DAY_MS).toISOString(),
      prospect || "\u0000",
      address || "\u0000"
    )
    .first();
  return row
    ? { site: row.site_domain, to: row.to_email || "", domain: row.prospect_domain, sentAt: row.sent_at }
    : null;
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {number} [now] */
export async function recentlyContactedDomains(env, ownerEmail, site, now = Date.now()) {
  /** @type {D1Result<{ prospect_domain: string, site_domain: string, sent_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT prospect_domain, site_domain, MAX(sent_at) AS sent_at FROM outreach_messages WHERE owner_email = ? AND
      site_domain != ? AND step = 0 AND sent_at >= ? GROUP BY prospect_domain LIMIT 2000`
  )
    .bind(ownerEmail, site, new Date(now - RECENT_CONTACT_DAYS * DAY_MS).toISOString())
    .all();
  return new Map(
    (rows.results || []).map((row) => [row.prospect_domain, { site: row.site_domain, sentAt: row.sent_at }])
  );
}
