import { betaAccessResponse, betaAccessStatus, revokeOwnedRoute } from "../../lib/auth.js";
import { json, jsonNoStore, secureHeaders } from "../../lib/http.js";
import { agencyWorkspaceAccessForOwner } from "../../lib/offers.js";
import { hasAgencyExtras, paidFeatureLockedResponse } from "../../lib/paid-features.js";
import {
  cleanReportDomain,
  isSafeUuid,
  normalizeDnsHost,
  normalizeDnsTxt,
  randomHex,
  workerAppHost
} from "../../lib/text.js";
import { parseJsonBody } from "../../lib/validation.js";
import { dnsRecordCheck } from "../access.js";
import { ReportDomainBody } from "./bodies.js";
import { reportDomainsEnabled } from "./common.js";

/** @typedef {{ id: string, owner_email: string, domain: string, verification_token: string, status: string, created_at: string, updated_at: string, verified_at: string | null, last_checked_at: string | null, last_error: string | null, revoked_at: string | null }} ReportDomainRow A report_domains row */

/** @param {Request} request @param {Env} env */
export async function listReportDomains(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  /** @type {D1Result<ReportDomainRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM report_domains WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 20`
  )
    .bind(access.ownerEmail)
    .all();
  return jsonNoStore({
    ok: true,
    enabled: reportDomainsEnabled(env),
    domains: rows.results.map((row) => reportDomainResponse(row, env))
  });
}

/** @param {Request} request @param {Env} env */
export async function createReportDomain(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!reportDomainsEnabled(env))
    return jsonNoStore({ error: "Custom report domains are not set up on this server yet." }, 503);
  if (!(await hasAgencyExtras(env, access.ownerEmail, access))) return paidFeatureLockedResponse();
  const parsed = await parseJsonBody(request, ReportDomainBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const domainName = cleanReportDomain(parsed.data.domain);
  if (!domainName) return jsonNoStore({ error: "Enter a valid report subdomain, like reports.example.com." }, 400);
  if (workerAppHost(domainName, env)) {
    return jsonNoStore(
      { error: "Use a subdomain on a domain you own, like reports.example.com. SEO Fix Kit hostnames cannot be used." },
      400
    );
  }

  /** @type {ReportDomainRow | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT * FROM report_domains WHERE domain = ? AND revoked_at IS NULL LIMIT 1`
  )
    .bind(domainName)
    .first();
  if (existing?.id && existing.owner_email !== access.ownerEmail) {
    return jsonNoStore(
      {
        error:
          "That domain is already connected to another workspace. Remove it there first, or use a different subdomain."
      },
      409
    );
  }
  if (existing?.id) return jsonNoStore({ ok: true, domain: reportDomainResponse(existing, env) });

  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM report_domains WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(access.ownerEmail)
    .first();
  const activeDomains = Number(count?.count || 0);
  const agencyWorkspace = await agencyWorkspaceAccessForOwner(env, access.ownerEmail, { reportDomains: activeDomains });
  if (activeDomains >= agencyWorkspace.limits.reportDomains) {
    return jsonNoStore(
      {
        error: `This workspace already has ${agencyWorkspace.limits.reportDomains} active report domain.`,
        code: "AGENCY_REPORT_DOMAIN_LIMIT",
        agencyWorkspace
      },
      429
    );
  }

  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    owner_email: access.ownerEmail,
    domain: domainName,
    verification_token: `sfk-report-domain=${randomHex(24)}`,
    status: "pending",
    created_at: now,
    updated_at: now,
    verified_at: "",
    last_checked_at: "",
    last_error: "",
    revoked_at: ""
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_domains (id, owner_email, domain, verification_token, status, created_at, updated_at,
      verified_at, last_checked_at, last_error, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      row.owner_email,
      row.domain,
      row.verification_token,
      row.status,
      row.created_at,
      row.updated_at,
      null,
      null,
      null,
      null
    )
    .run();
  return jsonNoStore({ ok: true, domain: reportDomainResponse(row, env) }, 201);
}

/** @param {Request} request @param {Env} env */
export async function verifyReportDomain(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!reportDomainsEnabled(env))
    return jsonNoStore({ error: "Custom report domains are not set up on this server yet." }, 503);
  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice("/api/report-domains/".length, -"/verify".length));
  if (!isSafeUuid(id)) return json({ error: "Report domain not found." }, 404);
  /** @type {ReportDomainRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM report_domains WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return json({ error: "Report domain not found." }, 404);
  if (workerAppHost(row.domain, env)) {
    return jsonNoStore(
      { error: "Use a subdomain on a domain you own, like reports.example.com. SEO Fix Kit hostnames cannot be used." },
      400
    );
  }

  const result = await verifyReportDomainChallenge(row, env);
  const now = new Date().toISOString();
  if (!result.ok) {
    await env.WAITLIST_DB.prepare(
      `UPDATE report_domains SET last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`
    )
      .bind(now, result.error, now, id)
      .run();
    return jsonNoStore(
      {
        ok: false,
        error: result.error,
        domain: reportDomainResponse({ ...row, last_checked_at: now, last_error: result.error, updated_at: now }, env)
      },
      400
    );
  }

  await env.WAITLIST_DB.prepare(
    `UPDATE report_domains SET status = 'verified', verified_at = COALESCE(verified_at, ?), last_checked_at = ?,
      last_error = NULL, updated_at = ? WHERE id = ?`
  )
    .bind(now, now, now, id)
    .run();
  return jsonNoStore({
    ok: true,
    verified: true,
    domain: reportDomainResponse(
      {
        ...row,
        status: "verified",
        verified_at: row.verified_at || now,
        last_checked_at: now,
        last_error: "",
        updated_at: now
      },
      env
    )
  });
}

export const revokeReportDomain = revokeOwnedRoute(
  "/api/report-domains/",
  "report_domains",
  "Report domain not found.",
  {
    live: "revoked_at IS NULL"
  }
);

/** @param {Request} request @param {Env} env */
export async function getReportDomainChallenge(request, env) {
  const domain = await reportDomainForHost(env, new URL(request.url).host);
  if (!domain?.id) {
    return new Response("Report domain challenge not found.", {
      status: 404,
      headers: secureHeaders({ "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" })
    });
  }
  return new Response(domain.verification_token || "", {
    headers: secureHeaders({ "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" })
  });
}

/** @param {Partial<ReportDomainRow>} [row]
 * @param {Partial<Env>} [env] */
export function reportDomainResponse(row = {}, env = {}) {
  const dnsName = reportDomainDnsName(row.domain || "");
  const cnameTarget = cleanReportDomain(env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET || "") || "";
  return {
    id: row.id || "",
    domain: row.domain || "",
    status: row.status || "pending",
    verificationToken: row.verification_token || "",
    verificationMethod: "dns_txt",
    verificationPath: "",
    verificationUrl: "",
    dnsName,
    dnsType: "TXT",
    dnsValue: row.verification_token || "",
    cnameTarget,
    shareOrigin: row.status === "verified" && row.domain ? `https://${row.domain}` : "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    verifiedAt: row.verified_at || "",
    lastCheckedAt: row.last_checked_at || "",
    lastError: row.last_error || ""
  };
}

/** @param {Partial<ReportDomainRow>} [row]
 * @param {Partial<Env>} [env] */
export async function verifyReportDomainChallenge(row = {}, env = {}) {
  const ownership = await verifyReportDomainTxt(row.domain || "", row.verification_token || "");
  if (!ownership.ok) return ownership;
  return verifyReportDomainCname(row.domain || "", env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET || "");
}

export async function verifyReportDomainTxt(domain = "", token = "") {
  const dnsName = reportDomainDnsName(domain);
  if (!token || !dnsName) return { ok: false, error: "Custom domain verification is not set up on this server yet." };
  return dnsRecordCheck(dnsName, "TXT", (data) => normalizeDnsTxt(data).includes(token));
}

export async function verifyReportDomainCname(domain = "", cnameTarget = "") {
  const domainName = cleanReportDomain(domain);
  const expected = cleanReportDomain(cnameTarget);
  if (!domainName || !expected) return { ok: false, error: "Custom domain routing is not set up on this server yet." };
  return dnsRecordCheck(domainName, "CNAME", (data) => normalizeDnsHost(data) === expected);
}

export function reportDomainDnsName(domain = "") {
  const clean = cleanReportDomain(domain);
  return clean ? `_seofixkit-report-domain.${clean}` : "";
}

/** @param {Env} env
 * @param {string} hostValue */
export async function reportDomainForHost(env, hostValue, { verifiedOnly = false } = {}) {
  const host = cleanReportDomain(hostValue);
  if (!host) return null;
  const statusClause = verifiedOnly ? "status = 'verified'" : "status IN ('pending', 'verified')";
  /** @type {ReportDomainRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM report_domains WHERE domain = ? AND ${statusClause} AND revoked_at IS NULL LIMIT 1`
  )
    .bind(host)
    .first();
  return row?.id ? row : null;
}

/** @param {Env} env
 * @param {Request} request
 * @param {{ owner_email?: unknown } | null} share */
export async function clientReportHostAccess(env, request, share) {
  const host = cleanReportDomain(new URL(request.url).host);
  if (!host || workerAppHost(host, env)) return { ok: true };
  const domain = await reportDomainForHost(env, host, { verifiedOnly: true });
  if (!domain) return { ok: false, error: "This report domain is not verified yet." };
  if (!(await hasAgencyExtras(env, domain.owner_email)))
    return { ok: false, error: "This report domain is no longer active. Ask the sender for a new link." };
  if (share && domain.owner_email !== share.owner_email)
    return {
      ok: false,
      domain,
      error: "This report link was not found on this domain. Ask the sender for a new link."
    };
  return { ok: true, domain };
}
