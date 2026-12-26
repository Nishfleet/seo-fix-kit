import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { SILENT_BASELINE_DAYS, SILENT_QUIET_DAYS, silentCrawlers } from "../../shared/crawler-beacon.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { sendFailureIsRetryable } from "./email-guard.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { hasSubscriptionPlan } from "./paid-features.js";
import { parseJson } from "./text.js";
import { deliverApiWebhooks } from "./webhooks.js";

const DAY_MS = 86_400_000;
const BEACONS_PER_TICK = 25;
const ACTIVE_WITHIN_DAYS = 14;

const day = (now, back = 0) => new Date(now - back * DAY_MS).toISOString().slice(0, 10);

export function silentCrawlerMessage(host, silent, { appOrigin, unsubscribeUrl = "" }) {
  const names = silent.map((row) => row.crawler);
  const subject =
    names.length === 1 ? `${names[0]} stopped visiting ${host}` : `${names.length} crawlers stopped visiting ${host}`;
  const lines = silent.map(
    (row) => `${row.crawler}: about ${row.dailyBefore} visits a day before, none since ${row.lastDay}.`
  );
  const lead = `Over the last ${SILENT_QUIET_DAYS} days your crawler snippet saw no visits from ${names.join(", ")}, after a normal week before that.`;
  const cause = silent.some((row) => row.beaconStillSending)
    ? "Other crawlers are still arriving, so the snippet works. The usual causes are a firewall or bot-protection rule, a robots.txt change, or server errors that made the crawler back off."
    : "No crawler visits arrived at all, so the snippet itself may have been removed or broken by a deploy. Check it is still installed.";
  const href = `${appOrigin}/beta/sites`;
  const why = "You get this because the crawler snippet is installed on this site.";
  const html = [
    emailEyebrow("Crawlers went quiet", "bad"),
    emailHeading(subject),
    emailText(lead),
    emailList(
      silent.map((row) => [row.crawler, `about ${row.dailyBefore} visits a day before, none since ${row.lastDay}.`])
    ),
    emailText(cause),
    emailButton(href, "See crawler visits"),
    emailFootnote(why, { unsubscribeUrl })
  ].join("");
  const text = [
    subject,
    "",
    lead,
    ...lines.map((line) => `- ${line}`),
    "",
    cause,
    "",
    `See crawler visits: ${href}`,
    "",
    why,
    ...(unsubscribeUrl ? [`Stop these emails: ${unsubscribeUrl}`] : [])
  ].join("\n");
  return { subject, html, text, preheader: lead, tag: "crawlers-silent" };
}

export function newlySilent(silent = [], previous = []) {
  const before = new Set(previous.map((row) => row.crawler));
  return silent.filter((row) => !before.has(row.crawler));
}

async function sendSilentEmail(env, ownerEmail, host, silent, appOrigin) {
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences?.auditEmails) return;
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  const message = silentCrawlerMessage(host, silent, { appOrigin, unsubscribeUrl });
  await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
}

export async function runSilentCrawlerAlerts(env, now = Date.now()) {
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const today = day(now);
  const beacons = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, target_host, silent_json FROM crawler_beacons WHERE last_seen_at >= ? AND
      (silent_checked_on IS NULL OR silent_checked_on < ?) ORDER BY silent_checked_on IS NOT NULL, silent_checked_on
      LIMIT ?`
  )
    .bind(day(now, ACTIVE_WITHIN_DAYS), today, BEACONS_PER_TICK)
    .all();
  const outcomes = [];
  for (const beacon of beacons.results || []) {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT day, crawler, SUM(hits) AS hits FROM crawler_hits WHERE owner_email = ? AND target_host = ? AND day >= ?
        GROUP BY day, crawler`
    )
      .bind(beacon.owner_email, beacon.target_host, day(now, SILENT_BASELINE_DAYS + SILENT_QUIET_DAYS))
      .all();
    const silent = silentCrawlers(rows.results || [], { now });
    const fresh = newlySilent(silent, parseJson(beacon.silent_json, []));
    let outcome = silent.length ? "still-silent" : "ok";
    if (fresh.length && (await hasSubscriptionPlan(env, beacon.owner_email).catch(() => false))) {
      try {
        await sendSilentEmail(env, beacon.owner_email, beacon.target_host, fresh, appOrigin);
      } catch (error) {
        console.error("Silent crawler email failed", error);
        if (sendFailureIsRetryable(error)) {
          outcomes.push("failed");
          continue;
        }
      }
      await deliverApiWebhooks(env, beacon.owner_email, "crawlers.silent", {
        site: { host: beacon.target_host },
        crawlers: fresh.map((row) => ({
          crawler: row.crawler,
          daily_before: row.dailyBefore,
          last_day: row.lastDay,
          snippet_still_sending: row.beaconStillSending
        }))
      }).catch((error) => console.error("Silent crawler webhooks failed", error));
      outcome = "alerted";
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE crawler_beacons SET silent_json = ?, silent_checked_on = ? WHERE owner_email = ? AND target_host = ?`
    )
      .bind(JSON.stringify(silent), today, beacon.owner_email, beacon.target_host)
      .run();
    outcomes.push(outcome);
  }
  return outcomes;
}
