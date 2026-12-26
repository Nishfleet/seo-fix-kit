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

/** @typedef {{ time_zone?: string | null, locale?: string | null, language?: string | null, app_language?: string | null }} WorkspaceSettingsRow A workspace_settings row */

/** @typedef {{ id?: string | null, owner_email?: string | null, target_host?: string | null, next_run_at?: string | null, client_emails_json?: string | null }} ScheduleTimingRow The audit_schedules columns that set when a check runs */

/** @param {unknown} host */
const hostVariants = (host) => {
  const clean = String(host || "").toLowerCase();
  return [clean, clean.startsWith("www.") ? clean.slice(4) : `www.${clean}`];
};

/** @param {WorkspaceSettingsRow | null} row */
function settingsView(row) {
  return {
    timeZone: cleanTimeZone(row?.time_zone),
    locale: cleanLocale(row?.locale),
    language: [row?.app_language, row?.language].find((code) => isUiLanguage(code)) || "",
    clientLanguage: isUiLanguage(row?.language)
      ? /** @type {string} isUiLanguage just matched it */ (row?.language)
      : "",
    appLanguage: isUiLanguage(row?.app_language)
      ? /** @type {string} isUiLanguage just matched it */ (row?.app_language)
      : "",
    saved: Boolean(row)
  };
}

/** @param {Env} env @param {string | null | undefined} ownerEmail */
export async function workspaceSettings(env, ownerEmail) {
  if (!ownerEmail) return settingsView(null);
  const row = await /** @type {Promise<WorkspaceSettingsRow | null>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT time_zone, locale, language, app_language FROM workspace_settings WHERE owner_email = ?`
    )
      .bind(ownerEmail)
      .first()
  ).catch(() => null);
  return settingsView(row);
}

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {Date} [now] */
export async function workspaceToday(env, ownerEmail, now = new Date()) {
  return zonedDay(now, (await workspaceSettings(env, ownerEmail)).timeZone || "UTC");
}

/** @param {Env} env @param {(string | null | undefined)[]} [ownerEmails] */
export async function workspaceSettingsFor(env, ownerEmails = []) {
  const list = [...new Set(ownerEmails.filter(Boolean))];
  /** @type {Map<string, ReturnType<typeof settingsView>>} */
  const map = new Map();
  if (!list.length) return map;
  /** @type {Promise<D1Result<WorkspaceSettingsRow & { owner_email: string }>>} */
  const rows = env.WAITLIST_DB.prepare(
    `SELECT owner_email, time_zone, locale, language, app_language FROM workspace_settings WHERE owner_email IN
      (SELECT value FROM json_each(?))`
  )
    .bind(JSON.stringify(list))
    .all();
  const { results = [] } = await rows.catch(() => ({ results: [] }));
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

/** @param {Env} env
 * @param {string | null | undefined} ownerEmail
 * @param {unknown} host
 * @returns {Promise<{ language: string | null, time_zone: string | null } | null>} */
async function agencyClientRow(env, ownerEmail, host) {
  if (!ownerEmail || !host) return null;
  const [first, second] = hostVariants(host);
  return /** @type {Promise<{ language: string | null, time_zone: string | null } | null>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT language, time_zone FROM agency_clients WHERE owner_email = ? AND host IN (?, ?)
      ORDER BY host = ? DESC LIMIT 1`
    )
      .bind(ownerEmail, first, second, first)
      .first()
      .catch(() => null)
  );
}

/** @param {{ language?: string, clientLanguage?: string, locale?: string, timeZone?: string }} [workspace]
 * @param {{ language?: unknown, time_zone?: unknown } | null} [client] */
export function resolveClientLocale(workspace = {}, client = null) {
  const clientLang = isUiLanguage(client?.language) ? /** @type {string} */ (client?.language) : "";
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

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {unknown} host */
export async function clientLocaleFor(env, ownerEmail, host) {
  const [workspace, client] = await Promise.all([
    workspaceSettings(env, ownerEmail),
    agencyClientRow(env, ownerEmail, host)
  ]);
  return resolveClientLocale(workspace, client);
}

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {unknown} reportId */
export async function reportClientLocale(env, ownerEmail, reportId) {
  const row = reportId
    ? await /** @type {Promise<{ target_host: string | null } | null>} */ (
        env.WAITLIST_DB.prepare(`SELECT target_host FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`)
          .bind(reportId, ownerEmail)
          .first()
      ).catch(() => null)
    : null;
  return clientLocaleFor(env, ownerEmail, row?.target_host || "");
}

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {unknown} host @param {{ preferClient?: boolean }} [options] */
export async function scheduleTimeZone(env, ownerEmail, host, { preferClient = true } = {}) {
  const [workspace, client] = await Promise.all([
    workspaceSettings(env, ownerEmail),
    preferClient ? agencyClientRow(env, ownerEmail, host) : null
  ]);
  return cleanTimeZone(client?.time_zone) || workspace.timeZone || "";
}

/** @param {Env} env @param {ScheduleTimingRow} schedule @param {string} fromIso */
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

/** @param {unknown} id */
export function scheduleLeadMinutes(id) {
  let hash = 0;
  for (const char of String(id || "")) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % SCHEDULE_LEAD_WINDOW_MINUTES;
}

/** @param {ScheduleTimingRow} schedule */
function hasClientRecipients(schedule) {
  const list = parseJson(schedule?.client_emails_json, []);
  return (
    Array.isArray(list) &&
    list.some((/** @type {any} a stored recipient (JSON) */ item) => item?.email && !item.unsubscribedAt)
  );
}

/** @param {Env} env @param {string} ownerEmail @param {string} [host] */
export async function realignSchedules(env, ownerEmail, host = "") {
  /** @type {Promise<D1Result<ScheduleTimingRow & { next_run_at: string }>>} */
  const rows = env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, target_host, next_run_at, client_emails_json FROM audit_schedules
      WHERE owner_email = ? AND status = 'active' AND next_run_at IS NOT NULL LIMIT 500`
  )
    .bind(ownerEmail)
    .all();
  const { results = [] } = await rows.catch(() => ({ results: [] }));
  const hosts = host ? new Set(hostVariants(host)) : null;
  /** @type {D1PreparedStatement[]} */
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
