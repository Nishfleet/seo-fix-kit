import {
  emailButton,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailText
} from "../../shared/email-layout.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { D1_MAX_CONCURRENCY, runBounded } from "./bounded.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { SUBSCRIPTION_OWNERS_SQL, hasSubscriptionPlan } from "./paid-features.js";

/** @typedef {{ id: string, owner_email: string, target_host: string, target_url: string, status: string, uptime_status: string | null, uptime_checked_at: string | null, uptime_fail_count: number | null, uptime_first_fail_at: string | null, uptime_down_since: string | null }} UptimeSchedule The audit_schedules columns the uptime check reads */
/** @typedef {{ kind: string, error?: string, since?: string, now: string, appOrigin: string }} UptimeEvent */

const CHECK_EVERY_MINUTES = 14;
const CHECK_BATCH = 50;
const CHECK_CONCURRENCY = D1_MAX_CONCURRENCY;
const MAX_BATCHES_PER_TICK = 12;
const TICK_BUDGET_MS = 5 * 60_000;
const CHECK_TIMEOUT_MS = 10_000;
const FAILS_BEFORE_DOWN = 2;
const USER_AGENT = "SEOFixKitUptime/1.0 (+https://seofixkit.com/bot)";

/** @param {string} owner the SQL column that holds the owner email */
const PAID_OWNER_SQL = (owner) => `(
  EXISTS (SELECT 1 FROM (${SUBSCRIPTION_OWNERS_SQL}) s WHERE s.owner_email = ${owner})
)`;

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {{ accessMode?: unknown } | null} [access] */
async function uptimeAlertsIncluded(env, ownerEmail, access) {
  if (!ownerEmail) return false;
  return hasSubscriptionPlan(env, ownerEmail, access).catch(() => false);
}

/** @param {string} url */
async function probe(url) {
  let response;
  try {
    ({ response } = await fetchPublicUrl(
      undefined,
      url,
      {
        method: "GET",
        headers: { "user-agent": USER_AGENT, accept: "text/html,*/*" },
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
      },
      { privateAddressResolver: resolvesToPrivateAddress }
    ));
  } catch (caught) {
    const error = /** @type {{ message?: unknown, name?: unknown } | null} */ (caught);
    if (/private|internal|public website URL/i.test(String(error?.message || ""))) return { blocked: true };
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return {
      up: false,
      error: timedOut ? "The site did not answer within 10 seconds." : "The site could not be reached."
    };
  }
  response.body?.cancel?.().catch?.(() => {});
  if (response.status >= 500) return { up: false, error: `The server answered with error ${response.status}.` };
  return { up: true };
}

/** @param {string} since @param {string} now */
function downFor(since, now) {
  const minutes = Math.max(1, Math.round((Date.parse(now) - Date.parse(since)) / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} days`;
}

/** @param {UptimeEvent & { host: string, url: string, unsubscribeUrl: string }} input */
function buildUptimeEmail({ kind, host, url, error = "", since = "", now, appOrigin, unsubscribeUrl }) {
  const down = kind === "down";
  const subject = down ? `${host} is down` : `${host} is back up`;
  const headline = down
    ? `${host} stopped answering. ${error}`
    : `${host} is answering again after about ${downFor(since, now)}.`;
  const next = down
    ? "Check your hosting dashboard or ask whoever runs your server. We keep checking every 15 minutes and will email you when it is back."
    : "Nothing else to do. If this keeps happening, ask your host about it, because search engines may skip pages they can't reach.";
  const sitesUrl = `${appOrigin}/beta/sites`;
  const why = "You get this because scheduled checks are on for this site.";
  const html = [
    emailEyebrow(down ? "Site down" : "Site back up", down ? "bad" : "accent"),
    emailHeading(headline),
    emailText(next),
    emailDetails([["Checked", url]]),
    emailButton(down ? url : sitesUrl, down ? "Open the site" : "See your sites"),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: "Stop audit emails" })
  ].join("");
  const text = [
    headline,
    "",
    next,
    `Checked: ${url}`,
    "",
    `Your sites: ${sitesUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: headline, tag: down ? "uptime-down" : "uptime-up" };
}

/** @param {Env} env @param {UptimeSchedule} schedule @param {UptimeEvent} details */
async function sendUptimeEmail(env, schedule, details) {
  if (!env.EMAIL || !emailSender(env)) return "skipped";
  try {
    const preferences = await emailPreferencesFor(env, schedule.owner_email);
    if (!preferences?.auditEmails) return "skipped";
    const unsubscribeUrl = `${details.appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildUptimeEmail({
      ...details,
      host: schedule.target_host,
      url: schedule.target_url,
      unsubscribeUrl
    });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return "sent";
  } catch (error) {
    console.error("Uptime email failed", error);
    return "failed";
  }
}

const STALE_STATE_MINUTES = 6 * 60;

/** @template {Pick<UptimeSchedule, "uptime_checked_at">} S @param {S} schedule @param {string} now */
function freshState(schedule, now) {
  const checkedAt = Date.parse(schedule.uptime_checked_at || "");
  if (!Number.isFinite(checkedAt) || Date.parse(now) - checkedAt <= STALE_STATE_MINUTES * 60_000) return schedule;
  return {
    ...schedule,
    uptime_fail_count: 0,
    uptime_first_fail_at: null
  };
}

/** @param {Env} env @param {UptimeSchedule} storedSchedule @param {string} now @param {string} appOrigin */
async function checkSchedule(env, storedSchedule, now, appOrigin) {
  const schedule = freshState(storedSchedule, now);
  const result = await probe(schedule.target_url);
  const db = env.WAITLIST_DB;
  /** @type {{ status: string, uptime_alerted: string | null } | null} */
  const current = await db
    .prepare(`SELECT status, uptime_alerted FROM audit_schedules WHERE id = ? LIMIT 1`)
    .bind(schedule.id)
    .first();
  if (current?.status !== "active") return "skipped";
  if (result.blocked) {
    await db
      .prepare(`UPDATE audit_schedules SET uptime_checked_at = ? WHERE id = ? AND status = 'active'`)
      .bind(now, schedule.id)
      .run();
    return "skipped";
  }

  /** @type {string | null} */
  let status;
  let fails = 0;
  /** @type {string | null} */
  let firstFailAt = null;
  /** @type {string | null} */
  let downSince = null;
  if (result.up) status = "up";
  else {
    fails = Number(schedule.uptime_fail_count || 0) + 1;
    firstFailAt = schedule.uptime_first_fail_at || now;
    status = fails >= FAILS_BEFORE_DOWN || schedule.uptime_status === "down" ? "down" : schedule.uptime_status || null;
    downSince = status === "down" ? schedule.uptime_down_since || firstFailAt : null;
  }

  let alerted = current.uptime_alerted || null;
  if (status === "down" && alerted !== "down") {
    const sent = await sendUptimeEmail(env, schedule, { kind: "down", error: result.error, now, appOrigin });
    if (sent !== "failed") alerted = "down";
  } else if (status === "up" && alerted === "down") {
    const since = schedule.uptime_down_since || schedule.uptime_first_fail_at || now;
    const sent = await sendUptimeEmail(env, schedule, { kind: "up", since, now, appOrigin });
    if (sent !== "failed") alerted = null;
  }

  const outageStart = status === "up" && alerted === "down" ? schedule.uptime_down_since : downSince;

  await db
    .prepare(
      `UPDATE audit_schedules SET uptime_status = ?, uptime_checked_at = ?, uptime_fail_count = ?, uptime_first_fail_at
        = ?, uptime_down_since = ?, uptime_last_error = ?, uptime_alerted = ?, uptime_last_down_at = CASE WHEN ? =
        'down' THEN ? ELSE uptime_last_down_at END WHERE id = ? AND status = 'active'`
    )
    .bind(
      status,
      now,
      fails,
      firstFailAt,
      outageStart,
      result.up ? null : result.error,
      alerted,
      status,
      now,
      schedule.id
    )
    .run();
  if (!result.up) return status === "down" ? "down" : "failing";
  return "up";
}

/** @param {Env} env @param {{ clock?: () => number }} [options] */
async function runUptimeChecks(env, { clock = Date.now } = {}) {
  const now = new Date().toISOString();
  const stopAt = clock() + TICK_BUDGET_MS;
  const cutoff = new Date(Date.parse(now) - CHECK_EVERY_MINUTES * 60_000).toISOString();
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  /** @type {string[]} */
  const outcomes = [];
  for (let batch = 0; batch < MAX_BATCHES_PER_TICK && clock() < stopAt; batch += 1) {
    /** @type {D1Result<UptimeSchedule>} */
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT * FROM audit_schedules WHERE status = 'active' AND (uptime_checked_at IS NULL OR uptime_checked_at <= ?)
        AND ${PAID_OWNER_SQL("audit_schedules.owner_email")} ORDER BY uptime_checked_at IS NOT NULL, uptime_checked_at
        ASC LIMIT ?`
    )
      .bind(cutoff, CHECK_BATCH)
      .all();
    const due = rows.results;
    if (!due.length) break;
    const results = await runBounded(due, CHECK_CONCURRENCY, (schedule) =>
      checkSchedule(env, schedule, now, appOrigin).catch(async () => {
        await env.WAITLIST_DB.prepare("UPDATE audit_schedules SET uptime_checked_at = ? WHERE id = ?")
          .bind(now, schedule.id)
          .run()
          .catch(() => {});
        return "error";
      })
    );
    outcomes.push(...results);
    if (due.length < CHECK_BATCH) break;
  }
  return outcomes;
}

export { PAID_OWNER_SQL, buildUptimeEmail, freshState, runUptimeChecks, uptimeAlertsIncluded };
