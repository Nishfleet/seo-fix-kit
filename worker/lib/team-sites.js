import { getPath } from "hono/utils/url";
import { bareSiteHost, canSeeHost } from "../../shared/team-access.js";

/** @typedef {{ allowedHosts?: string[] | null } | null | undefined} SiteScopedAccess An access result; allowedHosts is set when a team member only sees some sites */

const MAX_HOSTS = 200;

const SITE_ERROR = "You don't have access to this site in this workspace. Ask the workspace owner to add it.";

/** @type {[RegExp, string][]} */
const PATH_LOOKUPS = [
  [/^\/api\/reports\/([^/]+)(?:\/|$)/, `SELECT target_host AS host, url FROM audit_reports WHERE id = ? LIMIT 1`],
  [/^\/api\/audit\/schedules\/([^/]+)(?:\/|$)/, `SELECT target_host AS host FROM audit_schedules WHERE id = ? LIMIT 1`],
  [/^\/api\/audit\/jobs\/([^/]+)$/, `SELECT target_host AS host FROM audit_jobs WHERE id = ? LIMIT 1`],
  [
    /^\/api\/report-shares\/([^/]+)$/,
    `SELECT r.target_host AS host, r.url FROM report_share_links s JOIN audit_reports r ON r.id = s.report_id WHERE s.id
      = ? LIMIT 1`
  ],
  [/^\/api\/ai-visibility\/sites\/([^/]+)/, `SELECT target_host AS host FROM ai_visibility_sites WHERE id = ? LIMIT 1`],
  [/^\/api\/fix-connections\/([^/]+)/, `SELECT site_host AS host FROM fix_connections WHERE id = ? LIMIT 1`],
  [/^\/api\/large-crawls\/([^/]+)/, `SELECT target_host AS host FROM large_crawl_jobs WHERE id = ? LIMIT 1`],
  [/^\/api\/agency\/portal-users\/([^/]+)$/, `SELECT host FROM client_portal_users WHERE id = ? LIMIT 1`],
  [/^\/api\/agency\/proposals\/([^/]+)$/, `SELECT host FROM agency_proposals WHERE id = ? LIMIT 1`],
  [/^\/api\/agency\/intake\/([^/]+)$/, `SELECT host FROM agency_intake_submissions WHERE id = ? LIMIT 1`]
];
const PATH_HOSTS = [
  /^\/api\/sites\/([^/]+)(?:\/|$)/,
  /^\/api\/agency\/clients\/([^/]+)(?:\/|$)/,
  /^\/api\/analytics-sources\/([^/]+)$/
];

const HOST_KEYS = ["url", "targetUrl", "target_url", "host", "domain", "site", "siteUrl"];
const REPORT_KEYS = ["reportId", "report_id"];
const LIST_KEYS = ["hosts", "urls"];

/** @param {Env} env @param {string} ownerEmail @param {string} memberEmail @returns {Promise<string[]>} */
async function memberHostsFor(env, ownerEmail, memberEmail) {
  if (!ownerEmail || !memberEmail) return [];
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT host FROM team_member_hosts WHERE owner_email = ? AND member_email = ? ORDER BY host LIMIT ?`
    )
      .bind(ownerEmail, memberEmail, MAX_HOSTS)
      .all();
    return (rows.results || []).map((row) => String(row.host));
  } catch {
    return [];
  }
}

/** @param {Env} env @param {string} ownerEmail */
async function memberHostsByEmail(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT member_email, host FROM team_member_hosts WHERE owner_email = ? ORDER BY host LIMIT 2000`
  )
    .bind(ownerEmail)
    .all();
  const map = new Map();
  for (const row of rows.results || []) map.set(row.member_email, [...(map.get(row.member_email) || []), row.host]);
  return map;
}

/** @param {unknown} hosts @returns {string[]} */
function cleanHostList(hosts) {
  if (!Array.isArray(hosts)) return [];
  return [...new Set(hosts.map((host) => bareSiteHost(host)).filter(Boolean))].slice(0, MAX_HOSTS).sort();
}

/** @param {Env} env @param {string} ownerEmail @param {string} memberEmail @param {unknown} [hosts] */
async function saveMemberHosts(env, ownerEmail, memberEmail, hosts = []) {
  const clean = cleanHostList(hosts);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(`DELETE FROM team_member_hosts WHERE owner_email = ? AND member_email = ?`)
    .bind(ownerEmail, memberEmail)
    .run();
  for (const host of clean) {
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO team_member_hosts (owner_email, member_email, host, created_at) VALUES (?, ?, ?, ?)`
    )
      .bind(ownerEmail, memberEmail, host, now)
      .run();
  }
  return clean;
}

/** @param {Env} env @param {string} ownerEmail */
async function workspaceSiteHosts(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host AS host FROM audit_reports WHERE owner_email = ? AND (expires_at IS NULL OR expires_at > ?)
      UNION SELECT target_host AS host FROM audit_schedules WHERE owner_email = ? AND status = 'active'
      UNION SELECT host FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL LIMIT 1000`
  )
    .bind(ownerEmail, new Date().toISOString(), ownerEmail, ownerEmail)
    .all();
  return cleanHostList((rows.results || []).map((row) => row.host));
}

/** @param {SiteScopedAccess} access @param {string} column */
function hostInClause(access, column) {
  if (!access?.allowedHosts?.length) return { sql: "", binds: [] };
  const hosts = access.allowedHosts.flatMap((host) => [host, `www.${host}`]);
  return { sql: ` AND ${column} IN (SELECT value FROM json_each(?))`, binds: [JSON.stringify(hosts)] };
}

/** @param {SiteScopedAccess} access @param {unknown} host */
const visibleToMember = (access, host) => canSeeHost(access?.allowedHosts, host);

/** @template T @param {SiteScopedAccess} access @param {T[] | undefined} rows @param {(row: T) => unknown} pick the row's host @returns {T[]} */
const filterVisible = (access, rows = [], pick) =>
  access?.allowedHosts?.length ? rows.filter((row) => visibleToMember(access, pick(row))) : rows;

/** @param {Env} env @param {string} sql @param {string} id */
async function lookupHost(env, sql, id) {
  try {
    const row = await env.WAITLIST_DB.prepare(sql).bind(id).first();
    return row ? row.host || row.url || "" : null;
  } catch {
    return null;
  }
}

/** @param {Request} request @returns {Promise<Record<string, unknown> | null>} */
async function requestBody(request) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return null;
  if (!String(request.headers.get("content-type") || "").includes("application/json")) return null;
  try {
    const value = await request.clone().json();
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** @template S @param {S} source @param {(source: S, key: string) => unknown} get */
function candidatesFrom(source, get) {
  /** @type {string[]} */
  const hosts = [];
  /** @type {string[]} */
  const reports = [];
  for (const key of HOST_KEYS) {
    const value = get(source, key);
    if (typeof value === "string" && value.trim()) hosts.push(value);
  }
  for (const key of REPORT_KEYS) {
    const value = get(source, key);
    if (typeof value === "string" && value.trim()) reports.push(value.trim());
  }
  for (const key of LIST_KEYS) {
    const value = get(source, key);
    if (Array.isArray(value)) hosts.push(...value.filter((item) => typeof item === "string").slice(0, 500));
  }
  return { hosts, reports };
}

const WORKSPACE_CONNECTION_WRITES = [
  /^\/api\/(google|github|bing-webmaster|microsoft-ads|openai-ads|callrail)$/,
  /^\/api\/(google|github|microsoft-ads|gohighlevel)\/connect$/,
  /^\/api\/review-sources\/(facebook|trustpilot)(\/connect)?$/
];

const WORKSPACE_CONNECTION_ERROR =
  "Connections are shared by every site in this workspace, so only the owner or an admin for every site can change them.";

/** @param {Request} request @param {Env} env @param {string[] | null | undefined} allowedHosts */
async function siteScopeBlock(request, env, allowedHosts) {
  if (!allowedHosts?.length) return null;
  const url = new URL(request.url);
  const path = getPath(request);
  if (
    !["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase()) &&
    WORKSPACE_CONNECTION_WRITES.some((pattern) => pattern.test(path))
  ) {
    return { ok: false, status: 403, code: "TEAM_WORKSPACE_CONNECTION", error: WORKSPACE_CONNECTION_ERROR };
  }
  /** @type {unknown[]} */
  const hosts = [];
  for (const [pattern, sql] of PATH_LOOKUPS) {
    const match = path.match(pattern);
    if (!match) continue;
    const host = await lookupHost(env, sql, decodeURIComponent(match[1]));
    if (host !== null) hosts.push(host);
  }
  for (const pattern of PATH_HOSTS) {
    const match = path.match(pattern);
    if (match) hosts.push(decodeURIComponent(match[1]));
  }
  const fromQuery = candidatesFrom(url.searchParams, (params, key) => params.get(key));
  const body = await requestBody(request);
  if (body?.allSites || url.searchParams.has("allSites"))
    return { ok: false, status: 403, code: "TEAM_SITE", error: SITE_ERROR };
  const fromBody = body ? candidatesFrom(body, (value, key) => value[key]) : { hosts: [], reports: [] };
  hosts.push(...fromQuery.hosts, ...fromBody.hosts);
  for (const reportId of [...fromQuery.reports, ...fromBody.reports]) {
    const host = await lookupHost(env, PATH_LOOKUPS[0][1], reportId);
    if (host !== null) hosts.push(host);
  }
  const blocked = hosts.some((host) => bareSiteHost(host) && !canSeeHost(allowedHosts, host));
  return blocked ? { ok: false, status: 403, code: "TEAM_SITE", error: SITE_ERROR } : null;
}

export {
  SITE_ERROR,
  cleanHostList,
  filterVisible,
  hostInClause,
  memberHostsByEmail,
  memberHostsFor,
  saveMemberHosts,
  siteScopeBlock,
  visibleToMember,
  workspaceSiteHosts
};
