import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { agencyFunnel } from "../lib/agency-funnel.js";
import { jsonNoStore } from "../lib/http.js";
import { cleanText } from "../lib/text.js";
import { registrableDomain } from "../../shared/link-graph.js";

export const OUTREACH_CHANNELS = Object.freeze({
  email: "Email",
  form: "Contact form",
  linkedin: "LinkedIn",
  other: "Other"
});

const LIST_LIMIT = 200;
const FUNNEL_DAYS = 30;
const DAY_MS = 86_400_000;

function outreachView(row) {
  return {
    id: row.id,
    agencySite: row.agency_site,
    contact: row.contact,
    channel: row.channel,
    channelLabel: OUTREACH_CHANNELS[row.channel] || row.channel,
    sentAt: row.sent_at,
    note: row.note,
    loggedBy: row.logged_by
  };
}

/** @description A day picked on the form is stored at noon UTC so it shows as that day; today, before noon, is stored as now. */
function sentAtFrom(value, now) {
  if (!value) return now;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const noon = Date.parse(`${value}T12:00:00.000Z`);
    if (!Number.isFinite(noon)) return "";
    if (String(value) === now.slice(0, 10) && noon > Date.parse(now)) return now;
    value = new Date(noon).toISOString();
  }
  const time = Date.parse(String(value));
  if (!Number.isFinite(time) || time > Date.parse(now) + 60_000) return "";
  return new Date(time).toISOString();
}

export async function listAgencyOutreach(request, env) {
  const admin = await adminAccessStatus(request, env, "list-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_outreach ORDER BY sent_at DESC, created_at DESC LIMIT ?`
  )
    .bind(LIST_LIMIT)
    .all();
  const since = new Date(Date.now() - FUNNEL_DAYS * DAY_MS).toISOString();
  return jsonNoStore({
    ok: true,
    outreach: (rows.results || []).map(outreachView),
    funnel: { windowDays: FUNNEL_DAYS, ...(await agencyFunnel(env, since)) }
  });
}

export async function logAgencyOutreach(request, env) {
  const admin = await adminAccessStatus(request, env, "log-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  const body = await request.json().catch(() => ({}));
  const site = registrableDomain(String(body?.agencySite || "").trim());
  if (!site) return jsonNoStore({ error: "Enter the agency's site, like agency.com." }, 400);
  const channel = String(body?.channel || "");
  if (!OUTREACH_CHANNELS[channel]) return jsonNoStore({ error: "Pick how the message was sent." }, 400);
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

export async function deleteAgencyOutreach(request, env, params) {
  const admin = await adminAccessStatus(request, env, "delete-agency-outreach");
  if (!admin.ok) return adminDeniedJson(admin);
  const id = String(params?.id || "");
  const removed = await env.WAITLIST_DB.prepare(`DELETE FROM agency_outreach WHERE id = ?`).bind(id).run();
  if (Number(removed?.meta?.changes || 0) !== 1) return jsonNoStore({ error: "No logged message with that ID." }, 404);
  await logAdminAction(request, env, "delete-agency-outreach", true, admin.actorEmail, id);
  return jsonNoStore({ ok: true });
}
