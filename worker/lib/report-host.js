import { secureHeaders } from "./http.js";
import { cleanReportDomain, workerAppHost } from "./text.js";

const CLIENT_PATHS = [
  /^\/r\/[^/]+(\/unlock)?$/,
  /^\/p\/[^/]+$/,
  /^\/intake\/[^/]+$/,
  /^\/portal(\/.*)?$/,
  /^\/email\/client-unsubscribe\/[^/]+$/,
  /^\/\.well-known\/seofixkit-report-domain\.txt$/,
  /^\/brand\/mark\.svg$/,
  /^\/favicon\.ico$/
];

const FORMER_HOST_LINKS = [
  { path: /^\/r\/([^/]+?)(?:\.pdf)?$/, table: "report_share_links" },
  { path: /^\/p\/([^/]+)$/, table: "agency_proposals" },
  { path: /^\/intake\/([^/]+)$/, table: "agency_intake_links" }
];

/** @typedef {{ owner_email: string, revoked_at: string | null }} HostClaim */

/** @param {Env} env @param {string} hostValue @returns {Promise<HostClaim[] | null>} null on our own hosts */
export async function reportHostClaims(env, hostValue) {
  const host = cleanReportDomain(hostValue);
  if (!host || workerAppHost(host, env) || !env.WAITLIST_DB) return null;
  if (host === cleanReportDomain(env.SEOFIXKIT_APP_ORIGIN || "")) return null;
  /** @type {D1Result<HostClaim>} */
  const rows = await env.WAITLIST_DB.prepare(`SELECT owner_email, revoked_at FROM report_domains WHERE domain = ?`)
    .bind(host)
    .all();
  return rows.results.length ? rows.results : null;
}

/** @param {Env} env @param {HostClaim[]} claims @param {string} pathname */
async function formerHostTarget(env, claims, pathname) {
  const owners = new Set(claims.map((claim) => claim.owner_email));
  if (pathname === "/portal" || pathname.startsWith("/portal/")) {
    if (owners.size !== 1) return "";
    const portal = await env.WAITLIST_DB.prepare(`SELECT id FROM agency_portals WHERE owner_email = ?`)
      .bind([...owners][0])
      .first();
    return portal?.id ? `/portal/${portal.id}${pathname.slice("/portal".length)}` : "";
  }
  for (const { path, table } of FORMER_HOST_LINKS) {
    const id = path.exec(pathname)?.[1];
    if (!id) continue;
    const row = await env.WAITLIST_DB.prepare(`SELECT owner_email FROM ${table} WHERE id = ?`).bind(id).first();
    return row && owners.has(String(row.owner_email)) ? pathname : "";
  }
  return "";
}

/** @description Keeps a customer's report domain to client pages, and sends links on a removed domain back to ours.
 * @param {Request} request @param {Env} env @returns {Promise<Response | null>} */
export async function reportHostResponse(request, env) {
  const url = new URL(request.url);
  const claims = await reportHostClaims(env, url.host);
  if (!claims) return null;
  if (!CLIENT_PATHS.some((path) => path.test(url.pathname))) {
    return new Response("Not found.", {
      status: 404,
      headers: secureHeaders({ "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" })
    });
  }
  if (request.method !== "GET" || claims.some((claim) => !claim.revoked_at)) return null;
  const target = await formerHostTarget(env, claims, url.pathname);
  if (!target) return null;
  const origin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  return new Response(null, {
    status: 302,
    headers: secureHeaders({ "cache-control": "no-store", location: `${origin}${target}${url.search}` })
  });
}
