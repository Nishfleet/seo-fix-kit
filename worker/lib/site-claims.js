import { agencyWorkspaceAccessForOwner } from "./offers.js";
import { randomToken } from "./security.js";
import { claimHostCheck } from "./text.js";

const BULK_SITE_MAX_ROWS = 200;

/** @typedef {{ input: string, host: string, status: "added" | "existing" | "duplicate" | "invalid" | "over_limit", reason: string, row: Record<string, unknown> | null }} BulkSiteResult */

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host
 * @returns {Promise<Record<string, unknown> | null>}
 */
const findSiteClaim = (env, ownerEmail, host) =>
  env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND host = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT
      1`
  )
    .bind(ownerEmail, host)
    .first();

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host
 * @returns {Promise<Record<string, unknown>>}
 */
async function insertSiteClaim(env, ownerEmail, host) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_claims (id, owner_email, host, verification_token, status, verification_method, created_at,
      updated_at, verified_at, last_checked_at, revoked_at) VALUES (?, ?, ?, ?, 'pending', NULL, ?, ?, NULL, NULL,
      NULL)`
  )
    .bind(id, ownerEmail, host, `sfk-${randomToken()}`, now, now)
    .run();
  return env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(id).first();
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {unknown} input
 * @returns {Promise<{ error: string } | { row: Record<string, unknown>, created: boolean }>}
 */
async function claimSiteForOwner(env, ownerEmail, input) {
  const { host } = claimHostCheck(input);
  if (!host) return { error: "Enter the domain you want to verify, like example.com." };
  const existing = await findSiteClaim(env, ownerEmail, host);
  if (existing?.id) return { row: existing, created: false };
  return { row: await insertSiteClaim(env, ownerEmail, host), created: true };
}

/** @param {string} line
 * @returns {string}
 */
const firstCell = (line) =>
  String(line.split(/[,;\t]/)[0] || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();

/** @param {unknown} text
 * @param {unknown} [hosts]
 * @returns {string[]}
 */
function parseSiteList(text, hosts) {
  const lines = Array.isArray(hosts) ? hosts.map((value) => String(value ?? "")) : String(text || "").split(/\r?\n/);
  const cells = lines.map(firstCell).filter(Boolean);
  if (cells.length && !cells[0].includes(".") && /^[a-z][a-z _-]*$/i.test(cells[0])) cells.shift();
  return cells;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string[]} entries
 * @param {{ unlimited?: boolean }} [options]
 * @returns {Promise<{ results: BulkSiteResult[], summary: Record<string, number>, limit: { sites: number, used: number, remaining: number } }>}
 */
async function bulkClaimSites(env, ownerEmail, entries, { unlimited = false } = {}) {
  const { results: rows = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(ownerEmail)
    .all();
  const byHost = new Map(rows.map((row) => [String(row.host), row]));
  const agency = await agencyWorkspaceAccessForOwner(env, ownerEmail, { clientSites: byHost.size });
  const limit = unlimited ? BULK_SITE_MAX_ROWS + byHost.size : Number(agency.limits.clientSites || 0);
  let used = byHost.size;
  const seen = new Set();
  /** @type {BulkSiteResult[]} */
  const results = [];
  for (const input of entries) {
    const { host, error } = claimHostCheck(input);
    if (!host) results.push({ input, host: "", status: "invalid", reason: error, row: null });
    else if (seen.has(host))
      results.push({ input, host, status: "duplicate", reason: "Listed more than once.", row: null });
    else if (byHost.has(host)) {
      seen.add(host);
      results.push({ input, host, status: "existing", reason: "Already in your sites.", row: byHost.get(host) });
    } else if (used >= limit) {
      seen.add(host);
      results.push({
        input,
        host,
        status: "over_limit",
        reason: `Your plan allows ${limit} sites.`,
        row: null
      });
    } else {
      seen.add(host);
      used += 1;
      results.push({ input, host, status: "added", reason: "", row: await insertSiteClaim(env, ownerEmail, host) });
    }
  }
  const count = (status) => results.filter((result) => result.status === status).length;
  return {
    results,
    summary: {
      added: count("added"),
      existing: count("existing"),
      duplicate: count("duplicate"),
      invalid: count("invalid"),
      overLimit: count("over_limit")
    },
    limit: { sites: limit, used, remaining: Math.max(0, limit - used) }
  };
}

export { BULK_SITE_MAX_ROWS, bulkClaimSites, claimSiteForOwner, parseSiteList };
