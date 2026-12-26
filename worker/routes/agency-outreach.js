import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { agencyFunnel, agencyPasses } from "../lib/agency-funnel.js";
import { jsonNoStore } from "../lib/http.js";
import { cleanText } from "../lib/text.js";
import { registrableDomain } from "../../shared/link-graph.js";

export const OUTREACH_CHANNELS = Object.freeze({
  email: "Email",
  form: "Contact form",
  linkedin: "LinkedIn",
  other: "Other"
});

/** @description What came of a message. Empty means no answer yet. */
export const OUTREACH_OUTCOMES = Object.freeze({ replied: "Replied", passed: "Passed" });

/** @description Why an agency passed, so the offer can be changed for the next round. */
export const PASS_REASONS = Object.freeze({
  has_tool: "Already uses a tool for this",
  in_house: "Does SEO fixes by hand or in-house",
  no_wordpress: "Clients aren't on WordPress",
  price: "Price",
  trust: "Won't let a tool change client sites",
  not_now: "Not a priority now",
  other: "Other"
});

const LIST_LIMIT = 200;
const FUNNEL_DAYS = 30;
const DAY_MS = 86_400_000;

/** @typedef {{ id: string, agency_site: string, contact: string, channel: string, sent_at: string, note: string, logged_by: string, created_at: string, outcome?: string | null, pass_reason?: string | null, uses_instead?: string | null, outcome_at?: string | null }} OutreachRow An agency_outreach row */
/** @typedef {Readonly<Record<string, string | undefined>>} LabelMap */

/** @param {OutreachRow} row */
function outreachView(row) {
  return {
    id: row.id,
    agencySite: row.agency_site,
    contact: row.contact,
    channel: row.channel,
    channelLabel: /** @type {LabelMap} */ (OUTREACH_CHANNELS)[row.channel] || row.channel,
    sentAt: row.sent_at,
    note: row.note,
    loggedBy: row.logged_by,
    outcome: row.outcome || "",
    passReason: row.pass_reason || "",
    passReasonLabel:
      /** @type {LabelMap} */ (PASS_REASONS)[/** @type {string} a missing key reads undefined */ (row.pass_reason)] ||
      "",
    usesInstead: row.uses_instead || "",
    outcomeAt: row.outcome_at || ""
  };
}

/** @description The furthest a local day runs ahead of UTC (UTC+14), so "today" picked just after local midnight in the east isn't read as the future. */
const AHEAD_OF_UTC_MS = 14 * 3_600_000;

/** @description A day picked on the form is stored at noon UTC so it shows as that day; today, before noon, is stored as now. */
/** @param {unknown} value @param {string} now */
function sentAtFrom(value, now) {
  if (!value) return now;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const noon = Date.parse(`${value}T12:00:00.000Z`);
    if (!Number.isFinite(noon)) return "";
    if (noon > Date.parse(now) && Date.parse(`${value}T00:00:00.000Z`) - Date.parse(now) <= AHEAD_OF_UTC_MS) return now;
    value = new Date(noon).toISOString();
  }
  const time = Date.parse(String(value));
  if (!Number.isFinite(time) || time > Date.parse(now) + 60_000) return "";
  return new Date(time).toISOString();
}

/** @param {Request} request @param {Env} env */
export async function listAgencyOutreach(request, env) {
  const admin = await adminAccessStatus(request, env, "list-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  /** @type {D1Result<OutreachRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_outreach ORDER BY sent_at DESC, created_at DESC LIMIT ?`
  )
    .bind(LIST_LIMIT)
    .all();
  const since = new Date(Date.now() - FUNNEL_DAYS * DAY_MS).toISOString();
  return jsonNoStore({
    ok: true,
    outreach: (rows.results || []).map(outreachView),
    outcomes: OUTREACH_OUTCOMES,
    passReasons: PASS_REASONS,
    funnel: {
      windowDays: FUNNEL_DAYS,
      ...(await agencyFunnel(env, since)),
      ...(await agencyPasses(env, since, PASS_REASONS))
    }
  });
}

/** @param {Request} request @param {Env} env */
export async function logAgencyOutreach(request, env) {
  const admin = await adminAccessStatus(request, env, "log-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  const body = await request.json().catch(() => ({}));
  const site = registrableDomain(String(body?.agencySite || "").trim());
  if (!site) return jsonNoStore({ error: "Enter the agency's site, like agency.com." }, 400);
  const channel = String(body?.channel || "");
  if (!(/** @type {LabelMap} */ (OUTREACH_CHANNELS)[channel]))
    return jsonNoStore({ error: "Pick how the message was sent." }, 400);
  const now = new Date().toISOString();
  const sentAt = sentAtFrom(body?.sentAt, now);
  if (!sentAt) return jsonNoStore({ error: "Enter when it was sent, not a time in the future." }, 400);
  const row = {
    id: crypto.randomUUID(),
    agency_site: site,
    contact: cleanText(body?.contact || "", 200),
    channel,
    sent_at: sentAt,
    note: cleanText(body?.note || "", 300),
    logged_by: admin.actorEmail,
    created_at: now
  };
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO agency_outreach (id, agency_site, contact, channel, sent_at, note, logged_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(row.id, row.agency_site, row.contact, row.channel, row.sent_at, row.note, row.logged_by, row.created_at)
    .run();
  if (Number(inserted?.meta?.changes || 0) !== 1) {
    return jsonNoStore({ error: "That message is already logged.", code: "ALREADY_LOGGED" }, 409);
  }
  await logAdminAction(request, env, "log-agency-outreach", true, admin.actorEmail, `${site} ${channel}`);
  return jsonNoStore({ ok: true, outreach: outreachView(row) });
}

/** @param {Request} request @param {Env} env @param {{ id?: string }} params */
export async function deleteAgencyOutreach(request, env, params) {
  const admin = await adminAccessStatus(request, env, "delete-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  const id = String(params?.id || "");
  const removed = await env.WAITLIST_DB.prepare(`DELETE FROM agency_outreach WHERE id = ?`).bind(id).run();
  if (Number(removed?.meta?.changes || 0) !== 1) return jsonNoStore({ error: "No logged message with that ID." }, 404);
  await logAdminAction(request, env, "delete-agency-outreach", true, admin.actorEmail, id);
  return jsonNoStore({ ok: true });
}

/** @param {Request} request PATCH /admin/agency-outreach/:id with outcome ("", "replied" or "passed"), and for a pass the reason and what the agency uses instead.
 * @param {Env} env @param {{ id?: string }} params */
export async function updateAgencyOutreach(request, env, params) {
  const admin = await adminAccessStatus(request, env, "update-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  const body = await request.json().catch(() => ({}));
  const outcome = String(body?.outcome || "");
  if (outcome && !(/** @type {LabelMap} */ (OUTREACH_OUTCOMES)[outcome]))
    return jsonNoStore({ error: "Pick replied, passed or no answer yet." }, 400);
  const passed = outcome === "passed";
  const reason = passed ? String(body?.passReason || "") : "";
  if (passed && !(/** @type {LabelMap} */ (PASS_REASONS)[reason]))
    return jsonNoStore({ error: "Pick why the agency passed." }, 400);
  const usesInstead = passed ? cleanText(body?.usesInstead || "", 120) : "";
  const id = String(params?.id || "");
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE agency_outreach SET outcome = ?, pass_reason = ?, uses_instead = ?, outcome_at = ? WHERE id = ?`
  )
    .bind(outcome, reason, usesInstead, outcome ? now : null, id)
    .run();
  const notFound = () => jsonNoStore({ error: "No logged message with that ID." }, 404);
  if (Number(updated?.meta?.changes || 0) !== 1) return notFound();
  await logAdminAction(request, env, "update-agency-outreach", true, admin.actorEmail, `${id} ${outcome || "none"}`);
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_outreach WHERE id = ?`).bind(id).first();
  if (!row) return notFound();
  return jsonNoStore({ ok: true, outreach: outreachView(/** @type {OutreachRow} read back after the update */ (row)) });
}
