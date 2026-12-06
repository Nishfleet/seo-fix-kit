import { emailButton, emailEyebrow, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { hasSubscriptionPlan } from "./paid-features.js";
import { deliverApiWebhooks } from "./webhooks.js";

const PER_TICK = 25;

export const BROKEN_CONNECTIONS = [
  {
    table: "google_connections",
    service: "Google",
    feeds: "Search Console and GA4 data",
    products: "Google Search Console, Google Analytics",
    reconnect: "Reconnect Google"
  },
  {
    table: "bing_webmaster_connections",
    service: "Bing Webmaster Tools",
    feeds: "Bing search and backlink data",
    products: "Bing Webmaster Tools",
    reconnect: "Paste a new Bing API key"
  },
  {
    table: "microsoft_ads_connections",
    service: "Microsoft Advertising",
    feeds: "Microsoft Ads checks and changes",
    products: "Microsoft Advertising",
    reconnect: "Reconnect Microsoft Advertising"
  },
  {
    table: "mail_connections",
    service: "Your outreach mailbox",
    feeds: "mailbox",
    lead: "We can no longer send link outreach from your mailbox.",
    products: "Gmail or Outlook outreach",
    reconnect: "Reconnect your mailbox",
    impact:
      "Until you reconnect, scheduled follow-ups wait instead of sending, and replies from prospects aren’t picked up.",
    path: "/beta/reports"
  }
];

export function connectionBrokenMessage(connection, reason, { appOrigin, unsubscribeUrl = "" }) {
  const subject = `${connection.service} disconnected from SEO Fix Kit`;
  const lead = `${connection.lead || `We can no longer read your ${connection.feeds}.`} ${reason || "The sign-in was revoked or expired."}`;
  const impact =
    connection.impact ||
    "Until you reconnect, audits, alerts and charts go without this data, and scheduled client reports tell your clients this data is missing.";
  const href = `${appOrigin}${connection.path || "/beta/sites"}`;
  const why = "You get this once each time a connected account stops working.";
  const html = [
    emailEyebrow("Connection broken", "bad"),
    emailHeading(subject),
    emailText(lead),
    emailText(impact),
    emailButton(href, connection.reconnect),
    emailFootnote(why, { unsubscribeUrl })
  ].join("");
  const text = [
    subject,
    "",
    lead,
    "",
    impact,
    "",
    `${connection.reconnect}: ${href}`,
    "",
    why,
    ...(unsubscribeUrl ? [`Stop these emails: ${unsubscribeUrl}`] : [])
  ].join("\n");
  return { subject, html, text, preheader: lead, tag: "connection-broken" };
}

async function sendBrokenEmail(env, ownerEmail, connection, reason, appOrigin) {
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences?.auditEmails) return;
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  const message = connectionBrokenMessage(connection, reason, { appOrigin, unsubscribeUrl });
  await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
}

export async function runConnectionAlerts(env, now = Date.now()) {
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const stamp = new Date(now).toISOString();
  const outcomes = [];
  for (const connection of BROKEN_CONNECTIONS) {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT owner_email, last_error, updated_at FROM ${connection.table} WHERE status = 'needs_reconnect' AND
        (broken_alerted_at IS NULL OR broken_alerted_at < updated_at) LIMIT ?`
    )
      .bind(PER_TICK)
      .all();
    for (const row of rows.results || []) {
      let outcome = "skipped";
      if (await hasSubscriptionPlan(env, row.owner_email).catch(() => false)) {
        const reason = String(row.last_error || "");
        await sendBrokenEmail(env, row.owner_email, connection, reason, appOrigin).catch((error) =>
          console.error("Connection alert email failed", error)
        );
        await deliverApiWebhooks(env, row.owner_email, "connection.broken", {
          connection: {
            service: connection.service,
            reason,
            since: row.updated_at,
            reconnect_url: `${appOrigin}${connection.path || "/beta/sites"}`
          }
        }).catch((error) => console.error("Connection alert webhooks failed", error));
        outcome = "alerted";
      }
      await env.WAITLIST_DB.prepare(`UPDATE ${connection.table} SET broken_alerted_at = ? WHERE owner_email = ?`)
        .bind(stamp, row.owner_email)
        .run();
      outcomes.push({ service: connection.service, outcome });
    }
  }
  return outcomes;
}
