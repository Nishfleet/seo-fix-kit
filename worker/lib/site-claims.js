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
  return /** @type {Promise<Record<string, unknown>>} the row inserted above */ (
    env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(id).first()
  );
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {number} used
 * @param {boolean} unlimited
 * @returns {Promise<number>}
 */
async function siteLimitFor(env, ownerEmail, used, unlimited) {
  if (unlimited) return Number.POSITIVE_INFINITY;
  const agency = await agencyWorkspaceAccessForOwner(env, ownerEmail, { clientSites: used });
  return Number(agency.limits.clientSites || 0);
}

/** @param {number} limit */
const siteLimitMessage = (limit) =>
  `Your plan allows ${limit} sites. Remove one you no longer need, or move to Agency Workspace for more.`;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {unknown} input
 * @param {{ unlimited?: boolean }} [options]
 * @returns {Promise<{ error: string, code?: string } | { row: Record<string, unknown>, created: boolean }>}
 */
async function claimSiteForOwner(env, ownerEmail, input, { unlimited = false } = {}) {
  const { host } = claimHostCheck(input);
  if (!host) return { error: "Enter the domain you want to verify, like example.com." };
  const existing = await findSiteClaim(env, ownerEmail, host);
  if (existing?.id) return { row: existing, created: false };
  const counted = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(DISTINCT host) AS total FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(ownerEmail)
    .first();
  const used = Number(counted?.total || 0);
  const limit = await siteLimitFor(env, ownerEmail, used, unlimited);
  if (used >= limit) return { error: siteLimitMessage(limit), code: "SITE_LIMIT" };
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

const HEADER_CELL = /^(domain|url|website|site|host)s?([ _-]?(name|url|address)s?)?$/i;

/** @param {unknown} text
 * @param {unknown} [hosts]
 * @returns {string[]}
 */
function parseSiteList(text, hosts) {
  const lines = Array.isArray(hosts) ? hosts.map((value) => String(value ?? "")) : String(text || "").split(/\r?\n/);
  const cells = lines.map(firstCell).filter(Boolean);
  if (cells.length && HEADER_CELL.test(cells[0])) cells.shift();
  return cells;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string[]} entries
 * @param {{ unlimited?: boolean }} [options]
 * @returns {Promise<{ results: BulkSiteResult[], summary: Record<string, number>, limit: { sites: number | null, used: number, remaining: number | null } }>}
 */
async function bulkClaimSites(env, ownerEmail, entries, { unlimited = false } = {}) {
  const { results: rows = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(ownerEmail)
    .all();
  const byHost = new Map(rows.map((row) => [String(row.host), row]));
  const limit = await siteLimitFor(env, ownerEmail, byHost.size, unlimited);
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
      results.push({
        input,
        host,
        status: "existing",
        reason: "Already in your sites.",
        row: byHost.get(host) || null
      });
    } else if (used >= limit) {
      seen.add(host);
      results.push({
        input,
        host,
        status: "over_limit",
        reason: siteLimitMessage(limit),
        row: null
      });
    } else {
      seen.add(host);
      used += 1;
      results.push({ input, host, status: "added", reason: "", row: await insertSiteClaim(env, ownerEmail, host) });
    }
  }
  /** @param {string} status */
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
    limit: {
      sites: Number.isFinite(limit) ? limit : null,
      used,
      remaining: Number.isFinite(limit) ? Math.max(0, limit - used) : null
    }
  };
}

export { BULK_SITE_MAX_ROWS, bulkClaimSites, claimSiteForOwner, parseSiteList };
