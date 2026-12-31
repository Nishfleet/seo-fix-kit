import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../../shared/url-safety.js";
import { dnsRecordCheck } from "../../lib/dns.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { apiProjectResponse, siteClaimResponse, siteVerificationText } from "../../lib/serializers.js";
import { BULK_SITE_MAX_ROWS, bulkClaimSites, claimSiteForOwner, parseSiteList } from "../../lib/site-claims.js";
import { claimHostFromInput, normalizeDnsTxt, isSafeUuid } from "../../lib/text.js";
import { parseJsonBody } from "../../lib/validation.js";
import { filterVisible } from "../../lib/team-sites.js";
import { stopHostWork } from "../../lib/site-lifecycle.js";
import { SiteClaimBody, SiteClaimBulkBody } from "./bodies.js";

/** @typedef {import("../../lib/serializers.js").SiteClaimRow & { id: string, host: string, verification_token: string }} ClaimRow A site_claims row; id, host and verification_token are NOT NULL */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} Fetcher */
/** @typedef {{ fetcher?: Fetcher, privateAddressResolver?: (hostname: string) => boolean | Promise<boolean> }} VerifyOptions */

/** @param {Request} request @param {Env} env */
export async function listSiteClaims(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  /** @type {D1Result<ClaimRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();

  return jsonNoStore({
    ok: true,
    sites: filterVisible(access, rows.results, (row) => row.host).map(siteClaimResponse)
  });
}

/** @param {Request} request @param {Env} env */
export async function createSiteClaim(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, SiteClaimBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claim = await claimSiteForOwner(env, access.ownerEmail, parsed.data.host, {
    unlimited: access.accessMode === "founder-override"
  });
  if ("error" in claim)
    return jsonNoStore({ error: claim.error, ...(claim.code ? { code: claim.code } : {}) }, claim.code ? 402 : 400);
  return jsonNoStore({ ok: true, created: claim.created, site: siteClaimResponse(claim.row) });
}

/** @param {Request} request @param {Env} env */
export async function createSiteClaimsBulk(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, SiteClaimBulkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const entries = parseSiteList(parsed.data.text, parsed.data.hosts);
  if (!entries.length) return jsonNoStore({ error: "Add at least one domain, one per line." }, 400);
  if (entries.length > BULK_SITE_MAX_ROWS)
    return jsonNoStore({ error: `Add up to ${BULK_SITE_MAX_ROWS} domains at a time.` }, 400);
  const outcome = await bulkClaimSites(env, access.ownerEmail, entries, {
    unlimited: access.accessMode === "founder-override"
  });
  return jsonNoStore({
    ok: true,
    results: outcome.results.map(({ row, ...result }) => ({ ...result, site: row ? siteClaimResponse(row) : null })),
    summary: outcome.summary,
    limit: outcome.limit
  });
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} rawHost */
async function removeOwnerSite(env, ownerEmail, rawHost) {
  const host = String(rawHost || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  const now = new Date().toISOString();
  const revoked = await env.WAITLIST_DB.prepare(
    `UPDATE site_claims SET revoked_at = ?, updated_at = ? WHERE owner_email = ? AND host IN (?, ?) AND revoked_at IS NULL`
  )
    .bind(now, now, ownerEmail, host, `www.${host}`)
    .run();
  if (Number(revoked?.meta?.changes || 0) === 0) return null;
  const stopped = await stopHostWork(env, ownerEmail, host, { now });
  return {
    ok: true,
    host,
    stopped: Object.fromEntries(Object.entries(stopped).map(([key, list]) => [key, list.length]))
  };
}

/** @param {Request} request @param {Env} env */
export async function removeSite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const raw = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  const removed = await removeOwnerSite(env, access.ownerEmail, raw);
  if (!removed) return json({ error: "That site was not found." }, 404);
  return jsonNoStore(removed);
}

/** @param {Request} request @param {Env} env */
export async function apiRemoveSite(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.match(/^\/v1\/projects\/([^/]+)$/)?.[1] || "");
  /** @type {{ host: string } | null} */
  const row = isSafeUuid(id)
    ? await env.WAITLIST_DB.prepare(
        `SELECT host FROM site_claims WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
      )
        .bind(id, access.ownerEmail)
        .first()
    : null;
  if (!row?.host) return jsonNoStore({ error: "Site not found." }, 404);
  /** @param {unknown} value */
  const bare = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/[/?#].*$/, "");
  const confirm = new URL(request.url).searchParams.get("confirm_host");
  if (confirm !== null && bare(confirm) !== bare(row.host))
    return jsonNoStore(
      {
        error: `confirm_host doesn't match this site (${row.host}). Confirm the domain and try again.`,
        code: "CONFIRM_MISMATCH"
      },
      409
    );
  const removed = await removeOwnerSite(env, access.ownerEmail, row.host);
  if (!removed) return jsonNoStore({ error: "Site not found." }, 404);
  return jsonNoStore(removed);
}

/** @param {Request} request @param {Env} env */
export async function verifySiteClaim(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, SiteClaimBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claimId = parsed.data.id;
  const host = claimHostFromInput(parsed.data.host);
  /** @type {ClaimRow | null} */
  const row = claimId
    ? await env.WAITLIST_DB.prepare(
        `SELECT * FROM site_claims WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
      )
        .bind(claimId, access.ownerEmail)
        .first()
    : host
      ? await env.WAITLIST_DB.prepare(
          `SELECT * FROM site_claims WHERE host = ? AND owner_email = ? AND revoked_at IS NULL ORDER BY created_at DESC
            LIMIT 1`
        )
          .bind(host, access.ownerEmail)
          .first()
      : null;

  if (!row?.id)
    return jsonNoStore(
      { error: "That site verification was not found. Start verification again from your account." },
      404
    );

  const now = new Date().toISOString();
  if (await checkSiteClaim(env, row, now)) {
    /** @type {ClaimRow | null} */
    const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`)
      .bind(row.id)
      .first();
    if (!updated)
      return jsonNoStore(
        { error: "That site verification was not found. Start verification again from your account." },
        404
      );
    return jsonNoStore({ ok: true, verified: true, site: siteClaimResponse(updated) });
  }

  await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ?, updated_at = ? WHERE id = ?`)
    .bind(now, now, row.id)
    .run();
  /** @type {ClaimRow | null} */
  const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(row.id).first();
  if (!updated)
    return jsonNoStore(
      { error: "That site verification was not found. Start verification again from your account." },
      404
    );
  return jsonNoStore({
    ok: true,
    verified: false,
    site: siteClaimResponse(/** @type {ClaimRow} selected by the id just read */ (updated)),
    message:
      "We couldn’t find the tag, DNS record or file yet. Leave it in place: we keep checking every 15 minutes for a week and verify the site as soon as it shows up."
  });
}

/** @param {Request} request @param {Env} env */
export async function apiVerifySite(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.match(/^\/v1\/projects\/([^/]+)\/verify$/)?.[1] || "");
  /** @type {ClaimRow | null} */
  const row = isSafeUuid(id)
    ? await env.WAITLIST_DB.prepare(
        `SELECT * FROM site_claims WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
      )
        .bind(id, access.ownerEmail)
        .first()
    : null;
  if (!row?.id) return jsonNoStore({ error: "Site not found." }, 404);
  const now = new Date().toISOString();
  const verified = row.status === "verified" || (await checkSiteClaim(env, row, now));
  if (!verified)
    await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, row.id)
      .run();
  /** @type {ClaimRow | null} */
  const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(row.id).first();
  if (!updated) return jsonNoStore({ error: "Site not found." }, 404);
  return jsonNoStore({
    ok: true,
    verified,
    project: apiProjectResponse(/** @type {ClaimRow} selected by the id just read */ (updated)),
    ...(verified
      ? {}
      : {
          message: "Not verified yet. Add the DNS record, meta tag or file in project.verification, then check again."
        })
  });
}

/** @param {Env} env @param {ClaimRow} row @param {string} now */
async function checkSiteClaim(env, row, now) {
  const [metaVerified, dnsVerified, fileVerified] = await Promise.all([
    verifySiteClaimMetaTag(row.host, row.verification_token),
    verifySiteClaimDns(row.host, row.verification_token),
    verifySiteClaimHttpsFile(row.host, row.verification_token)
  ]);
  if (!metaVerified.ok && !dnsVerified.ok && !fileVerified.ok) return false;
  const method = metaVerified.ok ? "meta-tag" : dnsVerified.ok ? "dns-txt" : "https-file";
  await env.WAITLIST_DB.prepare(
    `UPDATE site_claims SET status = 'verified', verification_method = ?, verified_at = COALESCE(verified_at, ?),
      last_checked_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(method, now, now, now, row.id)
    .run();
  return true;
}

/** @param {Env} env @param {{ now?: Date, limit?: number }} [options] */
export async function recheckPendingSiteClaims(env, { now = new Date(), limit = 20 } = {}) {
  const iso = now.toISOString();
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const quiet = new Date(now.getTime() - 10 * 60_000).toISOString();
  /** @type {D1Result<ClaimRow>} */
  const pending = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE status = 'pending' AND revoked_at IS NULL AND created_at >= ? AND (last_checked_at
      IS NULL OR last_checked_at <= ?) ORDER BY COALESCE(last_checked_at, created_at) LIMIT ?`
  )
    .bind(since, quiet, limit)
    .all();
  const { results = [] } = pending;
  let verified = 0;
  for (const row of results) {
    if (await checkSiteClaim(env, row, iso)) verified += 1;
    else {
      await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ? WHERE id = ?`).bind(iso, row.id).run();
    }
  }
  return { checked: results.length, verified };
}

/** @param {string} host @param {string} token @param {VerifyOptions} [options] */
export async function verifySiteClaimMetaTag(
  host,
  token,
  { fetcher, privateAddressResolver = resolvesToPrivateAddress } = {}
) {
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      `https://${host}/`,
      {
        headers: { accept: "text/html", "user-agent": "SEOFixKit-Verify/1.0 (+https://seofixkit.com/bot)" },
        signal: AbortSignal.timeout(10_000)
      },
      { privateAddressResolver }
    );
    if (!response.ok) return { ok: false };
    const html = await readSmallText(response, 512 * 1024);
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    const matched = tags.some(
      (tag) =>
        /name\s*=\s*["']?seofixkit-site-verification["']?/i.test(tag) &&
        new RegExp(`content\\s*=\\s*["']?${token.replace(/[^A-Za-z0-9_-]/g, "")}["'\\s/>]`).test(tag)
    );
    return { ok: matched };
  } catch {
    return { ok: false };
  }
}

/** @param {string} host @param {string} token */
export const verifySiteClaimDns = (host, token) =>
  dnsRecordCheck(`_seofixkit.${host}`, "TXT", (/** @type {any} DNS-over-HTTPS answer (vendor JSON) */ data) =>
    normalizeDnsTxt(data).includes(siteVerificationText(token))
  );

/** @param {string} host @param {string} token @param {VerifyOptions} [options] */
export async function verifySiteClaimHttpsFile(
  host,
  token,
  { fetcher, privateAddressResolver = resolvesToPrivateAddress } = {}
) {
  const expected = siteVerificationText(token);
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      `https://${host}/.well-known/seofixkit.txt`,
      { headers: { accept: "text/plain" }, signal: AbortSignal.timeout(10_000) },
      { privateAddressResolver }
    );
    if (!response.ok)
      return {
        ok: false,
        error: "The verification file was not found. Upload it to the path shown, then check again."
      };
    const text = await readSmallText(response, 8192);
    return text.includes(expected)
      ? { ok: true }
      : {
          ok: false,
          error:
            "The verification file is there, but its contents do not match. Copy the exact token shown, then check again."
        };
  } catch {
    return {
      ok: false,
      error:
        "We could not reach your site to read the verification file. Make sure the site is online, then check again."
    };
  }
}

/** @param {Response} response @param {number} maxBytes */
export async function readSmallText(response, maxBytes) {
  const reader = response.body?.getReader?.();
  if (!reader) return "";
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - total;
    chunks.push(value.slice(0, remaining));
    total += Math.min(value.byteLength, remaining);
    if (value.byteLength > remaining) break;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
