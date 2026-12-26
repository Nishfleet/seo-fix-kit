import { answerCoverage, coverageRule, isDataAnswer } from "../../shared/answer-coverage.js";
import { sha256Hex } from "./security.js";

const CONNECTION_TABLES = Object.freeze({ google: "google_connections", bing: "bing_webmaster_connections" });
const MAX_BODY_BYTES = 2_000_000;

async function ownerFor(/** @type {Env} */ env, /** @type {Request} */ request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token || !env?.WAITLIST_DB) return "";
  const row = await env.WAITLIST_DB.prepare(
    `SELECT owner_email FROM api_tokens WHERE token_hash = ? AND status = 'active' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(await sha256Hex(token))
    .first()
    .catch(() => null);
  return row?.owner_email || "";
}

async function connectionStates(/** @type {Env} */ env, /** @type {Request} */ request, /** @type {string[]} */ needs) {
  if (!needs.length) return {};
  const owner = await ownerFor(env, request);
  if (!owner) return {};
  /** @type {Record<string, string>} */
  const states = {};
  for (const key of needs) {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT status FROM ${CONNECTION_TABLES[/** @type {keyof typeof CONNECTION_TABLES} */ (key)]} WHERE owner_email = ?`
    )
      .bind(owner)
      .first()
      .catch(() => null);
    states[key] = /** @type {string} */ (row?.status) || "not_connected";
  }
  return states;
}

const AUDIT_PATH = /^\/v1\/audits\/([^/]+)(\/|$)/;

async function auditedAt(/** @type {Env} */ env, /** @type {Request} */ request, /** @type {string} */ path) {
  const id = decodeURIComponent(AUDIT_PATH.exec(path)?.[1] || "");
  if (!id) return "";
  const owner = await ownerFor(env, request);
  if (!owner) return "";
  const db = env.WAITLIST_DB;
  const job = await db
    .prepare(`SELECT report_id, completed_at FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, owner)
    .first()
    .catch(() => null);
  const report = await db
    .prepare(`SELECT created_at FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(job?.report_id || id, owner)
    .first()
    .catch(() => null);
  return /** @type {string} */ (report?.created_at || job?.completed_at || "");
}

export async function withCoverage(
  /** @type {Env} */ env,
  /** @type {Request} */ request,
  /** @type {string} */ path,
  /** @type {unknown} */ input,
  method = request.method
) {
  const body = /** @type {Record<string, unknown> | null} */ (input);
  if (!body || typeof body !== "object" || Array.isArray(body) || body.error || body.coverage) return body;
  const url = new URL(path, "https://x");
  if (!isDataAnswer(method, url.pathname)) return body;
  const connections = await connectionStates(env, request, coverageRule(url.pathname).needs);
  return {
    ...body,
    coverage: answerCoverage({
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body,
      connections,
      auditedAt: /** @type {{ crawlDated?: boolean }} */ (coverageRule(url.pathname)).crawlDated
        ? await auditedAt(env, request, url.pathname)
        : ""
    })
  };
}

export async function coverageResponse(
  /** @type {Env} */ env,
  /** @type {Request} */ request,
  /** @type {Response} */ response
) {
  if (!response || response.status < 200 || response.status >= 300 || response.status === 204) return response;
  if (!String(response.headers.get("content-type") || "").includes("application/json")) return response;
  if (Number(response.headers.get("content-length") || 0) > MAX_BODY_BYTES) return response;
  const text = await response.clone().text();
  if (text.length > MAX_BODY_BYTES) return response;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return response;
  }
  const url = new URL(request.url);
  const covered = await withCoverage(env, request, `${url.pathname}${url.search}`, body);
  if (covered === body) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify(covered), { status: response.status, statusText: response.statusText, headers });
}
