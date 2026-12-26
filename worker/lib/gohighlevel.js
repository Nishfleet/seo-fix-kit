import {
  GHL_API,
  GHL_API_VERSION,
  GHL_SUMMARY_FIELDS,
  ghlLeadContact,
  ghlLeadNote,
  ghlLeadOpportunity,
  ghlSummaryValues,
  ghlTokenForm,
  ghlTokenFresh,
  ghlTokenRecord,
  ghlUninstallTarget
} from "../../shared/gohighlevel.js";
import { clearConnectionBroken, markConnectionBroken } from "./connection-alerts.js";
import { hasAgencyWorkspace } from "./paid-features.js";
import { hasFullReportAccess } from "./plan-access.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

const AGENCY_LOCATION_LIMIT = 50;

/** @typedef {typeof safeFetch} GhlFetcher */
/** @typedef {NonNullable<ReturnType<typeof ghlTokenRecord>>} GhlRecord */
/** @typedef {{ owner_email: string, location_id: string, company_id: string, location_name: string, location_website: string, token_sealed: string, target_host: string, pipeline_id: string, stage_id: string, widget_leads: number, status: string, last_error: string, last_pushed_at: string | null, created_at: string, updated_at: string, installed_at: string | null }} GhlRow */
/** @typedef {{ email?: unknown, url?: unknown, score?: unknown, problems?: unknown }} GhlLead */
/** @typedef {{ score: unknown, critical: unknown, reportUrl: unknown, auditedAt: unknown }} GhlSummary */
/** @typedef {{ [key: string]: unknown, timestamp?: unknown, dateAdded?: unknown, webhookId?: unknown, eventId?: unknown, id?: unknown, appId?: unknown }} GhlEvent */

export class HighLevelError extends Error {
  /** @param {string} message @param {number} [status] @param {string} [code] */
  constructor(message, status = 0, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {Partial<Env>} env */
export function ghlConfigured(env) {
  return Boolean(env.GHL_CLIENT_ID && env.GHL_CLIENT_SECRET && env.GHL_APP_ID && secretBoxConfigured(env));
}

/** @param {string} ownerEmail @param {string} locationId */
export const sealContext = (ownerEmail, locationId) => `ghl:${ownerEmail}:${locationId}`;

/** @param {string} path
 * @param {{ method?: string, token?: string, body?: unknown, form?: URLSearchParams, fetcher?: GhlFetcher }} [options]
 * @returns {Promise<any>} HighLevel's JSON answer (vendor JSON) */
export async function ghlCall(path, { method = "GET", token = "", body, form, fetcher = safeFetch } = {}) {
  /** @type {Record<string, string>} */
  const headers = { accept: "application/json", version: GHL_API_VERSION };
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    payload = form.toString();
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetcher(`${GHL_API}${path}`, {
    method,
    headers,
    body: payload,
    signal: AbortSignal.timeout(15_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(data?.message) ? data.message.join(", ") : data?.message || data?.error;
    throw new HighLevelError(
      String(message || `HighLevel answered ${response.status}`).slice(0, 200),
      response.status,
      response.status === 401 || data?.error === "invalid_grant" ? "needs_reconnect" : ""
    );
  }
  return data;
}

/** @param {Partial<Env>} env @param {{ code: string, redirectUri: string }} input @param {GhlFetcher} [fetcher] @param {number} [now] */
export async function exchangeGhlCode(env, { code, redirectUri }, fetcher, now = Date.now()) {
  const form = ghlTokenForm(
    /** @type {Parameters<typeof ghlTokenForm>[0]} shared/gohighlevel.js has no JSDoc, so every field reads as required */ ({
      clientId: env.GHL_CLIENT_ID,
      clientSecret: env.GHL_CLIENT_SECRET,
      code,
      redirectUri
    })
  );
  const record = ghlTokenRecord(await ghlCall("/oauth/token", { method: "POST", form, fetcher }), now);
  if (!record) throw new HighLevelError("HighLevel sent no access token.");
  return record;
}

/** @param {string} token @param {string} locationId @param {GhlFetcher} fetcher */
async function locationName(token, locationId, fetcher) {
  try {
    const data = await ghlCall(`/locations/${encodeURIComponent(locationId)}`, { token, fetcher });
    return { name: String(data?.location?.name || "").slice(0, 200), website: String(data?.location?.website || "") };
  } catch {
    return { name: "", website: "" };
  }
}

/** @param {Env} env @param {string} ownerEmail @param {GhlRecord} record @param {GhlFetcher} fetcher @param {number} now */
async function storeLocation(env, ownerEmail, record, fetcher, now) {
  const { name, website } = await locationName(record.accessToken, record.locationId, fetcher);
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO ghl_connections (owner_email, location_id, company_id, location_name, location_website, token_sealed,
      status, last_error, created_at, updated_at, installed_at) VALUES (?, ?, ?, ?, ?, ?, 'active', '', ?, ?, ?)
      ON CONFLICT(owner_email, location_id) DO UPDATE SET company_id = excluded.company_id,
      location_name = excluded.location_name, location_website = excluded.location_website,
      token_sealed = excluded.token_sealed, status = 'active', last_error = '', updated_at = excluded.updated_at,
      installed_at = excluded.installed_at`
  )
    .bind(
      ownerEmail,
      record.locationId,
      record.companyId,
      name,
      website.slice(0, 500),
      await sealJson(env, record, sealContext(ownerEmail, record.locationId)),
      stamp,
      stamp,
      stamp
    )
    .run();
  await clearConnectionBroken(env, ownerEmail, "highlevel", record.locationId);
  return { locationId: record.locationId, name };
}

/** @param {Env} env @param {string} ownerEmail @param {GhlRecord} record @param {GhlFetcher} [fetcher] @param {number} [now] */
export async function saveGhlInstall(env, ownerEmail, record, fetcher = safeFetch, now = Date.now()) {
  if (record.userType === "Location") {
    if (!record.locationId) throw new HighLevelError("HighLevel did not say which sub-account was connected.");
    return [await storeLocation(env, ownerEmail, record, fetcher, now)];
  }
  const query = new URLSearchParams({
    companyId: record.companyId,
    appId: /** @type {string} ghlConfigured is checked before an install is saved */ (env.GHL_APP_ID),
    isInstalled: "true"
  });
  const installed = await ghlCall(`/oauth/installedLocations?${query}`, { token: record.accessToken, fetcher });
  /** @type {{ locationId: string, name: string }[]} */
  const saved = [];
  for (const location of (installed?.locations || []).slice(0, AGENCY_LOCATION_LIMIT)) {
    const locationId = String(location?._id || location?.id || "");
    if (!locationId) continue;
    const minted = ghlTokenRecord(
      await ghlCall("/oauth/locationToken", {
        method: "POST",
        token: record.accessToken,
        form: new URLSearchParams({ companyId: record.companyId, locationId }),
        fetcher
      }),
      now
    );
    if (!minted) continue;
    saved.push(
      await storeLocation(
        env,
        ownerEmail,
        { ...minted, userType: "Location", locationId, companyId: record.companyId },
        fetcher,
        now
      )
    );
  }
  return saved;
}

/** @type {Map<string, Promise<string>>} */
const refreshesInFlight = new Map();

/** @param {Env} env @param {GhlRow} row @param {GhlFetcher} [fetcher] @param {number} [now] @returns {Promise<string>} */
export async function ghlAccessToken(env, row, fetcher = safeFetch, now = Date.now()) {
  const context = sealContext(row.owner_email, row.location_id);
  let record;
  try {
    record = await openJson(env, row.token_sealed, context);
  } catch {
    throw new HighLevelError("Reconnect HighLevel. The saved sign-in can't be read.", 0, "needs_reconnect");
  }
  if (ghlTokenFresh(record, now)) return record.accessToken;
  if (!record.refreshToken) throw new HighLevelError("Reconnect HighLevel to keep sending.", 0, "needs_reconnect");
  const key = context;
  if (!refreshesInFlight.has(key))
    refreshesInFlight.set(
      key,
      (async () =>
        (await tokenSavedMeanwhile(env, row, context, now)) ||
        refreshGhlToken(env, row, record, context, fetcher, now))().finally(() => refreshesInFlight.delete(key))
    );
  return /** @type {Promise<string>} set just above */ (refreshesInFlight.get(key));
}

/** @param {Env} env @param {GhlRow} row @param {string} context @param {number} now @returns {Promise<string>} */
async function tokenSavedMeanwhile(env, row, context, now) {
  const latest = await ghlConnection(env, row.owner_email, row.location_id).catch(() => null);
  if (!latest || latest.token_sealed === row.token_sealed) return "";
  const record = await openJson(env, latest.token_sealed, context).catch(() => null);
  return record && ghlTokenFresh(record, now) ? record.accessToken : "";
}

/** @param {Env} env @param {GhlRow} row @param {GhlRecord} record @param {string} context @param {GhlFetcher} fetcher @param {number} now
 * @returns {Promise<string>} */
async function refreshGhlToken(env, row, record, context, fetcher, now) {
  try {
    const form = ghlTokenForm(
      /** @type {Parameters<typeof ghlTokenForm>[0]} shared/gohighlevel.js has no JSDoc, so every field reads as required */ ({
        clientId: env.GHL_CLIENT_ID,
        clientSecret: env.GHL_CLIENT_SECRET,
        refreshToken: record.refreshToken,
        userType: "Location"
      })
    );
    const fresh = ghlTokenRecord(await ghlCall("/oauth/token", { method: "POST", form, fetcher }), now);
    if (!fresh) throw new HighLevelError("HighLevel sent no access token.");
    const next = {
      ...record,
      accessToken: fresh.accessToken,
      refreshToken: fresh.refreshToken || record.refreshToken,
      expiresAt: fresh.expiresAt
    };
    await env.WAITLIST_DB.prepare(
      `UPDATE ghl_connections SET token_sealed = ?, status = 'active', last_error = '', updated_at = ? WHERE
        owner_email = ? AND location_id = ?`
    )
      .bind(await sealJson(env, next, context), new Date(now).toISOString(), row.owner_email, row.location_id)
      .run();
    await clearConnectionBroken(env, row.owner_email, "highlevel", row.location_id);
    return next.accessToken;
  } catch (error) {
    if (error instanceof HighLevelError && (error.code === "needs_reconnect" || error.status === 400)) {
      const saved = await tokenSavedMeanwhile(env, row, context, now);
      if (saved) return saved;
      await markGhlError(env, row, "Reconnect HighLevel. Its sign-in has expired.", "reconnect");
      await markConnectionBroken(env, row.owner_email, "highlevel", row.location_id, {
        label: row.location_name || "",
        reason: "Its sign-in has expired. Reconnect HighLevel to keep sending audit leads."
      });
      throw new HighLevelError("Reconnect HighLevel. Its sign-in has expired.", error.status, "needs_reconnect");
    }
    throw error;
  }
}

/** @param {Env} env @param {{ owner_email: string, location_id: string }} row @param {unknown} message @param {string} [status] */
export async function markGhlError(env, row, message, status = "active") {
  await env.WAITLIST_DB.prepare(
    `UPDATE ghl_connections SET status = ?, last_error = ?, updated_at = ? WHERE owner_email = ? AND location_id = ?`
  )
    .bind(status, String(message).slice(0, 300), new Date().toISOString(), row.owner_email, row.location_id)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} locationId @returns {Promise<GhlRow | null>} */
export async function ghlConnection(env, ownerEmail, locationId) {
  return /** @type {Promise<GhlRow | null>} */ (
    env.WAITLIST_DB.prepare(`SELECT * FROM ghl_connections WHERE owner_email = ? AND location_id = ? LIMIT 1`)
      .bind(ownerEmail, String(locationId || ""))
      .first()
  );
}

/** @param {Env} env @param {string} ownerEmail @param {GhlLead} lead @param {{ title?: unknown }[]} [problems] @param {string} [origin] @param {GhlFetcher} [fetcher] */
export async function pushGhlLead(env, ownerEmail, lead, problems = [], origin = "", fetcher = safeFetch) {
  if (!ghlConfigured(env) || !(await hasAgencyWorkspace(env, ownerEmail))) return null;
  const row = /** @type {GhlRow | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT * FROM ghl_connections WHERE owner_email = ? AND widget_leads = 1 AND status = 'active' LIMIT 1`
    )
      .bind(ownerEmail)
      .first()
  );
  if (!row) return null;
  try {
    const token = await ghlAccessToken(env, row, fetcher);
    const contact = await ghlCall("/contacts/upsert", {
      method: "POST",
      token,
      body: ghlLeadContact(row.location_id, lead),
      fetcher
    });
    const contactId = String(contact?.contact?.id || "");
    if (!contactId) throw new HighLevelError("HighLevel did not return the contact.");
    let opportunityId = "";
    if (row.pipeline_id) {
      const opportunity = await ghlCall("/opportunities/upsert", {
        method: "POST",
        token,
        body: ghlLeadOpportunity(
          { locationId: row.location_id, pipelineId: row.pipeline_id, stageId: row.stage_id },
          contactId,
          lead
        ),
        fetcher
      });
      opportunityId = String(opportunity?.opportunity?.id || "");
    }
    await ghlCall(`/contacts/${encodeURIComponent(contactId)}/notes`, {
      method: "POST",
      token,
      body: ghlLeadNote(lead, problems, origin),
      fetcher
    });
    await env.WAITLIST_DB.prepare(
      `UPDATE ghl_connections SET last_pushed_at = ?, last_error = '' WHERE owner_email = ? AND location_id = ?`
    )
      .bind(new Date().toISOString(), ownerEmail, row.location_id)
      .run();
    return { contactId, opportunityId };
  } catch (error) {
    if (!(error instanceof HighLevelError) || error.code !== "needs_reconnect")
      await markGhlError(
        env,
        row,
        `A lead didn’t reach HighLevel: ${/** @type {Error | null | undefined} */ (error)?.message || "no answer"}`
      );
    return null;
  }
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string} origin */
export async function latestSummaryFor(env, ownerEmail, host, origin) {
  const row = /** @type {{ id: string, score: number, summary_json: string | null, created_at: string } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT id, score, summary_json, created_at FROM audit_reports WHERE owner_email = ? AND target_host = ? AND
      served_error IS NULL ORDER BY created_at DESC LIMIT 1`
    )
      .bind(ownerEmail, host)
      .first()
  );
  if (!row || !(await hasFullReportAccess(env, { ownerEmail }, row.id))) return null;
  const summary = parseJson(row.summary_json, {});
  return {
    score: row.score,
    critical: summary.critical || 0,
    reportUrl: `${origin}/beta/reports/${encodeURIComponent(row.id)}`,
    auditedAt: row.created_at
  };
}

/** @param {Env} env @param {GhlRow} row @param {GhlSummary} summary @param {GhlFetcher} [fetcher] */
export async function pushGhlSummary(env, row, summary, fetcher = safeFetch) {
  const token = await ghlAccessToken(env, row, fetcher);
  const base = `/locations/${encodeURIComponent(row.location_id)}/customValues`;
  const listed = await ghlCall(base, { token, fetcher });
  const existing = new Map(
    (listed?.customValues || []).map((/** @type {any} HighLevel custom value (vendor JSON) */ value) => [
      String(value?.name || "").toLowerCase(),
      value?.id
    ])
  );
  for (const value of ghlSummaryValues(summary)) {
    const id = existing.get(value.name.toLowerCase());
    await ghlCall(id ? `${base}/${encodeURIComponent(id)}` : base, {
      method: id ? "PUT" : "POST",
      token,
      body: value,
      fetcher
    });
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE ghl_connections SET last_pushed_at = ?, last_error = '' WHERE owner_email = ? AND location_id = ?`
  )
    .bind(new Date().toISOString(), row.owner_email, row.location_id)
    .run();
  return Object.keys(GHL_SUMMARY_FIELDS).length;
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string} origin @param {GhlFetcher} [fetcher] */
export async function pushGhlSummaryForHost(env, ownerEmail, host, origin, fetcher = safeFetch) {
  if (!ghlConfigured(env) || !host || !(await hasAgencyWorkspace(env, ownerEmail))) return 0;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM ghl_connections WHERE owner_email = ? AND target_host = ? AND status = 'active' LIMIT 10`
  )
    .bind(ownerEmail, host)
    .all();
  if (!rows.results?.length) return 0;
  const summary = await latestSummaryFor(env, ownerEmail, host, origin);
  if (!summary) return 0;
  let sent = 0;
  for (const row of /** @type {GhlRow[]} */ (rows.results)) {
    try {
      await pushGhlSummary(env, row, summary, fetcher);
      sent += 1;
    } catch (error) {
      if (!(error instanceof HighLevelError) || error.code !== "needs_reconnect")
        await markGhlError(
          env,
          row,
          `The latest score didn’t reach HighLevel: ${/** @type {Error | null | undefined} */ (error)?.message || "no answer"}`
        );
    }
  }
  return sent;
}

/** @param {unknown} pem */
function pemBytes(pem) {
  const base64 = String(pem || "")
    .replace(/\\n/g, "\n")
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s+/g, "");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

/** @param {Partial<Env>} env @param {string} rawBody @param {string | null | undefined} signature */
export async function verifyGhlSignature(env, rawBody, signature) {
  if (!env.GHL_WEBHOOK_PUBLIC_KEY || !signature) return false;
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      pemBytes(env.GHL_WEBHOOK_PUBLIC_KEY),
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      Uint8Array.from(atob(String(signature).trim()), (character) => character.charCodeAt(0)),
      new TextEncoder().encode(rawBody)
    );
  } catch {
    return false;
  }
}

const WEBHOOK_MAX_AGE_MS = 15 * 60_000;

/** @param {GhlEvent | undefined} event */
export function ghlEventTime(event) {
  const value = event?.timestamp ?? event?.dateAdded;
  if (value === undefined || value === null || value === "") return null;
  const numeric = Number(value);
  const ms = Number.isFinite(numeric) ? (numeric < 1e12 ? numeric * 1000 : numeric) : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : NaN;
}

/** @param {Env} env @param {GhlEvent | undefined} event @param {number} [now] */
export async function claimGhlWebhook(env, event, now = Date.now()) {
  const at = ghlEventTime(event);
  if (Number.isNaN(at)) return "The event timestamp can't be read.";
  if (at !== null && (now - at > WEBHOOK_MAX_AGE_MS || at - now > WEBHOOK_MAX_AGE_MS)) return "The event is too old.";
  const id = String(event?.webhookId || event?.eventId || event?.id || "").slice(0, 200);
  if (!id) return "";
  await env.WAITLIST_DB.prepare(`DELETE FROM ghl_webhook_events WHERE received_at < ?`)
    .bind(new Date(now - 2 * WEBHOOK_MAX_AGE_MS).toISOString())
    .run();
  const claimed = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ghl_webhook_events (id, received_at) VALUES (?, ?)`
  )
    .bind(id, new Date(now).toISOString())
    .run();
  return claimed.meta?.changes ? "" : "This event was already handled.";
}

/** @param {Env} env @param {GhlEvent | undefined} event */
export async function removeGhlInstall(env, event) {
  const target = /** @type {{ locationId?: string, companyId?: string } | null} one of the two is set */ (
    ghlUninstallTarget(
      /** @type {Parameters<typeof ghlUninstallTarget>[0]} the webhook body, read only through its optional fields */ (
        event
      )
    )
  );
  if (!target) return 0;
  if (event?.appId && env.GHL_APP_ID && String(event.appId) !== String(env.GHL_APP_ID)) return 0;
  const at = ghlEventTime(event);
  const before = at === null || Number.isNaN(at) ? "9999-12-31T23:59:59.999Z" : new Date(at).toISOString();
  const column = target.locationId ? "location_id" : "company_id";
  const result = await env.WAITLIST_DB.prepare(
    `DELETE FROM ghl_connections WHERE ${column} = ? AND (installed_at IS NULL OR installed_at <= ?)`
  )
    .bind(target.locationId || target.companyId, before)
    .run();
  return result.meta?.changes || 0;
}
