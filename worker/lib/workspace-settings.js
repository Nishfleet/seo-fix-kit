import {
  cleanLocale,
  cleanTimeZone,
  clientDirection,
  clientLanguage,
  localSendTime
} from "../../shared/client-locale.js";
import { isUiLanguage } from "../../shared/ui-language.js";
import { parseJson } from "./text.js";
import { zonedDay } from "../../shared/team-access.js";

const hostVariants = (host) => {
  const clean = String(host || "").toLowerCase();
  return [clean, clean.startsWith("www.") ? clean.slice(4) : `www.${clean}`];
};

function settingsView(row) {
  return {
    timeZone: cleanTimeZone(row?.time_zone),
    locale: cleanLocale(row?.locale),
    language: [row?.app_language, row?.language].find((code) => isUiLanguage(code)) || "",
    clientLanguage: isUiLanguage(row?.language) ? row.language : "",
    appLanguage: isUiLanguage(row?.app_language) ? row.app_language : "",
    saved: Boolean(row)
  };
}

export async function workspaceSettings(env, ownerEmail) {
  if (!ownerEmail) return settingsView(null);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT time_zone, locale, language, app_language FROM workspace_settings WHERE owner_email = ?`
  )
    .bind(ownerEmail)
    .first()
    .catch(() => null);
  return settingsView(row);
}

export async function workspaceToday(env, ownerEmail, now = new Date()) {
  return zonedDay(now, (await workspaceSettings(env, ownerEmail)).timeZone || "UTC");
}

export async function workspaceSettingsFor(env, ownerEmails = []) {
  const list = [...new Set(ownerEmails.filter(Boolean))];
  const map = new Map();
  if (!list.length) return map;
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, time_zone, locale, language, app_language FROM workspace_settings WHERE owner_email IN
      (SELECT value FROM json_each(?))`
  )
    .bind(JSON.stringify(list))
    .all()
    .catch(() => ({ results: [] }));
  for (const row of results) map.set(row.owner_email, settingsView(row));
  return map;
}

/** @param {any} env
 * @param {string} ownerEmail
 * @param {{ timeZone?: string, locale?: string, language?: string, appLanguage?: string }} settings appLanguage is the
 *   app menu's language, kept as the owner's own email language only when none is saved yet; an older row whose
 *   only saved language came from this card keeps that one for the owner
 */
export async function saveWorkspaceSettings(env, ownerEmail, { timeZone, locale, language, appLanguage }) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_settings (owner_email, time_zone, locale, language, app_language, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET time_zone = excluded.time_zone,
      locale = excluded.locale, language = excluded.language, app_language = CASE
      WHEN COALESCE(workspace_settings.app_language, '') <> '' THEN workspace_settings.app_language
      WHEN COALESCE(workspace_settings.language, '') <> '' THEN workspace_settings.language ELSE excluded.app_language END,
      updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, timeZone || null, locale || null, language || null, appLanguage || null, now, now)
    .run();
  await realignSchedules(env, ownerEmail);
  return workspaceSettings(env, ownerEmail);
}

/** @param {any} env
 * @param {string} ownerEmail
 * @param {unknown} language
 * @param {{ replace?: boolean }} [options] without replace, only an empty language is filled
 */
export async function fillWorkspaceLanguage(env, ownerEmail, language, { replace = false } = {}) {
  if (!ownerEmail || typeof language !== "string" || !isUiLanguage(language)) return "";
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_settings (owner_email, app_language, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email) DO UPDATE SET app_language = excluded.app_language, updated_at = excluded.updated_at
      WHERE ? = 1 OR (COALESCE(workspace_settings.language, '') = '' AND COALESCE(workspace_settings.app_language, '') = '')`
  )
    .bind(ownerEmail, language, now, now, replace ? 1 : 0)
    .run();
  return (await workspaceSettings(env, ownerEmail)).language;
}

async function agencyClientRow(env, ownerEmail, host) {
  if (!ownerEmail || !host) return null;
  const [first, second] = hostVariants(host);
  return env.WAITLIST_DB.prepare(
    `SELECT language, time_zone FROM agency_clients WHERE owner_email = ? AND host IN (?, ?)
      ORDER BY host = ? DESC LIMIT 1`
  )
    .bind(ownerEmail, first, second, first)
    .first()
    .catch(() => null);
}

export function resolveClientLocale(workspace = {}, client = null) {
  const clientLang = isUiLanguage(client?.language) ? client.language : "";
  const workspaceLanguage = "clientLanguage" in workspace ? workspace.clientLanguage : workspace.language;
  const language = clientLanguage(clientLang, workspaceLanguage);
  const locale = clientLang || (workspaceLanguage === language && workspace.locale) || language;
  return {
    language,
    locale,
    timeZone: cleanTimeZone(client?.time_zone) || workspace.timeZone || "UTC",
    dir: clientDirection(language)
  };
}

export async function clientLocaleFor(env, ownerEmail, host) {
  const [workspace, client] = await Promise.all([
    workspaceSettings(env, ownerEmail),
    agencyClientRow(env, ownerEmail, host)
  ]);
  return resolveClientLocale(workspace, client);
}

export async function reportClientLocale(env, ownerEmail, reportId) {
  const row = reportId
    ? await env.WAITLIST_DB.prepare(`SELECT target_host FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`)
        .bind(reportId, ownerEmail)
        .first()
        .catch(() => null)
    : null;
  return clientLocaleFor(env, ownerEmail, row?.target_host || "");
}

export async function scheduleTimeZone(env, ownerEmail, host, { preferClient = true } = {}) {
  const [workspace, client] = await Promise.all([
    workspaceSettings(env, ownerEmail),
    preferClient ? agencyClientRow(env, ownerEmail, host) : null
  ]);
  return cleanTimeZone(client?.time_zone) || workspace.timeZone || "";
}

export async function nextScheduledRun(env, schedule, fromIso) {
  const zone = await scheduleTimeZone(env, schedule.owner_email, schedule.target_host, {
    preferClient: hasClientRecipients(schedule)
  });
  if (!zone) return fromIso;
  const now = Date.now();
  const next =
    Date.parse(localSendTime(fromIso, zone)) < now && Date.parse(fromIso) >= now
      ? localSendTime(now + 12 * 3_600_000, zone)
      : localSendTime(fromIso, zone);
  return new Date(Date.parse(next) - scheduleLeadMinutes(schedule.id) * 60_000).toISOString();
}

export const SCHEDULE_LEAD_WINDOW_MINUTES = 45;

export function scheduleLeadMinutes(id) {
  let hash = 0;
  for (const char of String(id || "")) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % SCHEDULE_LEAD_WINDOW_MINUTES;
}

function hasClientRecipients(schedule) {
  const list = parseJson(schedule?.client_emails_json, []);
  return Array.isArray(list) && list.some((item) => item?.email && !item.unsubscribedAt);
}

export async function realignSchedules(env, ownerEmail, host = "") {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, target_host, next_run_at, client_emails_json FROM audit_schedules
      WHERE owner_email = ? AND status = 'active' AND next_run_at IS NOT NULL LIMIT 500`
  )
    .bind(ownerEmail)
    .all()
    .catch(() => ({ results: [] }));
  const hosts = host ? new Set(hostVariants(host)) : null;
  const statements = [];
  for (const schedule of results) {
    if (hosts && !hosts.has(String(schedule.target_host || "").toLowerCase())) continue;
    const next = await nextScheduledRun(env, schedule, schedule.next_run_at);
    if (next !== schedule.next_run_at) {
      statements.push(
        env.WAITLIST_DB.prepare(`UPDATE audit_schedules SET next_run_at = ? WHERE id = ?`).bind(next, schedule.id)
      );
    }
  }
  if (statements.length) await env.WAITLIST_DB.batch(statements);
}
